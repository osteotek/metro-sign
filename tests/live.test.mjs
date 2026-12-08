// Live arrivals: the proxy (server.mjs) against a mock metro API, and the client-side pieces.
// The mock follows the real API as read on 2026-12-08: one train per track, nextStation being
// the station asked about and prevStation the one the train is coming from.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { createApp, nameKey, pickTrain, resolveStations } from '../server.mjs';
import { TrainSim } from '../src/sim.js';
import { platformFor } from '../src/live.js';
import { LINES } from '../src/stations.js';
import { describe } from '../src/screens.js';

const SCHEMA = {
  lines: [
    { id: 11, name: { ru: 'Большая кольцевая линия' } },
    { id: 3, name: { ru: 'Арбатско-Покровская линия' } },
    { id: 4, name: { ru: 'Филёвская линия' } },
  ],
  stations: [
    { id: 501, lineId: 11, name: { ru: 'Народное Ополчение' } },
    { id: 502, lineId: 11, name: { ru: 'Хорошёвская' } },
    { id: 503, lineId: 11, name: { ru: 'ЦСКА' } },
    { id: 504, lineId: 11, name: { ru: 'Петровский парк' } },
    { id: 31, lineId: 3, name: { ru: 'Киевская' } },
    { id: 32, lineId: 3, name: { ru: 'Смоленская' } },
    { id: 41, lineId: 4, name: { ru: 'Киевская' } },
    { id: 42, lineId: 4, name: { ru: 'Смоленская' } },
    { id: 17, lineId: 1, name: { ru: 'Библиотека им. Ленина' } },
    { id: 16, lineId: 1, name: { ru: 'Охотный Ряд' } },
    { id: 15, lineId: 1, name: { ru: 'Лубянка' } },
  ],
  connections: [
    { stationFromId: 501, stationToId: 502 },
    { stationFromId: 502, stationToId: 503 },
    { stationFromId: 503, stationToId: 504 },
    { stationFromId: 31, stationToId: 32 },
    { stationFromId: 41, stationToId: 42 },
    { stationFromId: 17, stationToId: 16 },
    { stationFromId: 16, stationToId: 15 },
    { stationFromId: 502, stationToId: 31 }, // a transfer to another line is not a neighbour on this one
  ],
};

// At Хорошёвская (502): the train on track 1 comes from Народное Ополчение (501), so it is bound
// for ЦСКА (503); the train on track 2 comes from ЦСКА.
const WAGONS = {
  success: true,
  data: {
    501: [{ id: 'a', way: 'ГП1', prevStation: 501, nextStation: 502, arrivalTime: 95, trainIndex: 0, wagons: { 2: 'medium', 1: 'low', 3: 'High' } }],
    503: [{ id: 'c', way: 'ГП2', prevStation: 503, nextStation: 502, arrivalTime: 20, trainIndex: 0, wagons: { 1: 'low' } }],
  },
};

// Two answers recorded from the real API on 2026-12-08, about 16:10 Moscow time.
const REAL_OKHOTNY_RYAD = {
  success: true,
  data: {
    17: [{ id: '740_0099_740_0098', way: 'ГП1', prevStation: 17, nextStation: 16, arrivalTime: 156, trainIndex: 0, wagons: { 1: 'low', 2: 'medium', 3: 'low', 4: 'low', 5: 'low' } }],
    15: [{ id: '717_2758_717_2646', way: 'ГП2', prevStation: 15, nextStation: 16, arrivalTime: 108, trainIndex: 0, wagons: { 1: 'low', 2: 'low', 3: 'low', 4: 'low', 5: 'low' } }],
  },
};
// Кожуховская (263; neighbours 261 and 265) answered with a train coming from 249, a station
// that is not next to it: the feed's data cannot be placed, so it must not be shown.
const REAL_KOZHUKHOVSKAYA = {
  success: true,
  data: { 249: [{ id: 'x', way: 'ГП1', prevStation: 249, nextStation: 263, arrivalTime: 143, trainIndex: 0, wagons: { 1: 'low' } }] },
};

const listen = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;
const close = (server) => new Promise((resolve) => server.close(resolve));

/** A mock metro API; `state.down` makes it fail, `state.hits` counts requests per path. */
async function mockMetro(state = {}) {
  state.hits = {};
  const server = await listen((req, res) => {
    state.hits[req.url] = (state.hits[req.url] ?? 0) + 1;
    state.userAgent = req.headers['user-agent'];
    if (state.down) return res.writeHead(503).end('down');
    const body =
      req.url === '/schema/v1.0'
        ? { success: true, data: SCHEMA }
        : req.url === '/stations/v2/502/wagons'
          ? WAGONS
          : req.url === '/stations/v2/503/wagons'
            ? { success: true, data: {} }
            : null;
    if (!body) return res.writeHead(404).end('{}');
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  return { server, state, url: urlOf(server) };
}

test('names compare the way the metro spells them', () => {
  assert.equal(nameKey('Хорошёвская'), nameKey('хорошевская'));
  assert.equal(nameKey('Большая кольцевая линия'), nameKey('Большая кольцевая'));
  assert.equal(nameKey('Библиотека имени Ленина'), nameKey('Библиотека им. Ленина'));
  assert.equal(nameKey('Московское центральное кольцо'), nameKey('МЦК'));
  assert.notEqual(nameKey('Именины'), nameKey('Им.ны'), '"имени" is only replaced as a whole word');
});

test('stations resolve to a pair on one line, using the line name to break ties', () => {
  const bkl = resolveStations(SCHEMA, 'Хорошевская', 'цска');
  assert.deepEqual([bkl.station.id, bkl.towards.id], [502, 503]);
  assert.deepEqual(bkl.neighbours.sort(), [501, 503], 'neighbours on the same line only');
  const library = resolveStations(SCHEMA, 'Охотный Ряд', 'Библиотека имени Ленина', 'Сокольническая');
  assert.deepEqual([library.station.id, library.towards.id], [16, 17]);
  const filyovskaya = resolveStations(SCHEMA, 'Киевская', 'Смоленская', 'Филёвская');
  assert.deepEqual([filyovskaya.station.id, filyovskaya.towards.id], [41, 42]);
  const arbatsko = resolveStations(SCHEMA, 'Киевская', 'Смоленская', 'Арбатско-Покровская');
  assert.deepEqual([arbatsko.station.id, arbatsko.towards.id], [31, 32]);
  assert.equal(resolveStations(SCHEMA, 'ЦСКА', 'Киевская'), null, 'stations on different lines');
  assert.equal(resolveStations(SCHEMA, 'Нет такой', 'ЦСКА'), null);
  assert.equal(resolveStations({}, 'ЦСКА', 'Хорошёвская'), null);
});

test('the next train towards a station is the one arriving from the other side', () => {
  assert.deepEqual(pickTrain(WAGONS, 502, 503, [501, 503]), { train: { arrivesIn: 95, cars: ['low', 'medium', 'High'] }, rejected: 0 });
  assert.deepEqual(pickTrain(WAGONS, 502, 501, [501, 503]), { train: { arrivesIn: 20, cars: ['low'] }, rejected: 0 });
  assert.deepEqual(pickTrain({ data: {} }, 502, 503, [501, 503]), { train: null, rejected: 0 });
  assert.deepEqual(pickTrain({ data: { 1: [{ prevStation: 501, nextStation: 502, arrivalTime: 'soon' }] } }, 502, 503, [501, 503]), { train: null, rejected: 0 });
  assert.deepEqual(pickTrain(null, 502, 503, [501, 503]), { train: null, rejected: 0 });
});

test('answers recorded from the real API are read correctly, and unplaceable trains are dropped', () => {
  // Охотный Ряд, between Библиотека им. Ленина (17) and Лубянка (15).
  assert.equal(pickTrain(REAL_OKHOTNY_RYAD, 16, 15, [15, 17]).train.arrivesIn, 156, 'towards Лубянка: the train from Библиотека');
  assert.equal(pickTrain(REAL_OKHOTNY_RYAD, 16, 17, [15, 17]).train.arrivesIn, 108, 'towards Библиотека: the train from Лубянка');
  // A train "from" a station that is not next door, or bound for some other station, is not used.
  assert.deepEqual(pickTrain(REAL_KOZHUKHOVSKAYA, 263, 265, [261, 265]), { train: null, rejected: 1 });
  assert.deepEqual(pickTrain(REAL_OKHOTNY_RYAD, 99, 15, [15, 17]), { train: null, rejected: 2 }, 'nextStation must be the station asked about');
});

test('the proxy answers with the seconds to the next train and caches upstream calls', async () => {
  const metro = await mockMetro();
  let clock = 1_000_000;
  const proxy = await listen(createApp({ api: metro.url, now: () => clock }));
  const ask = (query) => fetch(`${urlOf(proxy)}/api/arrivals?${new URLSearchParams(query)}`);
  try {
    const first = await ask({ station: 'Хорошёвская', towards: 'ЦСКА', line: 'Большая кольцевая' });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), {
      station: { id: 502, name: 'Хорошёвская' },
      towards: { id: 503, name: 'ЦСКА' },
      arrivesIn: 95,
      cars: ['low', 'medium', 'High'],
      age: 0,
    });
    assert.match(metro.state.userAgent, /^metro-sign\//, 'the proxy identifies itself upstream');

    clock += 3000; // within the 5 s cache: no new upstream call, and the answer says how old it is
    assert.equal((await (await ask({ station: 'Хорошёвская', towards: 'ЦСКА' })).json()).age, 3000);
    assert.equal(metro.state.hits['/stations/v2/502/wagons'], 1);

    clock += 3000; // past the cache
    assert.equal((await (await ask({ station: 'Хорошёвская', towards: 'ЦСКА' })).json()).age, 0);
    assert.equal(metro.state.hits['/stations/v2/502/wagons'], 2);
    assert.equal(metro.state.hits['/schema/v1.0'], 1, 'the schema is fetched once');

    const other = await (await ask({ station: 'Хорошёвская', towards: 'Народное Ополчение' })).json();
    assert.equal(other.arrivesIn, 20);
    assert.equal(other.note, undefined);

    // A station the feed has nothing for: no time, and a reason the page can show.
    const quiet = await (await ask({ station: 'ЦСКА', towards: 'Петровский парк' })).json();
    assert.equal(quiet.arrivesIn, null);
    assert.match(quiet.note, /no train/);

    assert.equal((await ask({ station: 'Хорошёвская' })).status, 400);
    assert.equal((await ask({ station: 'Хорошёвская', towards: 'Киевская' })).status, 404);
  } finally {
    await close(proxy);
    await close(metro.server);
  }
});

test('the proxy reports 502 with a reason when the metro API fails or is unreachable', async () => {
  const metro = await mockMetro({ down: true });
  const proxy = await listen(createApp({ api: metro.url }));
  const dead = await listen(createApp({ api: 'http://127.0.0.1:9' }));
  try {
    const failing = await fetch(`${urlOf(proxy)}/api/arrivals?station=a&towards=b`);
    assert.equal(failing.status, 502);
    assert.match((await failing.json()).error, /answered 503/);
    const unreachable = await fetch(`${urlOf(dead)}/api/arrivals?station=a&towards=b`);
    assert.equal(unreachable.status, 502);
    assert.match((await unreachable.json()).error, /unreachable/);
  } finally {
    await close(proxy);
    await close(dead);
    await close(metro.server);
  }
});

test('the server also serves the page, and nothing outside the project or hidden', async () => {
  const proxy = await listen(createApp({ api: 'http://127.0.0.1:9' }));
  const get = (path, init) => fetch(urlOf(proxy) + path, init);
  try {
    const page = await get('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /id="leds"/);
    const script = await get('/src/main.js');
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    for (const path of ['/..%2f..%2fetc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/.DS_Store', '/src/../../x', '/nope.html', '/api/other']) {
      assert.equal((await get(path)).status, 404, path);
    }
    assert.equal((await get('/', { method: 'POST' })).status, 405);
  } finally {
    await close(proxy);
  }
});

test('a live report moves the next arrival, but never interrupts or repeats a stop', () => {
  const sim = new TrainSim({ headway: 180, dwell: 8, jitter: 0, random: () => 0.5 });
  const t0 = 1_700_000_000_000;
  const now = t0 / 1000;
  sim.remaining(t0);
  assert.equal(sim.correct(now + 42, t0), true);
  assert.equal(sim.remaining(t0), 42);
  assert.equal(sim.remaining(t0 + 41_000), 1);
  assert.equal(sim.remaining(t0 + 42_000), null, 'the train is in');

  // While it stands, the feed already talks about the next train: not applied yet.
  assert.equal(sim.correct(now + 42 + 170, t0 + 44_000), false);
  assert.equal(sim.remaining(t0 + 44_000), null);

  // After the stop, a feed that still says "arriving now" means the same train: ignored.
  const after = t0 + 51_000;
  assert.equal(sim.remaining(after), 180 - 9);
  assert.equal(sim.correct(after / 1000, after), false);
  assert.equal(sim.remaining(after), 180 - 9);

  // A real time for the next train is applied.
  assert.equal(sim.correct(after / 1000 + 100, after), true);
  assert.equal(sim.remaining(after), 100);

  // With no further reports the simulation just carries on: arrival, stop, next train.
  assert.equal(sim.remaining(after + 100_000), null);
  assert.equal(sim.remaining(after + 108_000), 180 - 8);
});

test('the sign hangs at the station before the one it points to', () => {
  assert.deepEqual(platformFor(LINES, '11', 'ЦСКА'), { line: 'Большая кольцевая', station: 'Хорошёвская', towards: 'ЦСКА' });
  assert.equal(platformFor(LINES, '11', 'ЦСКА', 'Петровский парк').station, 'Петровский парк');
  // First station of a radial line: the sign is at the next one, pointing back to the terminus.
  assert.equal(platformFor(LINES, '1', 'Бульвар Рокоссовского').station, 'Черкизовская');
  // First station in a circle line's list: its neighbour is the last one.
  const ring = LINES.find((l) => l.id === '11');
  assert.equal(platformFor(LINES, '11', ring.stations[0][0]).station, ring.stations.at(-1)[0]);
  assert.equal(platformFor(LINES, '11', 'Нет такой'), null);
  assert.equal(platformFor(LINES, '99', 'ЦСКА'), null);
  assert.equal(platformFor(LINES, '11', 'ЦСКА', 'Киевская'), null, 'platform on another line');
});

test('the screen is described in words for screen readers', () => {
  const view = { lang: 'ru', name: 'ЦСКА', remaining: 94 };
  assert.equal(describe(view), 'Направление ЦСКА. Поезд прибывает через 1 мин 34 сек');
  assert.equal(describe({ lang: 'en', name: 'CSKA', remaining: null }), 'Destination CSKA. Train arrived');
  assert.equal(describe({ lang: 'en', name: 'CSKA', remaining: null, arrival: 'blank' }), 'Destination CSKA.');
});
