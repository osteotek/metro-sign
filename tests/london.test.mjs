// Tests for the London Underground indicator. Run with `node --test tests/`.

import test from 'node:test';
import assert from 'node:assert/strict';

import { ArrivalSim } from '../src/core/arrival-sim.js';
import { localParts, zoneOffset } from '../src/core/clock.js';
import { Framebuffer } from '../src/core/framebuffer.js';
import { textFromBytes } from '../src/core/utf8.js';
import { arrivalsFrom, feedFor } from '../src/signs/london-tube/feed.js';
import { central, clock, small, tall } from '../src/signs/london-tube/fonts/text.js';
import { london } from '../src/signs/london-tube/index.js';
import { startLive } from '../src/signs/london-tube/live.js';
import { stationName } from '../src/signs/london-tube/names.js';
import { BAND_HOURS, DESTINATIONS, HEADWAYS, SCHEDULE } from '../src/signs/london-tube/schedule.js';
import { COLOR, KINDS, PANEL, WINDOWS, describe, drawScreen, timeText } from '../src/signs/london-tube/screens.js';
import { hasService, servicesFor, simFor } from '../src/signs/london-tube/sim.js';
import { LINES } from '../src/signs/london-tube/stations.js';
import * as saver from '../saver/entry.js';

const at = (iso) => Date.parse(iso);
const MILE_END = [
  { destination: 'Check Front of Train', seconds: 60 },
  { destination: 'Check Front Of Train', seconds: 120 },
  { destination: "Hammersmith via King's Cross", seconds: 240 },
];
const draw = (view) => {
  const fb = new Framebuffer(PANEL.width, PANEL.height);
  drawScreen(fb, { kind: 'three', trains: MILE_END, clock: { hour: 10, minute: 31, second: 31 }, line: 'Central', ...view });
  return fb;
};
/** The columns and rows with a lit LED inside a box of the matrix: { left, right, top, bottom }, or null. */
function extent(fb, x0 = 0, y0 = 0, x1 = fb.width, y1 = fb.height) {
  let box = null;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!fb.get(x, y)) continue;
      box = box ? { left: Math.min(box.left, x), right: Math.max(box.right, x), top: Math.min(box.top, y), bottom: Math.max(box.bottom, y) } : { left: x, right: x, top: y, bottom: y };
    }
  }
  return box;
}
const inWindow = (x, y) => WINDOWS.some((w) => x >= w.x && x < w.x + w.width && y >= w.y && y < w.y + w.height);
const random = (seed = 7) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// ----- Letters -----

test('the London fonts cover what the sign writes, at the measured sizes', () => {
  const needed = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 \'&()-.,/';
  for (const [name, font, rows] of [['tall', tall, 10], ['small', small, 7], ['central', central, 10]]) {
    for (const ch of needed) {
      assert.ok(font.has(ch), `${name} has ${ch}`);
      const glyph = font.glyph(ch);
      assert.equal(glyph.rows.length, rows, `${name} ${ch}: rows`);
      assert.ok(glyph.rows.every((row) => row.length === glyph.width), `${name} ${ch}: a rectangle`);
    }
  }
  // Mile End's letters: capitals and figures 6 wide and 9 tall (T is 7 wide), a space 4.
  for (const ch of 'CFHKO1234') assert.equal(tall.glyph(ch).width, 6, ch);
  assert.equal(tall.glyph('T').width, 7);
  assert.equal(tall.glyph(' ').width, 4);
  assert.ok(tall.glyph('H').rows[8].includes('#') && !tall.glyph('H').rows[9].includes('#'), 'a capital stands on row 8');
  // Its small letters stand a row higher than its capitals, and a tail hangs two rows below that.
  assert.ok(tall.glyph('a').rows[7].includes('#') && !tall.glyph('a').rows[8].includes('#'));
  assert.ok(!tall.glyph('a').rows[1].includes('#') && tall.glyph('a').rows[2].includes('#'), 'x-height 6');
  assert.ok(tall.glyph('g').rows[9].includes('#'));
  // The letters copied from the photo, as they were read off it.
  assert.deepEqual(tall.glyph('C').rows.slice(0, 9), ['.####.', '#....#', '#.....', '#.....', '#.....', '#.....', '#.....', '#....#', '.####.']);
  assert.deepEqual(tall.glyph('k').rows.slice(0, 8), ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#']);
  assert.deepEqual(tall.glyph('1').rows.slice(0, 3), ['...#..', '..##..', '...#..']);
  // Northwood's: 5 × 7, the small letters again a row above the capitals' feet.
  assert.deepEqual(small.glyph('M').rows, ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#']);
  assert.deepEqual(small.glyph('g').rows, ['.....', '.####', '#...#', '#...#', '.####', '....#', '.###.']);
  assert.ok(!small.glyph('a').rows[6].includes('#') && small.glyph('a').rows[5].includes('#'));
  // The clock's figures are 7 wide and 8 tall, their uprights two LEDs thick.
  for (const ch of '0123456789') assert.deepEqual([clock.glyph(ch).width, clock.glyph(ch).rows.length], [7, 8], ch);
  assert.deepEqual(clock.glyph('0').rows[3], '##...##');
});

// ----- The screen -----

test('the Mile End screen: three rows 11 apart, the time in its own field, the clock under the middle', () => {
  const fb = draw();
  // Row 1: the 1 in the number's place (its stem in column 3), the destination from column 9.
  assert.deepEqual(extent(fb, 0, 0, 9, 11), { left: 2, right: 3, top: 0, bottom: 8 });
  assert.equal(extent(fb, 6, 0, 200, 11).left, 9);
  // "1 min": the 1's stem in column 226, "min" from column 235; "mins" ends in the last column.
  assert.deepEqual([extent(fb, 200, 0, 232, 11).right, extent(fb, 232, 0, 256, 11).left, extent(fb, 232, 0, 256, 11).right], [226, 235, 249]);
  assert.deepEqual([extent(fb, 200, 11, 232, 22).right, extent(fb, 232, 11, 256, 22).right], [228, 255]);
  // Rows start 11 LEDs apart; only a tail (the g of King's) reaches a row's tenth LED row.
  assert.deepEqual([extent(fb, 0, 11, 9, 22).top, extent(fb, 0, 22, 9, 32).top], [11, 22]);
  assert.equal(extent(fb, 0, 22, 256, 32).bottom, 31);
  assert.equal(extent(fb, 0, 0, 256, 11).bottom, 8);
  // The destination as the photo has it, capital O and all.
  const again = draw({ trains: [{ destination: 'Check Front Of Train', seconds: 60 }] });
  for (let x = 0; x < 256; x++) for (let y = 0; y < 11; y++) assert.equal(again.get(x, y), fb.get(x, y), `${x},${y}`);
  // The clock: six figures in 60 columns under the middle of the rows, no colons.
  assert.deepEqual(extent(fb, 0, 32, 256, 40), { left: 99, right: 155, top: 32, bottom: 39 });
  assert.equal(extent(draw({ clock: { hour: 20, minute: 0, second: 8 } }), 0, 32, 256, 40).left, 98);
  assert.equal(extent(draw({ clock: { hour: 20, minute: 0, second: 8 } }), 0, 32, 256, 40).right, 157);
  assert.equal(extent(fb, 114, 32, 120, 40), null, 'dark where a colon would be');
  assert.ok(fb.data.every((v) => v === 0 || v === COLOR.amber));
  assert.equal(describe({ kind: 'three', trains: MILE_END, clock: { hour: 10, minute: 31, second: 31 } }), "1 Check Front Of Train, 1 min. 2 Check Front Of Train, 2 mins. 3 Hammersmith via King's Cross, 4 mins. 10:31:31");
});

test('times are whole minutes; a train about to arrive has none', () => {
  assert.deepEqual([240, 119, 90, 60, 31, 29, 0, -5].map((s) => timeText(s)), ['4 mins', '2 mins', '2 mins', '1 min', '1 min', '', '', '']);
  assert.equal(timeText(180, true), '3 Mins');
  const fb = draw({ trains: [{ destination: 'Epping', seconds: 10 }, { destination: 'Loughton', seconds: 700 }] });
  assert.equal(extent(fb, 150, 0, 256, 11), null, 'no time for a train coming in');
  // Two figures of minutes still end in the minutes' column and start further left.
  assert.deepEqual([extent(fb, 200, 11, 232, 22).left, extent(fb, 200, 11, 232, 22).right], [218, 228]);
  // A long destination stops short of the time.
  const long = draw({ trains: [{ destination: 'Heathrow Terminal 5 via Terminals 2 & 3 and Hatton Cross', seconds: 700 }] });
  assert.ok(extent(long, 9, 0, 232, 11).left === 9 && extent(long, 9, 0, 216, 11).right < 213);
});

test('with no trains only the clock shows; nothing is ever lit outside the two windows', () => {
  const empty = draw({ trains: [] });
  assert.equal(extent(empty, 0, 0, 256, 32), null);
  assert.ok(extent(empty, 0, 32, 256, 40));
  for (const kind of Object.keys(KINDS)) {
    const fb = draw({ kind, trains: [...MILE_END, ...MILE_END], clock: { hour: 23, minute: 58, second: 48 } });
    fb.data.forEach((v, i) => assert.ok(!v || inWindow(i % fb.width, Math.floor(i / fb.width)), `${kind}: LED ${i % fb.width},${Math.floor(i / fb.width)}`));
  }
});

test('the other kinds of indicator lay the same matrix out their own way', () => {
  // Northwood: 5 × 7 letters in rows 8 apart, the destination from column 10, the time against the edge.
  const northwood = draw({ kind: 'small' });
  assert.deepEqual([4, 12, 20].map((y) => extent(northwood, 0, y, 9, y + 8).top), [4, 12, 20]);
  assert.equal(extent(northwood, 6, 12, 200, 20).left, 10);
  assert.equal(extent(northwood, 200, 12, 256, 20).right, 255);
  assert.ok(extent(northwood, 114, 32, 120, 40), 'its clock has colons');
  // The Northern line's: two rows 12 apart, from column 14.
  const northern = draw({ kind: 'two' });
  assert.deepEqual([extent(northern, 0, 0, 9, 16).top, extent(northern, 0, 16, 9, 32).top], [5, 17]);
  assert.equal(extent(northern, 6, 5, 200, 15).left, 14);
  assert.equal(extent(northern, 0, 28, 256, 32), null, 'no third train');
  // The Central line's: trains in orange, the line's name in green under them, hours and minutes only.
  const line = draw({ kind: 'central', line: 'Central' });
  const colours = (y0, y1) => new Set(line.data.slice(y0 * 256, y1 * 256).filter(Boolean));
  assert.deepEqual([[...colours(0, 20)], [...colours(21, 32)], [...colours(32, 40)]], [[COLOR.orange], [COLOR.green], [COLOR.orange]]);
  const name = extent(line, 0, 21, 256, 32);
  assert.ok(Math.abs(name.left - (255 - name.right)) <= 1, 'the name is centred');
  assert.equal(extent(line, 200, 0, 256, 10).right, 255);
  const clockBox = extent(line, 0, 32, 256, 40);
  assert.ok(clockBox.right - clockBox.left < 30 && Math.abs(clockBox.left + clockBox.right - 255) <= 2, 'a short clock in the middle');
  assert.match(describe({ kind: 'central', trains: [], clock: { hour: 13, minute: 10, second: 4 } }), /^13:10$/);
});

// ----- Stations and timetable figures -----

test('the station list is the eleven lines in order, each direction named, with figures to match', () => {
  assert.deepEqual(LINES.map((l) => l.id), ['bakerloo', 'central', 'circle', 'district', 'hammersmith-city', 'jubilee', 'metropolitan', 'northern', 'piccadilly', 'victoria', 'waterloo-city']);
  const all = LINES.flatMap((l) => l.stations);
  assert.ok(all.length > 370 && all.length < 420);
  // A code is the three letters that end the station's id in TfL's data; the two stations of the
  // Battersea extension have ids of another shape, kept whole.
  assert.ok(all.every(([code, name]) => /^([A-Z0-9]{3}|940GZZ[A-Z]{6})$/.test(code) && name && !/Underground/.test(name)), 'short codes, plain names');
  assert.equal(feedFor('northern', '940GZZNEUGST'), 'https://api.tfl.gov.uk/Line/northern/Arrivals/940GZZNEUGST');
  const centralLine = LINES.find((l) => l.id === 'central');
  assert.deepEqual([centralLine.stations[0][1], centralLine.stations.at(-1)[1]], ['West Ruislip', 'Epping']);
  assert.ok(centralLine.stations.findIndex(([, n]) => n === 'Bank') < centralLine.stations.findIndex(([, n]) => n === 'Mile End'));
  assert.deepEqual([centralLine.directions.outbound.name, centralLine.directions.inbound.name], ['Eastbound', 'Westbound']);
  assert.match(centralLine.directions.outbound.towards, /Epping/);
  for (const line of LINES) {
    assert.match(line.color, /^#[0-9A-F]{6}$/);
    for (const direction of ['outbound', 'inbound']) {
      const d = line.directions[direction];
      assert.ok(d.name && d.towards && d.words[0] === d.name, `${line.id} ${direction}`);
    }
    for (const [code, name] of line.stations) {
      assert.ok(hasService(line.id, code, 'outbound') || hasService(line.id, code, 'inbound'), `${line.id} ${name} has trains`);
    }
    // The two directions go to different places.
    assert.notEqual(line.directions.outbound.towards, line.directions.inbound.towards, line.id);
  }
  // Every entry: its hours for four kinds of day, then services with a character per band.
  assert.equal(BAND_HOURS, 3);
  for (const [key, [hours, ...services]] of Object.entries(SCHEDULE)) {
    assert.match(key, /^[a-z-]+\/[A-Z0-9]+\/[oi]$/);
    assert.match(hours, /^(\d+-\d+|-)( (\d+-\d+|-)){3}$/, key);
    assert.ok(services.length > 0, key);
    for (const [destination, weekday, friday, saturday, sunday] of services) {
      assert.ok(DESTINATIONS[destination], key);
      for (const figures of [weekday, friday || weekday, saturday, sunday]) {
        assert.equal(figures.length, 10, key);
        assert.ok([...figures].every((ch) => HEADWAYS[parseInt(ch, 36)] !== undefined), key);
      }
    }
  }
  // Every name the sign may have to write is within its letters, in each kind's face.
  const names = [...DESTINATIONS, ...LINES.map((l) => `${l.name} Line`), 'Check Front Of Train', 'Edgware Road (Circle)', 'Heathrow T5 via T2&3'];
  for (const [face, font] of [['tall', tall], ['small', small], ['central', central]]) {
    for (const name of names) for (const ch of name) assert.ok(font.has(ch), `${face} cannot write "${ch}" of ${name}`);
  }
  // And every platform's sign draws, in every kind, at any hour.
  const fb = new Framebuffer(PANEL.width, PANEL.height);
  for (const line of LINES) {
    for (const [, name] of line.stations) {
      for (const direction of ['outbound', 'inbound']) {
        const sign = london.create({ line: line.id, station: name, direction, kind: ['three', 'small', 'two', 'central'][name.length % 4], fixed: '03:10' });
        assert.ok(sign.frame(fb, at('2026-12-09T12:00:00Z')).text.length > 8, `${line.id} ${name} ${direction}`);
        fb.data.forEach((v, i) => assert.ok(!v || inWindow(i % fb.width, Math.floor(i / fb.width)), `${line.id} ${name}`));
      }
    }
  }
  // Where a line has two ways to a place, the destination says which.
  assert.ok(DESTINATIONS.includes('Hainault via Newbury Park') && DESTINATIONS.includes('Morden via Bank') && DESTINATIONS.includes('Edgware via CX'));
  assert.equal(stationName('Mile End Underground Station'), 'Mile End');
  assert.equal(stationName('Paddington (H&C Line)-Underground'), 'Paddington');
  assert.equal(stationName('Kensington (Olympia)'), 'Kensington (Olympia)');
});

test('London time is worked out without time zone data', () => {
  const sec = (iso) => Date.parse(iso) / 1000;
  // Summer time from the last Sunday of March (29 March 2026) to the last of October (25 October 2026), at 1:00 UTC.
  assert.equal(zoneOffset('Europe/London', sec('2026-03-29T00:59:59Z')), 0);
  assert.equal(zoneOffset('Europe/London', sec('2026-03-29T01:00:00Z')), 3600);
  assert.equal(zoneOffset('Europe/London', sec('2026-10-25T00:59:59Z')), 3600);
  assert.equal(zoneOffset('Europe/London', sec('2026-10-25T01:00:00Z')), 0);
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  for (let day = 0; day < 366 * 3; day += 2) {
    const moment = sec('2026-01-01T00:30:00Z') + day * 86400 + day * 997;
    const p = Object.fromEntries(format.formatToParts(new Date(moment * 1000)).map((part) => [part.type, part.value]));
    const t = localParts(moment, 'Europe/London');
    assert.deepEqual([t.year, t.month, t.day, t.hour, t.minute, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.weekday]], [Number(p.year), Number(p.month), Number(p.day), Number(p.hour), Number(p.minute), p.weekday], new Date(moment * 1000).toISOString());
  }
});

// ----- Simulated trains -----

test('simulated trains follow the timetable: frequent by day, none in the small hours, and the Night Tube', () => {
  // Mile End, eastbound on the Central line, a Wednesday morning.
  const sim = simFor('central', 'MED', 'outbound', random());
  const morning = sim.trains(at('2026-12-09T08:30:00Z'));
  assert.ok(morning.length >= 8, `${morning.length} trains in three quarters of an hour`);
  assert.ok(morning[0].seconds < 300 && morning.every((t, i) => i === 0 || t.seconds >= morning[i - 1].seconds));
  assert.ok(morning.every((t) => typeof t.destination === 'string' && t.destination.length > 2));
  assert.ok(new Set(morning.map((t) => t.destination)).size >= 2, 'several destinations');
  // Counted over an hour, about what the figures say.
  const seen = new Set();
  const fresh = simFor('central', 'MED', 'outbound', random(3));
  for (let s = 0; s < 3600; s += 20) fresh.trains(at('2026-12-09T12:00:00Z') + s * 1000).forEach((t) => t.seconds === 0 && seen.add(Math.round((s - 0) / 60) + t.destination));
  assert.ok(seen.size >= 12 && seen.size <= 40, `${seen.size} trains called in an hour`);
  // 03:10 on a Thursday: closed. The first trains come back before half past six.
  const night = simFor('central', 'MED', 'outbound', random());
  assert.deepEqual(night.trains(at('2026-12-10T03:10:00Z')), []);
  assert.deepEqual(night.trains(at('2026-12-10T04:00:00Z')), []);
  assert.ok(night.trains(at('2026-12-10T06:25:00Z')).length > 0);
  // 02:10 on a Saturday is Friday's Night Tube; the same hour on a Wednesday has nothing.
  assert.ok(simFor('central', 'MED', 'outbound', random()).trains(at('2026-12-12T02:10:00Z')).length > 0);
  assert.deepEqual(simFor('central', 'MED', 'outbound', random()).trains(at('2026-12-09T02:10:00Z')), []);
  // The sub-surface lines have no Night Tube.
  assert.deepEqual(simFor('district', 'MED', 'outbound', random()).trains(at('2026-12-12T02:10:00Z')), []);
  // The Waterloo & City line is shut on Sundays.
  assert.ok(simFor('waterloo-city', 'WLO', 'outbound', random()).trains(at('2026-12-09T09:00:00Z')).length > 0);
  assert.deepEqual(simFor('waterloo-city', 'WLO', 'outbound', random()).trains(at('2026-12-13T12:00:00Z')), []);
  // A platform with no trains that way has no services.
  assert.deepEqual(servicesFor('central', 'EPG', 'outbound'), []);
  assert.ok(servicesFor('central', 'EPG', 'inbound').length > 0);
});

test('the simulator is the one New York uses: services, each with its own interval', () => {
  const sim = new ArrivalSim({
    zone: 'Europe/London',
    bandSeconds: 900,
    bands: 96,
    random: random(),
    services: [
      { train: { destination: 'A' }, headwayAt: () => 5 },
      { train: { destination: 'B' }, headwayAt: (sec) => (localParts(sec, 'Europe/London').hour >= 12 ? 10 : 0) },
    ],
  });
  const before = sim.trains(at('2026-12-09T09:00:00Z'));
  assert.ok(before.length >= 7 && before.every((t) => t.destination === 'A'));
  const after = sim.trains(at('2026-12-09T12:30:00Z'));
  assert.ok(after.some((t) => t.destination === 'B'));
});

// ----- The sign module -----

test('the London sign module: station, direction, kind, and a frozen sign for testing', () => {
  const sign = london.create();
  assert.deepEqual(sign.place, { group: 'central', station: 'Mile End' });
  assert.deepEqual([sign.panel.width, sign.panel.height], [256, 40]);
  assert.deepEqual(sign.platforms, ['central/MED/o']);
  assert.equal(sign.title, 'Mile End');
  assert.deepEqual(sign.values, { direction: 'outbound', kind: 'three', brightness: '100' });
  // The housing: a painted box whose windows are the only places with LEDs.
  const h = sign.housing;
  assert.match(h.front.color, /^#[0-9A-F]{6}$/i);
  assert.deepEqual(h.windows, WINDOWS);
  assert.ok(h.windows.every((w) => w.x >= 0 && w.y >= 0 && w.x + w.width <= sign.panel.width && w.y + w.height <= sign.panel.height));
  assert.equal(h.reflection, null);
  // The other way, by its setting; and a station found without its line, or by its code.
  sign.apply({ line: 'central', station: 'Mile End', direction: 'inbound' });
  assert.deepEqual([sign.platforms, sign.direction], [['central/MED/i'], 'inbound']);
  assert.deepEqual(london.create({ station: 'Cockfosters' }).place, { group: 'piccadilly', station: 'Cockfosters' });
  assert.deepEqual(london.create({ line: 'Victoria', station: 'OXC' }).place, { group: 'victoria', station: 'Oxford Circus' });
  assert.deepEqual(london.create({ line: 'central', station: 'Nowhere' }).place, london.defaultPlace);
  // At the end of a line the sign is for the only way trains go.
  assert.equal(london.create({ line: 'central', station: 'Epping', direction: 'outbound' }).direction, 'inbound');
  assert.equal(london.create({ line: 'victoria', station: 'Brixton', direction: 'inbound' }).direction, 'outbound');
  // Frozen for testing: the platform's own destinations at fixed times, or none.
  const fb = new Framebuffer(256, 40);
  const frozen = london.create({ fixed: '02:48' });
  assert.ok(frozen.frozen && !sign.frozen);
  const one = frozen.frame(fb, at('2026-12-03T19:11:42Z')).text;
  assert.match(one, /^1 .+, 3 mins\. 2 .+, 4 mins\. 3 .+, 6 mins\. 19:11:42$/);
  assert.equal(frozen.frame(fb, at('2026-12-03T22:11:42Z')).text.slice(0, -8), one.slice(0, -8), 'the same trains whenever');
  assert.match(london.create({ fixed: 'none' }).frame(fb, at('2026-12-03T19:11:42Z')).text, /^1 [^,]+\. 2 .+, 1 min\./);
  assert.equal(london.create({ fixed: 'closed' }).frame(fb, at('2026-07-03T19:11:42Z')).text, '20:11:42', 'summer time');
  // Every kind has a box of its own colour, and draws; brightness dims every colour.
  const boxes = new Set();
  for (const [kind] of london.options.find((o) => o.key === 'kind').choices) {
    const made = london.create({ kind, fixed: '02:48' });
    boxes.add(made.housing.front.color);
    made.frame(fb, at('2026-12-03T19:11:42Z'));
    assert.ok(fb.data.some(Boolean) && fb.data.every((v) => v < made.palette.length), kind);
    assert.ok(made.badge.cells.length === 13 && made.badge.cells.every((row) => row.length === 13) && made.badge.cells.flat().includes(2));
  }
  assert.equal(boxes.size, 3);
  assert.deepEqual(london.create({ brightness: '50' }).palette, [null, '#80540f', '#80350e', '#46781e']);
  assert.equal(london.create({ kind: 'nonsense' }).values.kind, 'three');
});

test('the direction setting is worded for the line: one more thing a sign may provide', () => {
  const plain = london.options.find((o) => o.key === 'direction');
  assert.deepEqual(plain.choices.map(([value]) => value), ['outbound', 'inbound']);
  const forCentral = london.optionsFor('central').find((o) => o.key === 'direction');
  assert.deepEqual(forCentral.choices.map(([value]) => value), ['outbound', 'inbound'], 'the same values');
  assert.match(forCentral.choices[0][1], /^Eastbound, towards .*Epping/);
  assert.match(forCentral.choices[1][1], /^Westbound, towards /);
  assert.match(london.optionsFor('northern').find((o) => o.key === 'direction').choices[0][1], /^Northbound, towards /);
  assert.deepEqual(london.optionsFor('central').map((o) => o.key), london.options.map((o) => o.key));
  assert.deepEqual(london.optionsFor('nowhere').map((o) => o.key), london.options.map((o) => o.key));
  // The chooser lists a line by its colour and name, with nothing written on the colour.
  assert.ok(london.places().every((group) => group.badge === ''));
});

// ----- Live arrivals -----

const prediction = (more) => ({ lineId: 'central', platformName: 'Eastbound - Platform 2', direction: 'outbound', towards: 'Epping', vehicleId: '101', expectedArrival: '2026-12-09T12:03:00Z', timeToStation: 180, destinationName: 'Epping Underground Station', ...more });

test("TfL's arrivals are read: one line, one direction, soonest first", () => {
  assert.equal(feedFor('central', 'MED'), 'https://api.tfl.gov.uk/Line/central/Arrivals/940GZZLUMED');
  const line = LINES.find((l) => l.id === 'central');
  const now = at('2026-12-09T12:00:00Z') / 1000;
  const answer = [
    prediction({ vehicleId: '103', towards: 'Hainault via Newbury Park', expectedArrival: '2026-12-09T12:07:30Z' }),
    prediction(),
    prediction({ vehicleId: '201', direction: 'inbound', platformName: 'Westbound - Platform 1', towards: 'West Ruislip' }),
    prediction({ vehicleId: '300', lineId: 'district', towards: 'Upminster' }),
    // The same train listed again, later: its soonest time counts.
    prediction({ expectedArrival: '2026-12-09T12:04:00Z' }),
    // No direction given: told by its platform's name, whatever its capitals.
    prediction({ vehicleId: '104', direction: undefined, platformName: 'EastBound - Platform 2', towards: 'Loughton', expectedArrival: '2026-12-09T12:10:00Z' }),
    prediction({ vehicleId: '202', direction: undefined, platformName: 'Westbound - Platform 1', towards: 'Ealing Broadway' }),
    // No words for where it is going: the destination station's name; no time: what is left of the countdown.
    prediction({ vehicleId: '105', towards: '', expectedArrival: undefined, timeToStation: 900 }),
    prediction({ vehicleId: '106', towards: 'Check Front of Train', expectedArrival: '2026-12-09T12:20:00Z' }),
    null,
  ];
  // Trains that end their journey at the station itself are not trains to anywhere.
  answer.push(prediction({ vehicleId: '107', towards: 'Mile End', destinationNaptanId: '940GZZLUMED', expectedArrival: '2026-12-09T12:01:00Z' }));
  assert.equal(arrivalsFrom(answer, line, 'outbound', now).length, 6);
  assert.deepEqual(arrivalsFrom(answer, line, 'outbound', now, 'MED'), [
    { destination: 'Epping', due: now + 180 },
    { destination: 'Hainault via Newbury Park', due: now + 450 },
    { destination: 'Loughton', due: now + 600 },
    { destination: 'Epping', due: now + 900 },
    { destination: 'Check Front of Train', due: now + 1200 },
  ]);
  assert.deepEqual(arrivalsFrom(answer, line, 'inbound', now).map((t) => t.destination), ['West Ruislip', 'Ealing Broadway']);
  assert.deepEqual(arrivalsFrom([], line, 'outbound', now), []);
  assert.throws(() => arrivalsFrom({ message: 'no' }, line, 'outbound', now), /not a list/);
  assert.equal(textFromBytes(new TextEncoder().encode('King’s Cross — £5 ☺ 𝄞')), 'King’s Cross — £5 ☺ 𝄞');
});

test("the sign shows TfL's arrivals for two minutes after they were fetched, then goes back to simulated ones", () => {
  const sign = london.create();
  const fb = new Framebuffer(256, 40);
  const t0 = at('2026-12-09T12:00:00Z');
  const now = t0 / 1000;
  assert.equal(sign.isLive(t0), false);
  sign.setTrains([{ destination: 'Epping', due: now + 200 }, { destination: 'Check Front of Train', due: now + 400 }], now);
  assert.ok(sign.isLive(t0));
  assert.equal(sign.frame(fb, t0).text, '1 Epping, 3 mins. 2 Check Front Of Train, 7 mins. 12:00:00');
  assert.equal(sign.frame(fb, t0 + 100_000).text, '1 Epping, 2 mins. 2 Check Front Of Train, 5 mins. 12:01:40', 'counted down between answers');
  assert.equal(sign.isLive(t0 + 121_000), false);
  assert.doesNotMatch(sign.frame(fb, t0 + 121_000).text, /Check Front/);
  // A train stays for a moment after its time, then goes.
  sign.setTrains([{ destination: 'Epping', due: now + 5 }], now);
  assert.equal(sign.frame(fb, t0 + 20_000).text, '1 Epping. 12:00:20');
  assert.equal(sign.frame(fb, t0 + 26_000).text, '12:00:26');
  // TfL lists nothing for some platforms (what leaves a terminus, for one): the sign then simulates.
  sign.setTrains([], now);
  assert.equal(sign.isLive(t0), false);
  assert.match(sign.frame(fb, t0).text, /^1 [^.]+\. 2 [^.]+\. /, 'simulated trains again');
  // Another platform forgets them; a frozen sign never shows them.
  sign.apply({ direction: 'inbound' });
  assert.equal(sign.isLive(t0), false);
  const frozen = london.create({ fixed: '02:00' });
  frozen.setTrains([{ destination: 'Epping', due: now + 200 }], now);
  assert.equal(frozen.isLive(t0), false);
});

test("the page asks TfL itself and hands the sign its platform's trains", async () => {
  const sign = london.create();
  const asked = [];
  let answer = () => new Response(JSON.stringify([prediction({ expectedArrival: new Date(Date.now() + 240_000).toISOString() })]));
  let changed = 0;
  const live = startLive(sign, () => changed++, async (url) => (asked.push(url), answer()));
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(asked, ['https://api.tfl.gov.uk/Line/central/Arrivals/940GZZLUMED']);
  assert.equal(changed, 1);
  assert.equal(live.status, 'live');
  assert.match(live.text(), /Powered by TfL Open Data/);
  assert.match(live.text(), /Central line, Mile End, eastbound/);
  const fb = new Framebuffer(256, 40);
  assert.match(sign.frame(fb, Date.now()).text, /^1 Epping, 4 mins\./);
  live.stop();
  assert.equal(sign.isLive(Date.now()), false);
  // Nothing listed for the platform: simulated, and the status line says so.
  answer = () => new Response(JSON.stringify([prediction({ destinationNaptanId: '940GZZLUMED' })]));
  const empty = startLive(sign, () => {}, async () => answer());
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(empty.status, 'offline');
  assert.match(empty.text(), /No TfL data, simulating .*TfL lists no trains for this platform/);
  empty.stop();
  // An answer that cannot be used leaves the sign simulating, and says why.
  answer = () => new Response('{"message":"limit"}', { status: 429 });
  const failing = startLive(sign, () => {}, async () => answer());
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(failing.status, 'offline');
  assert.match(failing.text(), /No TfL data, simulating .*TfL answered 429/);
  failing.stop();
});

// ----- In the screen savers -----

test('the savers show the London sign from their stored settings, and can fetch its live arrivals', () => {
  assert.ok(['london.line', 'london.station', 'london.direction', 'london.kind', 'london.brightness', 'london.live', 'london.line.2'].every((name) => saver.storedNames().includes(name)));
  const stored = { sign: 'london', 'london.line': 'northern', 'london.station': 'Camden Town', 'london.direction': 'inbound', 'london.kind': 'two' };
  const chosen = saver.configure(stored, 1, '02:48');
  assert.deepEqual([chosen.sign, chosen.line, chosen.station, chosen.width, chosen.height, chosen.live], ['london', 'northern', 'Camden Town', 256, 40, null]);
  assert.deepEqual(chosen.housing.windows, WINDOWS);
  assert.equal(chosen.palette.length, 4);
  const { data } = saver.frame(at('2026-12-03T19:11:42Z'));
  assert.equal(data.length, 256 * 40);
  assert.ok(data.some(Boolean));
  // The dialog: lines by name, the direction worded for the stored line, and told that it is.
  const shown = saver.dialog(stored, 1);
  assert.equal(shown.sign, 'london');
  assert.equal(shown.worded, true);
  assert.match(shown.credit, /^Powered by TfL Open Data\. Contains OS data © Crown copyright and database rights 2016/);
  assert.equal(saver.dialog({}, 1).credit, '');
  assert.equal(saver.dialog({}, 1).worded, false, 'the Moscow sign reads the same on every line');
  assert.equal(shown.groups.find((g) => g.id === 'northern').title, 'Northern');
  assert.deepEqual(shown.options.map((o) => o.key), ['live', 'direction', 'kind', 'brightness']);
  assert.match(shown.options[1].choices[0].label, /^Northbound, towards /);
  assert.equal(shown.options[1].value, 'inbound');
  assert.match(shown.options[0].choices[1].label, /Powered by TfL Open Data/);
  // Another line chosen in the dialog: the same choices in that line's words.
  const words = saver.wording('london', 'central', 'Mile End');
  assert.match(words.direction[0].label, /^Eastbound, towards /);
  assert.deepEqual(words.direction.map((choice) => choice.value), ['outbound', 'inbound']);
  assert.deepEqual(Object.keys(saver.wording('moscow', '1')).sort(), saver.dialog({}, 1).options.filter((o) => o.kind === 'choice').map((o) => o.key).sort());
  const kept = saver.storing('london', [{ group: 'central', station: 'Mile End' }, null], { direction: 'outbound', kind: 'small', brightness: '75', live: '1' });
  assert.deepEqual(kept.set, { sign: 'london', 'london.line': 'central', 'london.station': 'Mile End', 'london.direction': 'outbound', 'london.kind': 'small', 'london.brightness': '75', 'london.live': '1' });
  // Live arrivals: one address to fetch every half minute, and its answer handed back as it came.
  const live = saver.configure(kept.set, 1);
  assert.deepEqual(live.live, { urls: ['https://api.tfl.gov.uk/Line/central/Arrivals/940GZZLUMED'], interval: 30 });
  const nowMs = at('2026-12-09T12:00:00Z');
  const body = Buffer.from(JSON.stringify([prediction()])).toString('base64');
  assert.equal(saver.feed([body], nowMs), '');
  const fb = new Framebuffer(256, 40);
  fb.data.set(saver.frame(nowMs).data);
  const expected = new Framebuffer(256, 40);
  drawScreen(expected, { kind: 'small', trains: [{ destination: 'Epping', seconds: 180 }], clock: { hour: 12, minute: 0, second: 0 }, line: 'Central' });
  assert.deepEqual(fb.data, expected.data);
  assert.match(saver.feed([Buffer.from('<html>busy</html>').toString('base64')], nowMs), /.+/, 'an answer that is not JSON is refused, with a reason');
  assert.match(saver.feed([Buffer.from('{}').toString('base64')], nowMs), /not a list/);
  saver.configure();
});
