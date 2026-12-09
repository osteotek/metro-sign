// Tests for the New York sign and for what makes the signs interchangeable. Run with `node --test tests/`.

import test from 'node:test';
import assert from 'node:assert/strict';

import { localParts, zoneOffset } from '../src/core/clock.js';
import { Framebuffer } from '../src/core/framebuffer.js';
import { optionValue, optionValues } from '../src/core/options.js';
import { SIGNS, signById } from '../src/signs/index.js';
import { bigFigure, figure, tag, text } from '../src/signs/nyc-irt/fonts/text.js';
import { bytesFromBase64 } from '../src/core/base64.js';
import { arrivalsAt, feedFor, feedsFor, parseFeed, readFeeds } from '../src/signs/nyc-irt/feed.js';
import { nyc } from '../src/signs/nyc-irt/index.js';
import { startLive } from '../src/signs/nyc-irt/live.js';
import { BOARD, BULLET, COLOR, PLATFORM, ROW, describe, drawBullet, drawScreen, fitName, idleLines, minutes, palette } from '../src/signs/nyc-irt/screens.js';
import { ArrivalSim, DWELL } from '../src/signs/nyc-irt/sim.js';
import { SCHEDULE } from '../src/signs/nyc-irt/schedule.js';
import { LINES, STOPS } from '../src/signs/nyc-irt/stations.js';
import * as saver from '../saver/entry.js';

const count = (fb, value) => fb.data.reduce((n, v) => n + (v === value), 0);
const rowsLit = (fb, value) => {
  const rows = new Set();
  fb.data.forEach((v, i) => v === value && rows.add(Math.floor(i / fb.width)));
  return [...rows].sort((a, b) => a - b);
};
const train = (route, destination, seconds, direction = 'N') => ({ route, destination, seconds, direction });
const draw = (view, size = PLATFORM) => {
  const fb = new Framebuffer(size.width, size.height);
  drawScreen(fb, { layout: 'platform', turn: 0, clock: localParts(Date.parse('2026-12-03T19:11:42Z') / 1000, 'America/New_York'), ...view });
  return fb;
};

// ----- What every sign provides -----

test('every sign is a module of the same shape, and draws inside its own panel', () => {
  assert.deepEqual(SIGNS.map((s) => s.id), ['moscow', 'nyc', 'london', 'berlin']);
  assert.equal(signById('nyc'), nyc);
  assert.equal(signById('nowhere'), SIGNS[0], 'an unknown sign is the first one');
  for (const sign of SIGNS) {
    const groups = sign.places();
    assert.ok(groups.length > 0 && groups.every((g) => g.id && g.name && /^#[0-9A-F]{6}$/i.test(g.color) && g.stations.length > 1), `${sign.id}: places`);
    assert.ok(groups.some((g) => g.id === sign.defaultPlace.group && g.stations.some((s) => s.name === sign.defaultPlace.station)), `${sign.id}: its default station is on the list`);
    assert.ok(sign.placeParams.includes(sign.placeAnchor));
    for (const option of sign.options) {
      assert.ok(option.key && option.label && ['choice', 'check', 'text'].includes(option.kind), `${sign.id}.${option.key}`);
      assert.equal(optionValue(option, {}), option.default, `${sign.id}.${option.key} defaults`);
      if (option.kind === 'choice') assert.ok(option.choices.some(([value]) => value === option.default));
    }
    // Live data, where a sign has it, is a setting with names for both its states; simulated comes first.
    assert.ok(sign.live.label && sign.live.simulated && sign.live.live, `${sign.id}: live setting`);
    const made = sign.create();
    assert.deepEqual(made.place, sign.defaultPlace);
    assert.ok(made.title && made.badge.cells.length === made.badge.cells[0].length && /^#/.test(made.badge.color));
    const h = made.housing;
    // The LED matrix lies inside the front, and the front inside the housing's footprint.
    assert.ok(h.panel.x >= h.front.x && h.panel.x + made.panel.width <= h.front.x + h.front.width, `${sign.id}: panel across`);
    assert.ok(h.panel.y >= h.front.y && h.panel.y + made.panel.height <= h.front.y + h.front.height, `${sign.id}: panel down`);
    assert.ok(h.front.x >= 0 && h.front.x + h.front.width <= h.width && h.front.y + h.front.height <= h.height, `${sign.id}: front`);
    for (const [x, y] of h.reflection ? [...h.reflection.ceiling, ...h.reflection.glint] : []) assert.ok(x >= 0 && x <= h.front.width && y >= 0 && y <= h.front.height, `${sign.id}: reflections lie on the front`);
    assert.ok(h.led.gap > 0 && h.led.gap < 0.5 && h.led.corner <= 0.5);
    assert.equal(made.palette[0], null);
    const fb = new Framebuffer(made.panel.width, made.panel.height);
    const shown = made.frame(fb, Date.parse('2026-12-03T19:11:24Z'));
    assert.ok(shown.text.length > 10 && typeof shown.sliding === 'boolean');
    assert.ok(fb.data.some(Boolean) && fb.data.every((v) => v < made.palette.length), `${sign.id}: every LED has a colour`);
    // Choosing a station from the list shows it.
    const group = groups[groups.length - 1];
    const chosen = sign.pick(group.id, group.stations[1].name);
    made.apply(Object.fromEntries(Object.entries(chosen).filter(([, value]) => value !== null)));
    assert.deepEqual(made.place, { group: group.id, station: group.stations[1].name });
    assert.equal(sign.pick(group.id, 'No such station'), null);
  }
});

test('option values are text, whatever a host or an address hands over', () => {
  const check = { key: 'cars', kind: 'check', default: '0' };
  for (const on of [true, 1, '1', 'true']) assert.equal(optionValue(check, { cars: on }), '1');
  for (const off of [false, 0, '0', 'false', undefined, null, '', 'maybe']) assert.equal(optionValue(check, { cars: off }), '0');
  const named = { key: 'arrival', kind: 'check', default: 'message', on: 'message', off: 'blank' };
  assert.deepEqual(['blank', 'message', false, 'x'].map((v) => optionValue(named, { arrival: v })), ['blank', 'message', 'blank', 'message']);
  const choice = { key: 'languages', param: 'lang', kind: 'choice', default: 'a', choices: [['a', 'A'], ['b', 'B']], parse: (v) => (v === 'bee' ? 'b' : null) };
  assert.equal(optionValue(choice, { lang: 'b', languages: 'a' }), 'b', 'the address name wins over the key');
  assert.deepEqual(['b', 'bee', 'c', 7].map((v) => optionValue(choice, { languages: v })), ['b', 'b', 'a', 'a']);
  assert.deepEqual(optionValues([check, choice], { cars: true }), { cars: '1', languages: 'a' });
});

test('local time is worked out without time zone data', () => {
  const at = (iso) => Date.parse(iso) / 1000;
  assert.equal(zoneOffset('Europe/Moscow', at('2026-07-01T00:00:00Z')), 3 * 3600);
  // New York: daylight time from the second Sunday of March (8 March 2026, 07:00 UTC) to the
  // first Sunday of November (1 November 2026, 06:00 UTC).
  assert.equal(zoneOffset('America/New_York', at('2026-03-08T06:59:59Z')), -5 * 3600);
  assert.equal(zoneOffset('America/New_York', at('2026-03-08T07:00:00Z')), -4 * 3600);
  assert.equal(zoneOffset('America/New_York', at('2026-11-01T05:59:59Z')), -4 * 3600);
  assert.equal(zoneOffset('America/New_York', at('2026-11-01T06:00:00Z')), -5 * 3600);
  // Against the platform's own time zone data, through a year.
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  for (let day = 0; day < 366; day += 3) {
    const sec = at('2027-01-01T03:30:00Z') + day * 86400 + day * 997;
    const p = Object.fromEntries(format.formatToParts(new Date(sec * 1000)).map((part) => [part.type, part.value]));
    const t = localParts(sec, 'America/New_York');
    assert.deepEqual([t.year, t.month, t.day, t.hour, t.minute, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.weekday]], [Number(p.year), Number(p.month), Number(p.day), Number(p.hour), Number(p.minute), p.weekday], new Date(sec * 1000).toISOString());
  }
});

// ----- The New York sign's drawing -----

test('the New York fonts cover what the sign writes, at the measured sizes', () => {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:-/&\'()') assert.ok(text.has(ch), `text font has "${ch}"`);
  for (const [ch, glyph] of text.glyphs) {
    assert.equal(glyph.rows.length, 14, `"${ch}": 11 rows of capitals and 3 of descender`);
    assert.ok(glyph.rows.every((row) => row.length === glyph.width), `"${ch}" is rectangular`);
  }
  const top = (ch) => text.glyph(ch).rows.findIndex((row) => row.includes('#'));
  assert.deepEqual(['W', 'd', 'l', '2'].map(top), [0, 0, 0, 0], 'capitals, ascenders and digits are 11 LEDs tall');
  assert.deepEqual(['o', 'a', 'n', 'm'].map(top), [3, 3, 3, 3], 'lowercase is 8');
  assert.ok(text.glyph('y').rows[13].includes('#') && !text.glyph('o').rows[11].includes('#'), 'only descenders go below the baseline');
  for (const letters of ['UPT', 'DWN', 'EXP', 'LCL']) for (const ch of letters) assert.ok(tag.has(ch), `tag font has ${ch}`);
  for (const digit of '1234567L') assert.ok(figure.has(digit) && bigFigure.has(digit), `bullet figure ${digit}`);
  for (const [ch, glyph] of bigFigure.glyphs) assert.ok(glyph.rows.length === 10 && glyph.rows.every((row) => row.length === glyph.width), `figure ${ch}`);
  // Every destination and station name can be written.
  for (const name of Object.values(STOPS)) for (const ch of name) assert.ok(text.has(ch), `"${ch}" in ${name}`);
});

test('a platform sign is 176 × 32: two 16-LED rows, each a number, a bullet, a destination and a time', () => {
  assert.deepEqual([PLATFORM, ROW, BULLET], [{ width: 176, height: 32 }, 16, 14]);
  const fb = draw({ trains: [train('6', 'Parkchester', 130), train('6', 'Pelham Bay Park', 320)] });
  // The bullets are green discs 14 LEDs across at the top of each row, two dark rows under them.
  const disc = new Framebuffer(BULLET, BULLET);
  drawBullet(disc, 0, 0, '6');
  for (const y0 of [0, ROW]) {
    for (let y = 0; y < BULLET; y++) for (let x = 0; x < BULLET; x++) assert.equal(fb.get(12 + x, y0 + y), disc.get(x, y), `bullet LED ${x},${y}`);
  }
  assert.ok(count(disc, COLOR.green) > 90 && count(disc, COLOR.green) < 130, 'a disc with its figure cut out');
  // The time ends at the last column; the text keeps clear of it.
  const cols = new Set();
  fb.data.forEach((v, i) => v && cols.add(i % fb.width));
  assert.ok(cols.has(0) && cols.has(175));
  assert.equal(count(fb, COLOR.red), 0, 'nothing is red while both trains are minutes away');
  assert.deepEqual([minutes(130), minutes(59), minutes(60), minutes(-5), minutes(659)], ['2min', '0min', '1min', '0min', '10min']);
  assert.notDeepEqual(draw({ trains: [train('6', 'Parkchester', 130)] }).data, draw({ trains: [train('6', 'Parkchester', 190)] }).data, 'the minutes show');
});

test('the 1, 2 and 3 have red bullets and the 4, 5 and 6 green; an express has a diamond', () => {
  const bullet = (route) => {
    const fb = new Framebuffer(BULLET, BULLET);
    drawBullet(fb, 0, 0, route);
    return fb;
  };
  for (const route of ['1', '2', '3']) assert.ok(count(bullet(route), COLOR.red) > 90 && count(bullet(route), COLOR.green) === 0, route);
  for (const route of ['4', '5', '6']) assert.ok(count(bullet(route), COLOR.green) > 90 && count(bullet(route), COLOR.red) === 0, route);
  // The figure lies wholly inside its bullet: the ring around it is unbroken.
  for (const route of ['1', '2', '3', '4', '5', '6', '7', 'L']) {
    const fb = bullet(route);
    for (let i = 4; i < 10; i++) assert.ok(fb.get(i, 0) && fb.get(i, 13) && fb.get(0, i) && fb.get(13, i), `${route}: edge LED ${i}`);
    for (let i = 3; i < 11; i++) assert.ok(fb.get(i, 1) && fb.get(i, 12) && fb.get(1, i) && fb.get(12, i), `${route}: ring LED ${i}`);
  }
  // A diamond's figure is smaller, and stays clear of its four points.
  for (const [x, y] of [[6, 0], [7, 0], [6, 13], [7, 13], [0, 6], [0, 7], [13, 6], [13, 7]]) assert.ok(bullet('6X').get(x, y), `diamond point ${x},${y}`);
  const [disc, diamond] = [bullet('6'), bullet('6X')];
  assert.ok(disc.get(2, 2) && !diamond.get(2, 2) && diamond.get(7, 0), 'a diamond has no shoulders');
  assert.equal(new Set(['1', '2', '3', '4', '5', '6', '7'].map((r) => bullet(r).toText())).size, 7, 'every figure is distinct');
});

test('an arriving train\'s row turns red, all but its bullet', () => {
  const fb = draw({ trains: [train('5', 'Flatbush Av-Brooklyn College', 20, 'S'), train('2', 'Flatbush Av-Brooklyn College', 150, 'S')] });
  // First row: red text, the 5's bullet still green. Second row: green text, the 2's bullet red.
  const first = new Framebuffer(176, ROW);
  const second = new Framebuffer(176, ROW);
  for (let y = 0; y < ROW; y++) for (let x = 0; x < 176; x++) { first.set(x, y, fb.get(x, y)); second.set(x, y, fb.get(x, ROW + y)); }
  assert.ok(count(first, COLOR.red) > 300 && count(first, COLOR.green) > 90 && count(first, COLOR.green) < 160);
  assert.ok(count(second, COLOR.green) > 300 && count(second, COLOR.red) > 90 && count(second, COLOR.red) < 160);
  for (let x = 30; x < 176; x++) for (let y = 0; y < ROW; y++) assert.notEqual(first.get(x, y), COLOR.green, 'right of the bullet the arriving row is all red');
});

test('the second row takes turns showing the trains after the next one', () => {
  const trains = [train('6', 'Parkchester', 100), train('4', 'Woodlawn', 200), train('6', 'Pelham Bay Park', 300), train('5', 'Eastchester-Dyre Av', 400), train('6', 'Parkchester', 500), train('4', 'Woodlawn', 620), train('5', 'Nereid Av', 700)];
  const turns = [0, 1, 2, 3].map((turn) => draw({ trains, turn }));
  const firstRow = (fb) => fb.data.slice(0, 176 * ROW);
  for (const fb of turns) assert.deepEqual(firstRow(fb), firstRow(turns[0]), 'the first row is always the next train');
  // As timed on video of the real sign: the second and the third train, turn about.
  assert.notDeepEqual(turns[1].data, turns[0].data);
  assert.deepEqual([turns[2].data, turns[3].data], [turns[0].data, turns[1].data], 'then round again; the fourth train waits');
  assert.deepEqual(draw({ trains: trains.slice(0, 2), turn: 1 }).data, draw({ trains: trains.slice(0, 2), turn: 0 }).data, 'with two trains the second row stands still');
  assert.equal(describe({ layout: 'platform', trains }), '6 to Parkchester, 1 min. 4 to Woodlawn, 3 min. 6 to Pelham Bay Park, 5 min');
  // With one train only, the second row is dark.
  assert.deepEqual(rowsLit(draw({ trains: trains.slice(0, 1) }), COLOR.green).filter((y) => y >= ROW), []);
});

test('long destinations are shortened the way the signs do, and never run into the time', () => {
  const room = 176 - 30 - text.measure('10min') - 3;
  assert.equal(fitName('Pelham Bay Park', room), 'Pelham Bay Park');
  assert.equal(fitName('Brooklyn Bridge-City Hall', room), 'Brooklyn Bridge');
  assert.equal(fitName('Flatbush Av-Brooklyn College', 170), 'Flatbush Av-Bklyn Col', 'as photographed at Nevins Street');
  assert.equal(fitName('Flatbush Av-Brooklyn College', room), 'Flatbush Av');
  for (const name of new Set(Object.values(SCHEDULE).flat().map(([, stop]) => STOPS[stop]))) {
    assert.ok(text.measure(fitName(name, room)) <= room, `${name} → ${fitName(name, room)}`);
    const fb = draw({ trains: [train('2', name, 600)] });
    const timeLeft = 176 - text.measure('10min');
    for (let y = 0; y < ROW; y++) for (const x of [timeLeft - 1, timeLeft - 2]) assert.equal(fb.get(x, y), 0, `${name}: a gap before the time`);
  }
});

test('with no trains the sign shows the date in red over the time in green', () => {
  const idle = draw({ trains: [] });
  assert.deepEqual(idleLines({ weekday: 2, month: 3, day: 28, hour: 18, minute: 1 }), ['Tuesday, March 28', '6:01 p.m.']);
  assert.deepEqual(idleLines({ weekday: 0, month: 12, day: 6, hour: 0, minute: 5 })[1], '12:05 a.m.');
  assert.ok(rowsLit(idle, COLOR.red).every((y) => y < ROW) && rowsLit(idle, COLOR.green).every((y) => y >= ROW));
  assert.ok(count(idle, COLOR.red) > 200 && count(idle, COLOR.green) > 100);
  assert.equal(describe({ trains: [], clock: { weekday: 4, month: 12, day: 3, hour: 14, minute: 11 } }), 'Thursday, December 3, 2:11 p.m.');
});

test('the board at fare control lists four trains at once, with an arrow and two tags each', () => {
  assert.deepEqual(BOARD, { width: 272, height: 64 });
  const trains = [train('4', 'Woodlawn', 130), train('6', 'Parkchester', 200, 'S'), train('6X', 'Pelham Bay Park', 320), train('5', 'Nereid Av', 330), train('6', 'Parkchester', 900)];
  const fb = draw({ layout: 'board', trains }, BOARD);
  for (let row = 0; row < 4; row++) {
    let lit = 0;
    for (let y = 0; y < ROW; y++) for (let x = 0; x < BOARD.width; x++) lit += fb.get(x, row * ROW + y) ? 1 : 0;
    assert.ok(lit > 400, `row ${row + 1} has a train`);
    // Each tag is a box 21 LEDs wide and 14 tall: its top edge is one unbroken line.
    for (const x0 of [34, 58]) for (let x = 0; x < 21; x++) assert.ok(fb.get(x0 + x, row * ROW), `row ${row + 1}: tag at ${x0}`);
  }
  assert.notDeepEqual(draw({ layout: 'board', trains: [train('6', 'Parkchester', 200, 'S')] }, BOARD).data, draw({ layout: 'board', trains: [train('6', 'Parkchester', 200, 'N')] }, BOARD).data, 'uptown and downtown are tagged apart');
  assert.equal(describe({ layout: 'board', trains }).split('. ').length, 4);
});

test('the L line has its own sign: the letter and the time in amber, the borough in green capitals', () => {
  const trains = [train('L', '8 Av', 310), train('L', '8 Av', 730), train('L', '8 Av', 1100)];
  const fb = draw({ layout: 'canarsie', trains });
  assert.ok(count(fb, COLOR.amber) > 150 && count(fb, COLOR.green) > 400 && count(fb, COLOR.red) === 0);
  // Two trains, one per row; the third is not shown, and nothing takes turns.
  assert.deepEqual(draw({ layout: 'canarsie', trains, turn: 1 }).data, fb.data);
  assert.deepEqual(draw({ layout: 'canarsie', trains: trains.slice(0, 2) }).data, fb.data);
  assert.notDeepEqual(draw({ layout: 'canarsie', trains: [train('L', 'Canarsie-Rockaway Pkwy', 310, 'S')] }).data, draw({ layout: 'canarsie', trains: [train('L', '8 Av', 310, 'N')] }).data, 'Brooklyn or Manhattan');
  // The amber is the L in the first columns and the time at the right; the borough is between them.
  for (let y = 0; y < 32; y++) for (let x = 8; x < 120; x++) assert.notEqual(fb.get(x, y), COLOR.amber);
  assert.equal(describe({ layout: 'canarsie', trains }), 'L to 8 Av, 5 min. L to 8 Av, 12 min');
  // A sign at an L station is that sign; the same option at a numbered-line station is the usual one.
  const at = Date.parse('2026-12-03T19:11:42Z');
  const lit = (raw) => {
    const sign = nyc.create(raw);
    const out = new Framebuffer(sign.panel.width, sign.panel.height);
    sign.frame(out, at);
    return out;
  };
  assert.ok(count(lit({ line: 'L', station: 'Lorimer St', fixed: '05:10' }), COLOR.amber) > 150);
  assert.equal(count(lit({ line: '6', station: 'Bleecker St', fixed: '05:10' }), COLOR.amber), 0);
  assert.equal(nyc.create({ line: 'L', station: 'Lorimer St' }).badge.color, palette()[COLOR.amber]);
});

test('"train arriving" can stand in for the rows as a train comes in, taking turns with them', () => {
  const trains = [train('6', 'Pelham Bay Park', 20), train('4', 'Woodlawn', 400)];
  const message = draw({ trains, message: true });
  assert.ok(count(message, COLOR.red) > 500 && count(message, COLOR.green) === 0, 'two lines, all red');
  assert.deepEqual(draw({ trains: [train('6', 'Pelham Bay Park', 90), trains[1]], message: true }).data, draw({ trains: [train('6', 'Pelham Bay Park', 90), trains[1]] }).data, 'not while the train is still a minute away');
  // The setting shows it every other four seconds, so the times stay in sight.
  const sign = nyc.create({ fixed: 'none', arriving: '1' });
  const frames = [0, 4000].map((ms) => {
    const fb = new Framebuffer(176, 32);
    sign.frame(fb, Date.parse('2026-12-03T19:11:36Z') + ms);
    return count(fb, COLOR.green);
  });
  assert.deepEqual([frames[0] === 0, frames[1] > 0], [true, true]);
});

test('brightness dims the New York colours too', () => {
  assert.deepEqual(palette(), [null, '#A8F03C', '#FF3B30', '#FFB020']);
  assert.deepEqual(palette(0.5), [null, '#54781e', '#801e18', '#805810']);
});

// ----- Stations and simulated trains -----

test('the station list is the numbered lines and the L, north to south, with the schedule to match', () => {
  assert.deepEqual(LINES.map((l) => l.id), ['1', '2', '3', '4', '5', '6', 'L']);
  for (const line of LINES) {
    assert.ok(line.stations.length >= 24, `${line.id} has its stations`);
    assert.equal(new Set(line.stations.map(([, name]) => name)).size, line.stations.length, `${line.id}: a name picks one station`);
    for (const [id, name] of line.stations) {
      assert.equal(STOPS[id], name);
      assert.ok(SCHEDULE[`${id}N`] || SCHEDULE[`${id}S`], `${name} has trains`);
    }
  }
  assert.deepEqual([LINES[0].stations[0][1], LINES[0].stations.at(-1)[1]], ['Van Cortlandt Park-242 St', 'South Ferry']);
  assert.deepEqual([LINES[5].stations[0][1], LINES[5].stations.at(-1)[1]], ['Pelham Bay Park', 'Brooklyn Bridge-City Hall']);
  assert.deepEqual([LINES[6].stations[0][1], LINES[6].stations.at(-1)[1]], ['8 Av', 'Canarsie-Rockaway Pkwy']);
  for (const [platform, services] of Object.entries(SCHEDULE)) {
    for (const [route, destination, ...days] of services) {
      assert.ok(STOPS[destination], `${platform}: ${route} ends at a known station`);
      assert.equal(days.length, 3);
      for (const day of days) assert.equal(day.split(' ').length, 8, 'eight three-hour bands');
    }
  }
  assert.ok(Object.keys(STOPS).length > 400, 'every station has a name, for trains that end off these lines');
});

test('simulated trains follow the schedule: more at rush hour, fewer at night, never none for long', () => {
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const trainsOver = (platform, start, hours) => {
    const sim = new ArrivalSim({ platforms: [platform], random });
    const t0 = Date.parse(start);
    let arrivals = 0;
    let before = null;
    for (let s = 0; s < hours * 3600; s += 5) {
      const list = sim.trains(t0 + s * 1000);
      assert.ok(list.length > 0, 'there is always a train to wait for');
      for (let i = 1; i < list.length; i++) assert.ok(list[i].seconds >= list[i - 1].seconds, 'soonest first');
      const next = `${list[0].route}|${list[0].destination}`;
      if (before !== null && list[0].seconds > before.seconds + 30) arrivals++; // the train on top left
      before = { next, seconds: list[0].seconds };
    }
    return arrivals / hours;
  };
  // Bleecker St uptown (the 6): New York is UTC−5 in December.
  const rush = trainsOver('637N', '2026-12-09T13:00:00Z', 2); // 8 to 10 on a Wednesday morning
  const night = trainsOver('637N', '2026-12-09T07:00:00Z', 2); // 2 to 4 at night
  assert.ok(rush > 10 && rush < 30, `rush hour: ${rush} trains an hour`);
  assert.ok(night >= 2 && night < 8, `night: ${night} trains an hour`);
  // A train stays on the list, at zero, while it stands at the platform, then gives way.
  const sim = new ArrivalSim({ platforms: ['637N'], random });
  const t0 = Date.parse('2026-12-09T17:00:00Z');
  const first = sim.trains(t0)[0];
  assert.equal(sim.trains(t0 + (first.seconds + DWELL - 1) * 1000)[0].seconds, 0);
  assert.ok(sim.trains(t0 + (first.seconds + DWELL) * 1000)[0].seconds > 0);
  // Both directions for the board.
  const both = new ArrivalSim({ platforms: ['637N', '637S'], random }).trains(t0);
  assert.deepEqual([...new Set(both.map((t) => t.direction))].sort(), ['N', 'S']);
});

test('the New York sign module: station, direction, layout, and a frozen sign for testing', () => {
  const t = Date.parse('2026-12-03T19:11:42Z');
  const made = nyc.create({ line: '1', station: 'South Ferry', direction: 'N' });
  assert.deepEqual([made.title, made.platforms, made.panel], ['South Ferry', ['142N'], PLATFORM]);
  assert.deepEqual(nyc.create({ station: '142' }).place, { group: '1', station: 'South Ferry' }, 'a station by its stop id');
  // South Ferry is the end of the line: trains leave uptown only, whichever way is asked for.
  assert.deepEqual(nyc.create({ line: '1', station: 'South Ferry', direction: 'S' }).platforms, ['142N']);
  assert.deepEqual(nyc.create({ line: '1', station: 'Van Cortlandt Park-242 St', direction: 'N' }).platforms, ['101S']);
  assert.deepEqual(nyc.create({ line: '1', station: 'Times Sq-42 St', direction: 'S' }).platforms, ['127S']);
  for (const line of LINES) for (const [id, name] of line.stations) {
    const sign = nyc.create({ line: line.id, station: name, fixed: '02:48' });
    assert.match(sign.frame(new Framebuffer(176, 32), t).text, / min/, `${name} (${id}) has trains to show`);
  }
  assert.deepEqual(nyc.create({ line: '6', station: 'Times Sq-42 St' }).place.group, '1', 'a station on another line than the one named');
  assert.deepEqual(nyc.create({ line: 'x', station: 'Nowhere' }).place, nyc.defaultPlace);
  made.apply({ line: '1', station: 'South Ferry', direction: 'S', layout: 'board', brightness: '50' });
  assert.deepEqual([made.platforms, made.panel, made.palette[1]], [['142N', '142S'], BOARD, '#54781e']);
  assert.equal(made.housing.width, BOARD.width + 16, 'the housing grows with the panel');

  const text = (raw, at = t) => {
    const sign = nyc.create(raw);
    return sign.frame(new Framebuffer(sign.panel.width, sign.panel.height), at).text;
  };
  assert.match(text({ fixed: '02:48' }), /^\d to [^,]+, 2 min\. /);
  assert.match(text({ fixed: 'none' }), /^\d to [^,]+, 0 min\. /);
  assert.equal(text({ fixed: 'closed' }), 'Thursday, December 3, 2:11 p.m.', 'New York time');
  assert.equal(nyc.create({ fixed: '02:48' }).frozen, true);
  // A frozen sign's second row still takes its turns.
  const frozen = nyc.create({ fixed: '02:48' });
  const frames = [0, 4000, 8000].map((ms) => {
    const fb = new Framebuffer(176, 32);
    frozen.frame(fb, t + ms);
    return fb.toText();
  });
  assert.ok(frames[0] !== frames[1] && frames[0] === frames[2], 'four seconds a turn');
});

// ----- Real arrivals -----

/** A GTFS-realtime feed as bytes, written by hand: { timestamp, trips: [{ route, stops: [[stop, time]] }] }. */
function encodeFeed({ timestamp, trips }) {
  const varint = (n) => {
    const out = [];
    for (let v = n; ; v = Math.floor(v / 128)) {
      if (v < 128) return [...out, v];
      out.push((v % 128) | 0x80);
    }
  };
  const field = (number, wire, body) => [...varint(number * 8 + wire), ...(wire === 2 ? varint(body.length) : []), ...body];
  const str = (s) => [...Buffer.from(s)];
  const time = (t) => field(2, 0, varint(t));
  const header = field(1, 2, [...field(1, 2, str('1.0')), ...field(3, 0, varint(timestamp))]);
  const entities = trips.flatMap((trip, i) =>
    field(2, 2, [
      ...field(1, 2, str(String(i))),
      ...field(3, 2, [
        ...field(1, 2, [...field(1, 2, str(`trip${i}`)), ...field(5, 2, str(trip.route)), ...field(1001, 2, field(1, 2, str('0L 0958')))]),
        // The first stop has only a departure, as in the real feed; a fixed64 is thrown in to be skipped.
        ...trip.stops.flatMap(([stop, t], n) => field(2, 2, [...(n === 0 ? field(3, 2, time(t)) : field(2, 2, time(t))), ...field(4, 2, str(stop)), ...field(9, 1, [0, 0, 0, 0, 0, 0, 0, 0])])),
      ]),
    ]),
  );
  // An entity that is not a trip update (a vehicle position) is passed over.
  return new Uint8Array([...header, ...entities, ...field(2, 2, [...field(1, 2, str('v')), ...field(4, 2, field(8, 2, str('x')))])]);
}

const NOW = 1796830338;
const FEED = {
  timestamp: NOW,
  trips: [
    { route: '6', stops: [['636N', NOW - 60], ['637N', NOW + 21], ['638N', NOW + 110], ['601N', NOW + 3000]] },
    { route: '5', stops: [['637N', NOW + 249], ['501N', NOW + 2500]] },
    { route: '6X', stops: [['640N', NOW + 100], ['637N', NOW + 300], ['601N', NOW + 2900]] },
    { route: '4', stops: [['636N', NOW + 500], ['637N', NOW + 620]] }, // ends at Bleecker St: nobody waits for it there
    { route: '6', stops: [['637S', NOW + 90], ['640S', NOW + 400]] },
    { route: '6', stops: [['637N', NOW - 200], ['601N', NOW + 2000]] }, // long gone
  ],
};

test('the MTA\'s feed is read without a library', () => {
  const feed = parseFeed(encodeFeed(FEED));
  assert.equal(feed.timestamp, NOW);
  assert.equal(feed.trips.length, 6);
  assert.deepEqual(feed.trips[0], { route: '6', stops: [{ stop: '636N', time: NOW - 60 }, { stop: '637N', time: NOW + 21 }, { stop: '638N', time: NOW + 110 }, { stop: '601N', time: NOW + 3000 }] });
  assert.deepEqual(arrivalsAt(feed, ['637N'], NOW), [
    { route: '6', destination: '601', direction: 'N', due: NOW + 21 },
    { route: '5', destination: '501', direction: 'N', due: NOW + 249 },
    { route: '6X', destination: '601', direction: 'N', due: NOW + 300 },
  ]);
  assert.deepEqual(arrivalsAt(feed, ['637N', '637S'], NOW).map((a) => a.direction), ['N', 'S', 'N', 'N']);
  assert.throws(() => parseFeed(new Uint8Array([0x0b, 0x01])), /wire type/);
  // A download that broke off is refused, wherever it was cut, rather than read as far as it goes.
  const whole = encodeFeed(FEED);
  for (const cut of [1, 2, 9, 40, 41, whole.length - 30, whole.length - 1]) assert.throws(() => parseFeed(whole.subarray(0, cut)), /cut short/, `cut at ${cut}`);
});

test('the sign shows the MTA\'s arrivals while they are under a minute old, then goes back to simulated ones', () => {
  const sign = nyc.create({ line: '6', station: 'Bleecker St' });
  const fb = new Framebuffer(176, 32);
  assert.equal(sign.isLive(NOW * 1000), false);
  sign.setTrains(arrivalsAt(parseFeed(encodeFeed(FEED)), sign.platforms, NOW), NOW);
  assert.equal(sign.isLive(NOW * 1000), true);
  assert.equal(sign.frame(fb, NOW * 1000).text, '6 to Pelham Bay Park, 0 min. 5 to Eastchester-Dyre Av, 4 min. 6 express to Pelham Bay Park, 5 min');
  // It counts the same trains down by itself between answers.
  assert.equal(sign.frame(fb, (NOW + 55) * 1000).text, '5 to Eastchester-Dyre Av, 3 min. 6 express to Pelham Bay Park, 4 min');
  // The MTA's terms: data more than a minute behind must not pass for real time.
  assert.equal(sign.isLive((NOW + 60) * 1000), true);
  assert.equal(sign.isLive((NOW + 61) * 1000), false, 'a minute after the feed was made');
  assert.doesNotMatch(sign.frame(fb, (NOW + 61) * 1000).text, /^5 to Eastchester-Dyre Av, 3 min\. 6 express/, 'simulated again');
  // A feed that was already old when it was read is never shown.
  sign.setTrains(arrivalsAt(parseFeed(encodeFeed(FEED)), sign.platforms, NOW), NOW - 90);
  assert.equal(sign.isLive(NOW * 1000), false);
  sign.setTrains([], NOW + 130);
  assert.match(sign.frame(fb, (NOW + 131) * 1000).text, /(a|p)\.m\.$/, 'the feed has no trains at all: the date and time');
  sign.setTrains(null);
  assert.equal(sign.isLive((NOW + 131) * 1000), false);
});

test('the page reads the MTA\'s feed itself and hands the sign its platforms\' trains', async () => {
  assert.equal(feedFor('637N'), 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs');
  assert.equal(feedFor('L10S'), 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs-l');
  const realNow = Date.now;
  Date.now = () => (NOW + 5) * 1000; // five seconds after the feed was made
  const asked = [];
  let healthy = true;
  const get = async (url) => {
    asked.push(url);
    return healthy ? new Response(encodeFeed(FEED)) : new Response('', { status: 503 });
  };
  const settled = () => new Promise((done) => setTimeout(done, 20));
  try {
    const sign = nyc.create({ line: '6', station: 'Bleecker St' });
    let changes = 0;
    const live = startLive(sign, () => changes++, get);
    assert.match(live.text(), /^No MTA data, simulating \(637N: connecting\)$/);
    await settled();
    assert.deepEqual(asked, [feedFor('637N')], 'one feed, asked for once');
    assert.equal(changes, 1);
    assert.equal(live.status, 'live');
    assert.equal(live.text(), "Arrival times from the MTA's feed; they may not be accurate (637N)");
    assert.equal(sign.frame(new Framebuffer(176, 32), Date.now()).text, '6 to Pelham Bay Park, 0 min. 5 to Eastchester-Dyre Av, 4 min. 6 express to Pelham Bay Park, 4 min');
    // The freshness counts from when the MTA made the feed, not from when the page read it.
    Date.now = () => (NOW + 61) * 1000;
    assert.equal(live.status, 'offline');
    live.stop();
    assert.equal(sign.isLive((NOW + 5) * 1000), false, 'stopping forgets the trains');

    // A feed that is already more than a minute behind is not shown, and the status says why.
    Date.now = () => (NOW + 200) * 1000;
    const late = startLive(sign, () => {}, get);
    await settled();
    assert.equal(late.status, 'offline');
    assert.equal(late.text(), "Simulating: the MTA's feed is 3 min behind (637N)");
    late.stop();

    // The feed failing is not an error for the sign: it goes on simulating.
    healthy = false;
    Date.now = () => (NOW + 5) * 1000;
    const down = startLive(sign, () => {}, get);
    await settled();
    assert.equal(down.text(), "No MTA data, simulating (637N: the MTA's feed answered 503)");
    assert.match(sign.frame(new Framebuffer(176, 32), Date.now()).text, / min/);
    down.stop();
  } finally {
    Date.now = realNow;
  }
});

// ----- The savers -----

test('base64 is read without the engine\'s help', () => {
  const bytes = Uint8Array.from({ length: 700 }, (_, i) => (i * 37 + 11) % 256);
  for (const length of [0, 1, 2, 3, 4, 5, 700]) {
    const part = bytes.subarray(0, length);
    assert.deepEqual([...bytesFromBase64(Buffer.from(part).toString('base64'))], [...part], `${length} bytes`);
  }
  assert.deepEqual([...bytesFromBase64('AQID\nBA==')], [1, 2, 3, 4], 'line breaks and padding are passed over');
  assert.deepEqual([...bytesFromBase64('AQIDBA')], [1, 2, 3, 4], 'padding is optional');
});

test('a screen saver can show live arrivals: it is told what to fetch and hands back what it got', () => {
  const stored = { sign: 'nyc', 'nyc.line': '6', 'nyc.station': 'Bleecker St' };
  assert.equal(saver.configure(stored).live, null, 'simulated unless asked for');
  assert.equal(saver.configure({ ...stored, 'nyc.live': '0' }).live, null);
  assert.equal(saver.configure({ ...stored, 'nyc.live': '1' }, 1, '02:48').live, null, 'a frozen sign fetches nothing');
  assert.equal(saver.configure({ 'nyc.live': '1', live: '1' }).live, null, 'the Moscow sign has no live data a saver can fetch');
  const chosen = saver.configure({ ...stored, 'nyc.live': '1' });
  assert.deepEqual(chosen.live, { urls: [feedFor('637N')], interval: 30 });
  assert.deepEqual(saver.configure({ ...stored, 'nyc.live': '1', 'nyc.line': 'L', 'nyc.station': 'Lorimer St' }).live.urls, [feedFor('L10N')]);
  assert.deepEqual(feedsFor(['637N', '637S', 'L10N']), [feedFor('637N'), feedFor('L10N')], 'each feed once');

  // What the host fetched comes back as base64 text, one per address.
  saver.configure({ ...stored, 'nyc.live': '1' });
  const body = Buffer.from(encodeFeed(FEED)).toString('base64');
  assert.equal(saver.feed([body], (NOW + 5) * 1000), '');
  const lit = (frame) => frame.data.reduce((n, v) => n + (v ? 1 : 0), 0);
  const live = saver.frame((NOW + 5) * 1000).data.slice();
  const expected = nyc.create({ line: '6', station: 'Bleecker St' });
  expected.setTrains(readFeeds([encodeFeed(FEED)], ['637N'], NOW + 5).trains, NOW);
  const fb = new Framebuffer(176, 32);
  expected.frame(fb, (NOW + 5) * 1000);
  assert.deepEqual(live, fb.data, 'the saver shows the feed\'s trains');
  assert.ok(lit({ data: live }) > 500);
  // Rubbish is refused with a reason, and the sign carries on.
  assert.match(saver.feed(['AAAA'], (NOW + 5) * 1000), /cut short|could not be read|wire type/);
  assert.match(saver.feed([], (NOW + 5) * 1000), /could not be read/);
  assert.ok(lit(saver.frame((NOW + 5) * 1000)) > 500);
  saver.configure({});
  assert.equal(saver.feed([body], NOW * 1000), 'this sign has no live data');

  // The dialogs offer it where a sign has it, and what they save is read back.
  const shown = saver.dialog({ ...stored, 'nyc.live': '1' }, 1);
  assert.deepEqual(shown.options[0], { key: 'live', kind: 'choice', label: 'Arrivals', value: '1', on: '1', off: '0', choices: [{ value: '0', label: 'Simulated, from the timetable' }, { value: '1', label: 'Live, from the MTA' }] });
  assert.equal(saver.dialog(stored, 1).options[0].value, '0');
  assert.ok(!saver.dialog({}, 1).options.some((o) => o.key === 'live'), 'not for the Moscow sign');
  const kept = saver.storing('nyc', [{ group: '6', station: 'Bleecker St' }], { live: '1', direction: 'N' });
  assert.equal(kept.set['nyc.live'], '1');
  assert.deepEqual(saver.configure(kept.set).live, chosen.live);
  assert.ok(saver.storedNames().includes('nyc.live') && !saver.storedNames().includes('live'));
  saver.configure();
});

test('the savers show the New York sign from their stored settings', () => {
  const t = Date.parse('2026-12-03T19:11:42Z');
  const chosen = saver.configure({ sign: 'nyc', 'nyc.line': '1', 'nyc.station': 'South Ferry', 'nyc.brightness': '50' }, 1, '02:48');
  assert.deepEqual([chosen.sign, chosen.line, chosen.station, chosen.width, chosen.height], ['nyc', '1', 'South Ferry', 176, 32]);
  assert.deepEqual(chosen.palette, ['', '#54781e', '#801e18', '#805810']);
  assert.deepEqual([chosen.housing.mount.kind, chosen.housing.marks, chosen.housing.box], ['poles', null, null]);
  assert.equal(saver.frame(t).data.length, 176 * 32);
  assert.ok(saver.frame(t).data.includes(COLOR.red), 'the 1 has a red bullet');
  const board = saver.configure({ sign: 'nyc', 'nyc.layout': 'board' }, 1, '02:48');
  assert.deepEqual([board.width, board.height, saver.frame(t).data.length], [272, 64, 272 * 64]);
  const shown = saver.dialog({ sign: 'nyc', 'nyc.line.2': '4', 'nyc.station.2': 'Woodlawn' }, 2);
  assert.deepEqual(shown.places, [nyc.defaultPlace, null, { group: '4', station: 'Woodlawn' }]);
  assert.deepEqual(shown.options.map((o) => o.key), ['live', 'direction', 'layout', 'arriving', 'brightness']);
  assert.equal(shown.groups[5].title, '6 · Lexington Avenue Local');
  assert.equal(saver.configure({ sign: 'nyc', 'nyc.line.2': '4', 'nyc.station.2': 'Woodlawn' }, 2).station, 'Woodlawn');
  saver.configure();
});
