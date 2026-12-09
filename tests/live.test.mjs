// Live car loads: the proxy (server.mjs) against a mock metro API, and the client-side pieces.
// The mock follows the real API as read on 2026-12-08: the schema numbers stations one way, the
// car-load feed another (feed-numbers.json), and the feed keeps one train per stretch.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

import { createApp, feedNumbers, nameKey, pickTrain, resolveStations } from '../server.mjs';
import { platformFor } from '../src/signs/moscow-bkl/live.js';
import { LINES } from '../src/signs/moscow-bkl/stations.js';
import { describe } from '../src/signs/moscow-bkl/screens.js';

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

// The feed's own numbers (feed-numbers.json): Петровский парк 218, ЦСКА 219, Хорошёвская 220,
// Народное Ополчение 264. At Хорошёвская the train on track 2 comes from Народное Ополчение, so
// it is bound for ЦСКА; the train on track 1 comes from ЦСКА.
const WAGONS = {
  success: true,
  data: {
    264: [{ id: 'a', way: 'ГП2', prevStation: 264, nextStation: 220, arrivalTime: 95, trainIndex: 0, wagons: { 2: 'medium', 1: 'low', 3: 'High' } }],
    219: [{ id: 'c', way: 'ГП1', prevStation: 219, nextStation: 220, arrivalTime: 95, trainIndex: 0, wagons: { 1: 'low' } }],
  },
};

// Recorded from the real API on 2026-12-08, asking for feed station 252 (Мнёвники): a train from
// 263 (Терехово), so bound for Народное Ополчение, and one from 264 (Народное Ополчение).
const REAL_MNYOVNIKI = {
  success: true,
  data: {
    263: [{ id: '775_75342_775_75341', way: 'ГП1', prevStation: 263, nextStation: 252, arrivalTime: 0, trainIndex: 0, wagons: { 1: 'low', 2: 'low', 3: 'low', 4: 'low', 5: 'low', 6: 'low', 7: 'low', 8: 'low' } }],
    264: [{ id: '776_76466_775_75254', way: 'ГП2', prevStation: 264, nextStation: 252, arrivalTime: 0, trainIndex: 0, wagons: { 1: 'low', 2: 'low', 3: 'low', 4: 'low', 5: 'low' } }],
  },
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
        : req.url === '/stations/v2/220/wagons'
          ? WAGONS
          : req.url === '/stations/v2/219/wagons'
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

test('the feed has its own station numbers, and a platform\'s trains come from the other side', () => {
  const found = resolveStations(SCHEMA, 'Хорошёвская', 'ЦСКА', 'Большая кольцевая');
  assert.deepEqual(feedNumbers(SCHEMA, found), { station: 220, from: [264] });
  assert.deepEqual(feedNumbers(SCHEMA, resolveStations(SCHEMA, 'Хорошёвская', 'Народное Ополчение')), { station: 220, from: [219] });
  // The other Киевская, on a line whose numbers are known, and a table that lacks a station.
  assert.equal(feedNumbers(SCHEMA, resolveStations(SCHEMA, 'Киевская', 'Смоленская', 'Филёвская')).station, 72);
  assert.deepEqual(feedNumbers(SCHEMA, found, new Map([['большая кольцевая|цска', 219]])), { station: null, from: [] });
});

test('the train for a platform is the one last heard from on the stretch leading to it', () => {
  assert.deepEqual(pickTrain(WAGONS, 220, [264]), { id: 'a', cars: ['low', 'medium', 'High'] });
  assert.deepEqual(pickTrain(WAGONS, 220, [219]), { id: 'c', cars: ['low'] });
  assert.equal(pickTrain(WAGONS, 220, [218]), null, 'a train from anywhere else is not this platform\'s');
  assert.equal(pickTrain(WAGONS, 219, [220]), null, 'nextStation must be the station asked about');
  assert.equal(pickTrain({ data: {} }, 220, [264]), null);
  assert.equal(pickTrain(null, 220, [264]), null);
  assert.equal(pickTrain({ data: { 264: [{ prevStation: 264, nextStation: 220, wagons: {} }] } }, 220, [264]), null, 'no car loads, nothing to show');
  // Мнёвники, platform towards Народное Ополчение: the train from Терехово (263).
  assert.deepEqual(pickTrain(REAL_MNYOVNIKI, 252, [263]), { id: '775_75342_775_75341', cars: new Array(8).fill('low') });
  assert.equal(pickTrain(REAL_MNYOVNIKI, 252, [264]).cars.length, 5);
});

test('the table of feed numbers names real stations, each once', () => {
  const table = JSON.parse(readFileSync(new URL('../feed-numbers.json', import.meta.url), 'utf8'));
  // The page lists the Filyovskaya line's branch as a line of its own ("Филёвская, ветка в Москва-Сити").
  const known = new Set(LINES.flatMap((line) => line.stations.map(([ru]) => `${nameKey(line.name.split(',')[0])}|${nameKey(ru)}`)));
  const seen = new Set();
  for (const [number, [line, station]] of Object.entries(table)) {
    assert.ok(Number.isInteger(Number(number)) && Number(number) > 0, number);
    const key = `${nameKey(line)}|${nameKey(station)}`;
    assert.ok(known.has(key), `${number}: ${station} is on the ${line} in the page's own list`);
    assert.ok(!seen.has(key), `${station} (${line}) has one number`);
    seen.add(key);
  }
  assert.deepEqual(table[252], ['Большая кольцевая линия', 'Мнёвники']);
  assert.deepEqual(table[19], ['Сокольническая линия', 'Юго-Западная']);
  assert.ok(Object.keys(table).length > 200);
});

test('the proxy answers with the car loads of that train and caches upstream calls', async () => {
  const metro = await mockMetro();
  let clock = 1_000_000;
  const proxy = await listen(createApp({ api: metro.url, now: () => clock }));
  const ask = (query) => fetch(`${urlOf(proxy)}/api/train?${new URLSearchParams(query)}`);
  try {
    const first = await ask({ station: 'Хорошёвская', towards: 'ЦСКА', line: 'Большая кольцевая' });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), {
      station: { id: 502, name: 'Хорошёвская' },
      towards: { id: 503, name: 'ЦСКА' },
      train: 'a',
      cars: ['low', 'medium', 'High'],
      age: 0,
    });
    assert.match(metro.state.userAgent, /^metro-sign\//, 'the proxy identifies itself upstream');

    clock += 3000; // within the 5 s cache: no new upstream call, and the answer says how old it is
    assert.equal((await (await ask({ station: 'Хорошёвская', towards: 'ЦСКА' })).json()).age, 3000);
    assert.equal(metro.state.hits['/stations/v2/220/wagons'], 1, 'asked by the feed\'s number, not the schema\'s');

    clock += 3000; // past the cache
    assert.equal((await (await ask({ station: 'Хорошёвская', towards: 'ЦСКА' })).json()).age, 0);
    assert.equal(metro.state.hits['/stations/v2/220/wagons'], 2);
    assert.equal(metro.state.hits['/schema/v1.0'], 1, 'the schema is fetched once');

    const other = await (await ask({ station: 'Хорошёвская', towards: 'Народное Ополчение' })).json();
    assert.deepEqual([other.train, other.cars, other.note], ['c', ['low'], undefined]);

    // Nothing to show, and a reason the page can pass on: the feed has no train there; the
    // platform is where trains start; the station's number in the feed is not known.
    const quiet = await (await ask({ station: 'ЦСКА', towards: 'Петровский парк' })).json();
    assert.deepEqual([quiet.train, quiet.cars], [null, []]);
    assert.match(quiet.note, /no train/);
    assert.match((await (await ask({ station: 'Петровский парк', towards: 'ЦСКА' })).json()).note, /start here/);
    assert.match((await (await ask({ station: 'Смоленская', towards: 'Киевская', line: 'Арбатско-Покровская' })).json()).note, /start here/);
    assert.equal(metro.state.hits['/stations/v2/502/wagons'], undefined);

    assert.equal((await ask({ station: 'Хорошёвская' })).status, 400);
    assert.equal((await ask({ station: 'Хорошёвская', towards: 'Киевская' })).status, 404);
  } finally {
    await close(proxy);
    await close(metro.server);
  }
});

test('the proxy does not flip between the trains two metro servers name for one stretch', async () => {
  // The real API answers from servers that hold different trains for the same stretch.
  const train = (id) => ({ success: true, data: { 264: [{ id, way: 'ГП2', prevStation: 264, nextStation: 220, wagons: { 1: id === 'a' ? 'low' : 'high' } }] } });
  const answers = [];
  const metro = await listen((req, res) => {
    const body = req.url === '/schema/v1.0' ? { success: true, data: SCHEMA } : (answers.shift() ?? { success: true, data: {} });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  let clock = 1_000_000;
  const proxy = await listen(createApp({ api: urlOf(metro), now: () => clock }));
  const ask = async (...upstream) => {
    answers.push(...upstream);
    clock += 10_000; // past the cache, like the page's next poll
    return (await (await fetch(`${urlOf(proxy)}/api/train?${new URLSearchParams({ station: 'Хорошёвская', towards: 'ЦСКА' })}`)).json()).train;
  };
  try {
    assert.equal(await ask(train('a')), 'a');
    assert.equal(await ask(train('b')), 'b', 'a train not named before is taken as the newer one');
    assert.equal(await ask(train('a')), 'b', 'the other server repeating its old train changes nothing');
    assert.equal(await ask(train('b')), 'b');
    assert.equal(await ask({ success: true, data: {} }), 'b', 'nor does a server that has no train there');
    assert.equal(await ask(train('c')), 'c', 'a new train replaces it');
    clock += 6 * 60_000; // the feed has not named c for a while: whatever it names now is shown
    assert.equal(await ask(train('a')), 'a');
    clock += 6 * 60_000;
    assert.equal(await ask({ success: true, data: {} }), null, 'and nothing, when it names nothing');
  } finally {
    await close(proxy);
    await close(metro);
  }
});

test('the proxy reports 502 with a reason when the metro API fails or is unreachable', async () => {
  const metro = await mockMetro({ down: true });
  const proxy = await listen(createApp({ api: metro.url }));
  const dead = await listen(createApp({ api: 'http://127.0.0.1:9' }));
  try {
    const failing = await fetch(`${urlOf(proxy)}/api/train?station=a&towards=b`);
    assert.equal(failing.status, 502);
    assert.match((await failing.json()).error, /answered 503/);
    const unreachable = await fetch(`${urlOf(dead)}/api/train?station=a&towards=b`);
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
