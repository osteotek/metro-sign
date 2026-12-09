// Tests for the Berlin U-Bahn display. Run with `node --test tests/`.

import test from 'node:test';
import assert from 'node:assert/strict';

import { clockHands, clockMarks } from '../src/core/analog-clock.js';
import { localParts, zoneOffset } from '../src/core/clock.js';
import { Framebuffer } from '../src/core/framebuffer.js';
import { optionValue } from '../src/core/options.js';
import { pictureBits } from '../src/core/picture.js';
import { departuresFrom, feedFor } from '../src/signs/berlin-ubahn/feed.js';
import { bold, lineLarge, lineSmall, running, thin } from '../src/signs/berlin-ubahn/fonts/text.js';
import { berlin } from '../src/signs/berlin-ubahn/index.js';
import { LABELS, LABEL_SCALE } from '../src/signs/berlin-ubahn/labels.js';
import { startLive } from '../src/signs/berlin-ubahn/live.js';
import { plainName } from '../src/signs/berlin-ubahn/names.js';
import { BAND_HOURS, DESTINATIONS, HEADWAYS, SCHEDULE } from '../src/signs/berlin-ubahn/schedule.js';
import { LARGE, PAUSE, SCROLL, SMALL, describe, drawScreen, minutesOf, runSeconds } from '../src/signs/berlin-ubahn/screens.js';
import { servicesFor, simFor } from '../src/signs/berlin-ubahn/sim.js';
import { LINES } from '../src/signs/berlin-ubahn/stations.js';
import * as saver from '../saver/entry.js';

const at = (iso) => Date.parse(iso);
const train = (destination, seconds, line = 'U5') => ({ line, destination, seconds });
const draw = (view, size = SMALL) => {
  const fb = new Framebuffer(size.width, size.height);
  drawScreen(fb, { size: size === LARGE ? 'large' : 'small', trains: [], blink: true, text: '', run: null, ...view });
  return fb;
};
const part = (fb, x0, y0, x1, y1) => fb.toText().split('\n').slice(y0, y1).map((row) => row.slice(x0, x1));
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
const random = (seed = 7) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// The display at Friedrichsfelde showing "U5 Alexanderplatz in 1 min", sampled from its photo
// on its own LED grid (tools/sample-lattice.py): rows 1 to 11 of the matrix, the columns
// before a lamp's reflection spoils the middle, and the columns of the time.
const SAMPLED_LEFT = [
  '##....##..########..................................................',
  '##....##..########..............##...##.............................',
  '##....##..##...................####..##.............................',
  '##....##..##..................##..##.##.............................',
  '##....##..#######.............##..##.##...####..##..##...###..#####.',
  '##....##..########............##..##.##..######.##..##..#####.######',
  '##....##........##............######.##..##..##..####......##.##..##',
  '##....##........##............######.##..######...##....#####.##..##',
  '##....##..##....##............##..##.##..##......####..##..##.##..##',
  '########..########............##..##.###.######.##..##.######.##..##',
  '.######....######.............##..##..##..####..##..##..#####.##..##',
];
const SAMPLED_RIGHT = [
  '..............................................',
  '..##...................##............##.......',
  '..##..................###............##.......',
  '.....................####.....................',
  '..##.#####.............##....###.##..##.#####.',
  '..##.######............##....#######.##.######',
  '..##.##..##............##....##.#.##.##.##..##',
  '..##.##..##............##....##.#.##.##.##..##',
  '..##.##..##............##....##.#.##.##.##..##',
  '..##.##..##............##....##...##.##.##..##',
  '..##.##..##............##....##...##.##.##..##',
];

// ----- Letters and the screen -----

test('the Berlin display draws the photographed screen LED for LED', () => {
  const fb = draw({ trains: [train('Alexanderplatz', 60)] });
  assert.deepEqual(part(fb, 0, 1, 68, 12), SAMPLED_LEFT);
  assert.deepEqual(part(fb, 146, 1, 192, 12), SAMPLED_RIGHT);
  assert.equal(extent(fb).bottom, 13, 'only the p of Alexanderplatz reaches below the row');
  assert.deepEqual([SMALL.width, SMALL.height, LARGE.width, LARGE.height], [192, 28, 192, 56]);
});

test('the Berlin fonts cover every name, at the sampled sizes', () => {
  const names = [...DESTINATIONS, ...LINES.flatMap((l) => l.stations.map(([, name]) => name)), 'Bitte nicht einsteigen', 'in 12 min', 'Kurzzug hält mittig'];
  for (const [face, font, rows] of [['bold', bold, 12], ['thin', thin, 9], ['running', running, 9]]) {
    for (const name of names) for (const ch of name) assert.ok(font.has(ch), `${face} cannot write "${ch}" of ${name}`);
    for (const [ch, glyph] of font.glyphs) assert.ok(glyph.rows.length === rows && glyph.rows.every((row) => row.length === glyph.width), `${face} ${ch}`);
  }
  for (const ch of 'U123456789') {
    assert.deepEqual([lineSmall.glyph(ch).width, lineSmall.glyph(ch).rows.length], [8, 11], ch);
    assert.deepEqual([lineLarge.glyph(ch).width, lineLarge.glyph(ch).rows.length], [8, 16], ch);
  }
  // Sampled several times over, always the same.
  assert.deepEqual(bold.glyph('a').rows, ['......', '......', '......', '..###.', '.#####', '....##', '.#####', '##..##', '######', '.#####', '......', '......']);
  assert.deepEqual(bold.glyph('g').rows.slice(3), ['.#####', '######', '##..##', '##..##', '######', '.#####', '....##', '######', '.####.']);
  assert.deepEqual(lineLarge.glyph('U').rows.slice(12), ['###..###', '########', '.######.', '..####..']);
  assert.equal(bold.glyph(' ').width, 2);
});

test('a train coming in has no time, and its destination blinks', () => {
  assert.deepEqual([240, 90, 31, 29, 0].map(minutesOf), [4, 2, 1, 0, 0]);
  const lit = draw({ trains: [train('Hönow', 10)], blink: true });
  const dark = draw({ trains: [train('Hönow', 10)], blink: false });
  assert.equal(extent(lit, 146, 0, 192, 14), null, 'no time');
  assert.ok(extent(lit, 30, 0, 146, 14), 'its destination, lit');
  assert.equal(extent(dark, 30, 0, 192, 14), null, 'and dark');
  assert.deepEqual(part(dark, 0, 1, 18, 12), part(lit, 0, 1, 18, 12), 'the line number stays');
  // The sign blinks a second on, a second off.
  const sign = berlin.create({ fixed: 'none' });
  const fb = new Framebuffer(192, 28);
  const litAt = (ms) => (sign.frame(fb, ms), extent(fb, 30, 0, 146, 14) !== null);
  assert.deepEqual([0, 500, 1000, 1999, 2000, 3000].map((ms) => litAt(at('2026-12-10T12:00:00Z') + ms)), [true, true, false, false, true, false]);
});

test('two trains stand 14 rows apart; a running text takes the second one\'s place', () => {
  const two = draw({ trains: [train('Hönow', 120), train('Kaulsdorf-Nord', 420)] });
  assert.deepEqual([extent(two, 0, 0, 18, 14).top, extent(two, 0, 14, 18, 28).top], [1, 15]);
  assert.equal(extent(two, 30, 14, 146, 28).top, 16);
  // Two figures of minutes still end in column 170.
  const late = draw({ trains: [train('Hönow', 720)] });
  assert.deepEqual([extent(late, 157, 0, 172, 14).left, extent(late, 157, 0, 172, 14).right], [160, 170]);
  // A long destination stops short of "in".
  assert.ok(extent(draw({ trains: [train('Rathaus Spandau über Jungfernheide und Zoo', 120)] }), 30, 0, 147, 14).right < 146);
  // The text comes in from the right, 55 columns a second, in rows 19 to 25 with tails below.
  const text = 'Guten Tag';
  const start = draw({ trains: [train('Hönow', 120), train('Hönow', 420)], text, run: 0.5 });
  assert.equal(extent(start, 0, 14, 192, 28).left, 192 - Math.floor(0.5 * SCROLL));
  assert.deepEqual([extent(start, 0, 14, 192, 28).top, extent(draw({ trains: [], text: 'gjpqy', run: 2 }), 0, 14, 192, 28).bottom], [19, 27]);
  assert.equal(extent(start, 0, 14, 18, 28), null, 'the second train gives way');
  const later = draw({ trains: [], text, run: 1.5 });
  assert.equal(extent(later).left, 192 - Math.floor(1.5 * SCROLL));
  assert.equal(extent(draw({ trains: [], text, run: runSeconds('small', text) })), null, 'run through');
  assert.equal(describe({ trains: [train('Hönow', 120), train('Hönow', 20)], text: '' }), 'U5 Hönow, in 2 min. U5 Hönow');
});

test('the large display has tall line numbers, and three lines with a running text', () => {
  const two = draw({ trains: [train('Hauptbahnhof', 240), train('Hauptbahnhof', 540)] }, LARGE);
  // Each train's place is 28 rows: a line number 16 tall from two rows down, its destination four rows lower.
  assert.deepEqual([extent(two, 0, 0, 18, 28), extent(two, 0, 28, 18, 56)].map((b) => [b.top, b.bottom]), [[2, 17], [30, 45]]);
  assert.deepEqual([extent(two, 30, 0, 146, 20).top, extent(two, 30, 28, 146, 48).top], [6, 34]);
  assert.deepEqual(part(two, 30, 6, 100, 16), part(draw({ trains: [train('Hauptbahnhof', 240)] }), 30, 2, 100, 12), 'the same letters as the small display');
  // With a text: the second train in the smaller face from row 25, the text from row 39 in the text face.
  const three = draw({ trains: [train('Hauptbahnhof', 120), train('Hauptbahnhof', 300)], text: 'other safe', run: 3 }, LARGE);
  assert.deepEqual([extent(three, 0, 20, 18, 37).top, extent(three, 0, 20, 18, 37).bottom, extent(three, 0, 20, 18, 37).right], [25, 34, 12]);
  assert.equal(extent(three, 0, 37, 192, 56).top, 39);
});

// ----- Stations and timetable figures -----

test('the station list is the nine lines, each station with its platforms, and figures to match', () => {
  assert.deepEqual(LINES.map((l) => l.id), ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8', 'U9']);
  const all = LINES.flatMap((l) => l.stations.map((s) => [l, s]));
  assert.ok(all.length > 180 && all.length < 220, `${all.length} stations on the lines`);
  for (const [line, [code, name, platforms]] of all) {
    assert.match(code, /^\d{6}$/);
    assert.ok(name && !/\(Berlin\)|^U |^S\+U /.test(name), name);
    assert.ok(platforms.length >= 1 && platforms.length <= 3, `${line.id} ${name}`);
    for (const [track, towards] of platforms) {
      assert.match(track, /^[1-6]$/);
      assert.ok(DESTINATIONS.includes(towards) && servicesFor(line.id, code, track).length > 0, `${line.id} ${name} Gleis ${track}`);
    }
  }
  const u5 = LINES.find((l) => l.id === 'U5');
  assert.match(u5.color, /^#[0-9A-F]{6}$/);
  assert.ok(u5.stations.some(([, name]) => name === 'Friedrichsfelde') && u5.stations.some(([, name]) => name === 'Alexanderplatz'));
  assert.equal(BAND_HOURS, 3);
  for (const [key, [hours, ...services]] of Object.entries(SCHEDULE)) {
    assert.match(key, /^U\d\/\d{6}\/\d$/);
    assert.match(hours, /^(\d+-\d+|-)( (\d+-\d+|-)){3}$/, key);
    for (const [destination, weekday, friday, saturday, sunday] of services) {
      assert.ok(DESTINATIONS[destination], key);
      for (const figures of [weekday, friday || weekday, saturday, sunday]) assert.ok(figures.length === 10 && [...figures].every((ch) => HEADWAYS[parseInt(ch, 36)] !== undefined), key);
    }
  }
  assert.deepEqual(['S+U Hermannstr. (Berlin)', 'S+U Berlin Hauptbahnhof', 'U Hönow (Berlin)', 'S+U Alexanderplatz Bhf (Berlin)', 'U Osloer Str. (Berlin)', 'Hauptbahnhof'].map(plainName), ['Hermannstraße', 'Hauptbahnhof', 'Hönow', 'Alexanderplatz', 'Osloer Straße', 'Hauptbahnhof']);
});

test('Berlin time is worked out without time zone data', () => {
  const sec = (iso) => Date.parse(iso) / 1000;
  assert.equal(zoneOffset('Europe/Berlin', sec('2026-03-29T00:59:59Z')), 3600);
  assert.equal(zoneOffset('Europe/Berlin', sec('2026-03-29T01:00:00Z')), 7200);
  assert.equal(zoneOffset('Europe/Berlin', sec('2026-10-25T01:00:00Z')), 3600);
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  for (let day = 0; day < 366 * 2; day += 2) {
    const moment = sec('2026-01-01T00:30:00Z') + day * 86400 + day * 997;
    const p = Object.fromEntries(format.formatToParts(new Date(moment * 1000)).map((each) => [each.type, each.value]));
    const t = localParts(moment, 'Europe/Berlin');
    assert.deepEqual([t.year, t.month, t.day, t.hour, t.minute, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.weekday]], [Number(p.year), Number(p.month), Number(p.day), Number(p.hour), Number(p.minute), p.weekday], new Date(moment * 1000).toISOString());
  }
});

test('simulated trains follow the timetable: by day, not on weeknights, and through weekend nights', () => {
  const morning = simFor('U5', '161512', '1', random()).trains(at('2026-12-16T08:30:00Z'));
  assert.ok(morning.length >= 5 && morning.every((t, i) => typeof t.destination === 'string' && (i === 0 || t.seconds >= morning[i - 1].seconds)), `${morning.length} trains`);
  assert.ok(morning[0].seconds < 600);
  assert.deepEqual(simFor('U5', '161512', '1', random()).trains(at('2026-12-16T02:30:00Z')), [], 'shut at 3:30 on a Wednesday');
  assert.ok(simFor('U5', '161512', '1', random()).trains(at('2026-12-19T02:30:00Z')).length > 0, 'running at 3:30 on a Saturday');
  assert.deepEqual(servicesFor('U5', '161512', '9'), []);
});

// ----- The clock and the labels -----

test('the analogue clock: sixty marks, and two hands that step on the minute', () => {
  const marks = clockMarks(50, 40, 20);
  assert.equal(marks.length, 60);
  const reach = (polygon) => Math.max(...polygon.map(([x, y]) => Math.hypot(x - 50, y - 40)));
  const near = (polygon) => Math.min(...polygon.map(([x, y]) => Math.hypot(x - 50, y - 40)));
  assert.ok(marks.every((m) => m.length === 4 && reach(m) < 20), 'inside the dial');
  assert.ok(near(marks[0]) < near(marks[1]) - 3, 'an hour mark is longer than a minute mark');
  assert.ok(marks[0].every(([x, y]) => Math.abs(x - 50) < 1 && y < 40), 'twelve is at the top');
  assert.ok(marks[15].every(([x, y]) => x > 50 && Math.abs(y - 40) < 1), 'three on the right');
  // 9:00, as photographed at Museumsinsel: the hour hand to the left, the minute hand up.
  const tip = (hand) => hand.reduce((far, p) => (Math.hypot(p[0] - 50, p[1] - 40) > Math.hypot(far[0] - 50, far[1] - 40) ? p : far));
  const [hour, minute] = clockHands(50, 40, 20, 9, 0);
  assert.ok(tip(hour)[0] < 40 && Math.abs(tip(hour)[1] - 40) < 2 && tip(minute)[1] < 23 && Math.abs(tip(minute)[0] - 50) < 2);
  assert.ok(reach(minute) > reach(hour) + 4 && reach(minute) < 20);
  // The hour hand moves with the minutes; 21:00 is 9:00.
  assert.notDeepEqual(clockHands(50, 40, 20, 9, 30)[0], hour);
  assert.deepEqual(clockHands(50, 40, 20, 21, 0), [hour, minute]);
});

test('the words printed on the housing are pictures, and sit where the photo has them', () => {
  for (const [key, label] of Object.entries(LABELS)) {
    const rows = label.runs.split(',');
    assert.equal(rows.length, label.height, key);
    assert.ok(rows.every((row) => row.split(' ').reduce((sum, run) => sum + Number(run), 0) === label.width), `${key}: every row is as wide as the picture`);
    const bits = pictureBits(label);
    assert.ok(bits.length === label.width * label.height && bits.some(Boolean) && bits.some((bit) => !bit), key);
  }
  assert.equal(LABEL_SCALE, 8);
  assert.deepEqual(Object.keys(LABELS), ['linie', 'ziel', 'abfahrt', 'gleis1', 'gleis2', 'gleis3', 'gleis4', 'gleis5', 'gleis6']);
  for (const [display, clock] of [['small', 'left'], ['large', 'right'], ['small', 'none']]) {
    const sign = berlin.create({ display, clock });
    const h = sign.housing;
    assert.equal(h.labels.length, 4);
    for (const l of h.labels) assert.ok(l.x >= h.front.x && l.x + l.width <= h.front.x + h.front.width + 2 && l.y >= h.front.y && l.y + l.height <= h.front.y + h.front.height, `${display} ${clock}: a label lies on the box`);
    const [linie, ziel, abfahrt, gleis] = h.labels;
    assert.ok(linie.y + linie.height <= h.panel.y + 1 && ziel.x > linie.x + linie.width && Math.abs(ziel.x - (h.panel.x + 30.5)) < 0.01, 'Linie and Ziel over their columns');
    assert.ok(Math.abs(abfahrt.x + abfahrt.width - (h.panel.x + 191)) < 0.01 && gleis.y > h.panel.y + sign.panel.height);
    // The clock's box is joined to the display's, on the side asked for, and the dial lies inside it.
    assert.equal(h.clock === null, clock === 'none');
    if (h.clock) {
      const c = h.clock;
      assert.equal(clock === 'left' ? c.box.x + c.box.width : c.box.x, clock === 'left' ? h.front.x : h.front.x + h.front.width);
      assert.deepEqual([c.box.y, c.box.height], [h.front.y, h.front.height]);
      assert.ok(c.cx - c.radius > c.box.x && c.cx + c.radius < c.box.x + c.box.width && c.cy - c.radius > c.box.y && c.cy + c.radius < c.box.y + c.box.height);
      assert.equal(c.marks.length, 60);
    }
    assert.equal(h.width, h.front.width + (h.clock?.box.width ?? 0));
  }
  assert.notEqual(berlin.create({ track: '1' }).housing.labels[3].picture.runs, berlin.create({ track: '2' }).housing.labels[3].picture.runs, 'the platform\'s own number');
});

// ----- The sign module -----

test('the Berlin sign module: station, platform, display, clock, text, and a frozen sign', () => {
  const sign = berlin.create();
  assert.deepEqual(sign.place, { group: 'U5', station: 'Friedrichsfelde' });
  assert.deepEqual(sign.values, { track: '1', display: 'small', clock: 'left', text: '', brightness: '100' });
  assert.deepEqual([sign.panel.width, sign.panel.height, sign.title, sign.line, sign.track], [192, 28, 'Friedrichsfelde', 'U5', '1']);
  assert.match(sign.platforms[0], /^U5\/\d{6}\/1$/);
  assert.equal(berlin.create({ display: 'large' }).panel.height, 56);
  // A station by name alone, or by its code; a platform it does not have is its first.
  assert.deepEqual(berlin.create({ station: 'Rathaus Spandau' }).place, { group: 'U7', station: 'Rathaus Spandau' });
  assert.equal(berlin.create({ line: 'u8', station: 'Hermannstraße', track: '1' }).track, '2', 'a terminus has one platform for this line');
  assert.deepEqual(berlin.create({ line: 'U5', station: 'Nowhere' }).place, berlin.defaultPlace);
  // The platform setting lists the station's own platforms, each with where its trains go.
  const forStation = berlin.optionsFor('U5', 'Friedrichsfelde').find((o) => o.key === 'track');
  assert.deepEqual(forStation.choices.map(([value]) => value), ['1', '2']);
  assert.match(forStation.choices[0][1], /^Gleis 1, towards Hauptbahnhof$/);
  assert.deepEqual(berlin.optionsFor('U8', 'Hermannstraße').find((o) => o.key === 'track').choices.map(([value]) => value), ['2']);
  assert.deepEqual(berlin.optionsFor('U5', 'Friedrichsfelde').map((o) => o.key), berlin.options.map((o) => o.key));
  // Frozen for testing.
  const fb = new Framebuffer(192, 28);
  const frozen = berlin.create({ fixed: '02:48' });
  const shown = frozen.frame(fb, at('2026-12-03T19:11:42Z'));
  assert.equal(shown.text, 'U5 Hauptbahnhof, in 3 min. U5 Hauptbahnhof, in 8 min');
  assert.equal(shown.lang, 'de');
  assert.equal(berlin.create({ fixed: 'closed' }).frame(fb, at('2026-12-03T19:11:42Z')).text, 'Kein Zug');
  assert.equal(extent(fb), null, 'an empty matrix with no trains');
  // The clock's hands come with every frame, for Berlin's time, and change only with the minute.
  assert.equal(shown.clock.key, '20:11');
  assert.equal(shown.clock.hands.length, 2);
  assert.equal(frozen.frame(fb, at('2026-12-03T19:11:59Z')).clock.key, '20:11');
  assert.equal(frozen.frame(fb, at('2026-07-03T19:12:00Z')).clock.key, '21:12', 'summer time');
  assert.equal(berlin.create({ clock: 'none' }).frame(fb, at('2026-12-03T19:11:42Z')).clock, null);
  // A running text: typed in, tidied, cut to length; it moves, then makes way, then runs again.
  assert.equal(optionValue(berlin.options.find((o) => o.key === 'text'), { text: '  Guten   Tag  ' }), 'Guten Tag');
  assert.equal(berlin.create({ text: 'x'.repeat(400) }).values.text.length, 160);
  const texted = berlin.create({ text: 'Guten Tag', fixed: '05:00' });
  const length = runSeconds('small', 'Guten Tag');
  const cycle = (length + PAUSE) * 1000;
  const t0 = Math.ceil(at('2026-12-10T12:00:00Z') / cycle) * cycle;
  assert.deepEqual([texted.frame(fb, t0 + 1000).sliding, texted.frame(fb, t0 + (length + 1) * 1000).sliding, texted.frame(fb, t0 + cycle + 1000).sliding], [true, false, true]);
  assert.equal(texted.frame(fb, t0 + 1000, true).sliding, false, 'nothing moves when motion is not wanted');
  assert.deepEqual(berlin.create({ brightness: '50' }).palette, [null, '#80500e']);
});

// ----- Live departures -----

const departure = (more) => ({ when: '2026-12-10T12:03:00+01:00', plannedWhen: '2026-12-10T12:02:00+01:00', line: { name: 'U5' }, direction: 'Hönow', platform: '2', ...more });

test('departures are read from the unofficial service: one line, one platform, soonest first', () => {
  assert.equal(feedFor('100003'), 'https://v6.bvg.transport.rest/stops/900100003/departures?duration=30&subway=true&suburban=false&tram=false&bus=false&ferry=false&express=false&regional=false&remarks=false&pretty=false');
  const answer = { departures: [
    departure({ when: '2026-12-10T12:09:00+01:00', direction: 'Kaulsdorf-Nord', platform: '2 (U5)' }),
    departure(),
    departure({ platform: '1 (U5)', direction: 'Hauptbahnhof' }),
    departure({ line: { name: 'U8' }, direction: 'Wittenau' }),
    departure({ when: null, cancelled: true }),
    departure({ when: '2026-12-10T12:20:00+01:00', direction: 'S+U Berlin Hauptbahnhof' }),
    null,
  ], realtimeDataUpdatedAt: 1 };
  const base = Date.parse('2026-12-10T11:00:00Z') / 1000;
  assert.deepEqual(departuresFrom(answer, 'U5', '2'), [
    { line: 'U5', destination: 'Hönow', due: base + 180 },
    { line: 'U5', destination: 'Kaulsdorf-Nord', due: base + 540 },
    { line: 'U5', destination: 'Hauptbahnhof', due: base + 1200 },
  ]);
  assert.deepEqual(departuresFrom(answer, 'U5', '1').map((t) => t.destination), ['Hauptbahnhof']);
  assert.deepEqual(departuresFrom(answer.departures, 'U8', '2').length, 1, 'a bare list is read too');
  assert.throws(() => departuresFrom({ message: 'busy' }, 'U5', '2'), /no list of departures/);
});

test('the sign shows fetched departures for two minutes, and simulates when there are none', async () => {
  const sign = berlin.create({ line: 'U5', station: 'Alexanderplatz', track: '2' });
  const fb = new Framebuffer(192, 28);
  const t0 = at('2026-12-10T11:00:00Z');
  const now = t0 / 1000;
  sign.setTrains([{ line: 'U5', destination: 'Hönow', due: now + 200 }, { line: 'U5', destination: 'Kaulsdorf-Nord', due: now + 500 }], now);
  assert.ok(sign.isLive(t0));
  assert.equal(sign.frame(fb, t0).text, 'U5 Hönow, in 3 min. U5 Kaulsdorf-Nord, in 8 min');
  assert.equal(sign.isLive(t0 + 121_000), false);
  sign.setTrains([], now);
  assert.equal(sign.isLive(t0), false, 'nothing listed: simulated');
  // The page asks the service itself.
  const asked = [];
  let answer = () => new Response(JSON.stringify({ departures: [departure({ when: new Date(Date.now() + 240_000).toISOString() })] }));
  const live = startLive(sign, () => {}, async (url) => (asked.push(url), answer()));
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(asked, [feedFor('100003')]);
  assert.equal(live.status, 'live');
  assert.match(live.text(), /transport\.rest, an unofficial service \(U5, Alexanderplatz, Gleis 2\)/);
  assert.match(sign.frame(fb, Date.now()).text, /^U5 Hönow, in 4 min$/);
  live.stop();
  answer = () => new Response('nope', { status: 503 });
  const failing = startLive(sign, () => {}, async () => answer());
  await new Promise((done) => setTimeout(done, 20));
  assert.match(failing.text(), /No live departures, simulating .*the service answered 503/);
  failing.stop();
});

// ----- In the screen savers -----

test('the savers show the Berlin sign: its housing with labels and clock, its settings, its live departures', () => {
  assert.ok(['berlin.line', 'berlin.station', 'berlin.track', 'berlin.display', 'berlin.clock', 'berlin.text', 'berlin.brightness', 'berlin.live'].every((name) => saver.storedNames().includes(name)));
  const stored = { sign: 'berlin', 'berlin.line': 'U5', 'berlin.station': 'Alexanderplatz', 'berlin.track': '2', 'berlin.display': 'large' };
  const chosen = saver.configure(stored, 1, '02:48');
  assert.deepEqual([chosen.sign, chosen.line, chosen.station, chosen.width, chosen.height, chosen.live], ['berlin', 'U5', 'Alexanderplatz', 192, 56, null]);
  assert.equal(chosen.housing.labels.length, 4);
  assert.ok(chosen.housing.labels.every((l) => typeof l.picture.runs === 'string' && l.color));
  assert.equal(chosen.housing.clock.marks.length, 60);
  const frame = saver.frame(at('2026-12-03T19:11:42Z'));
  assert.equal(frame.data.length, 192 * 56);
  assert.deepEqual([frame.clock.key, frame.clock.hands.length, frame.clock.hands[0].length], ['20:11', 2, 4]);
  saver.configure({}, 1, '02:48');
  assert.equal(saver.frame(at('2026-12-03T19:11:42Z')).clock, null, 'a sign without a clock says so');
  // The dialog: the station's own platforms, a text to type, and told that the lists follow the station.
  const shown = saver.dialog(stored, 1);
  assert.deepEqual(shown.options.map((o) => [o.key, o.kind]), [['live', 'choice'], ['track', 'choice'], ['display', 'choice'], ['clock', 'choice'], ['text', 'text'], ['brightness', 'choice']]);
  assert.equal(shown.worded, true);
  assert.match(shown.credit, /VBB .*CC BY 4\.0/);
  assert.equal(shown.groups[4].title, 'U5 · Hönow – Hauptbahnhof');
  assert.deepEqual(shown.options[1].choices.map((c) => c.value), ['1', '2']);
  assert.match(shown.options[0].choices[1].label, /unofficial/);
  assert.equal(shown.options[4].max, 160);
  assert.deepEqual(saver.wording('berlin', 'U8', 'Hermannstraße').track, [{ value: '2', label: 'Gleis 2, towards Wittenau' }]);
  const kept = saver.storing('berlin', [{ group: 'U5', station: 'Alexanderplatz' }, null], { track: '2', display: 'small', clock: 'right', text: 'Guten Tag', brightness: '100', live: '1' });
  assert.deepEqual(kept.set, { sign: 'berlin', 'berlin.line': 'U5', 'berlin.station': 'Alexanderplatz', 'berlin.track': '2', 'berlin.display': 'small', 'berlin.clock': 'right', 'berlin.text': 'Guten Tag', 'berlin.brightness': '100', 'berlin.live': '1' });
  // Live departures: one address every half minute, its answer handed back as it came.
  const live = saver.configure({ ...kept.set, 'berlin.text': '' }, 1);
  assert.deepEqual(live.live, { urls: [feedFor('100003')], interval: 30 });
  const nowMs = at('2026-12-10T11:00:00Z');
  assert.equal(saver.feed([Buffer.from(JSON.stringify({ departures: [departure()] })).toString('base64')], nowMs), '');
  const fb = new Framebuffer(192, 28);
  fb.data.set(saver.frame(nowMs).data);
  assert.deepEqual(fb.data, draw({ trains: [train('Hönow', 180)], blink: true }).data);
  assert.match(saver.feed([Buffer.from('{}').toString('base64')], nowMs), /no list of departures/);
  saver.configure();
});
