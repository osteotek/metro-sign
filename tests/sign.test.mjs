// Run with: node --test tests/

import test from 'node:test';
import assert from 'node:assert/strict';

import { Framebuffer } from '../src/core/framebuffer.js';
import { small } from '../src/signs/moscow-bkl/fonts/small.js';
import { bold } from '../src/signs/moscow-bkl/fonts/bold.js';
import { name, badge } from '../src/signs/moscow-bkl/fonts/name.js';
import { digits, DIGIT_WIDTH, DIGIT_HEIGHT } from '../src/signs/moscow-bkl/fonts/digits.js';
import { BRIGHTNESS_LEVELS, brightnessFrom } from '../src/core/color.js';
import { BADGE_SIZE, COLOR, describe, drawBadge, drawScreen, fitName, loadColor, palette, PANEL, STRINGS, TRAIN_TRAVEL } from '../src/signs/moscow-bkl/screens.js';
import { HOURS } from '../src/signs/moscow-bkl/hours.js';
import { headwayAt, hoursFor, moscowTime, serviceDay, USUAL_HOURS } from '../src/signs/moscow-bkl/service.js';
import { badgeCells } from '../src/signs/moscow-bkl/badge.js';
const HOUSING = moscowSign.create().housing;
const ledPitch = (width, height, dpr = 1, rotated = false) => pitchFor(width, height, dpr, rotated, HOUSING);
import { TrainSim, languageAt, clockAt } from '../src/signs/moscow-bkl/sim.js';
import { LINES } from '../src/signs/moscow-bkl/stations.js';
import { matches } from '../src/picker.js';
import { ledColor } from '../src/signs/moscow-bkl/line-colors.js';
import { ledPitch as pitchFor } from '../src/core/layout.js';
import { moscow as moscowSign, TEXT_COLOR } from '../src/signs/moscow-bkl/index.js';
import { fixedState, SLIDE_IN_MS, SLIDE_OUT_MS, trainOffset, viewAt } from '../src/signs/moscow-bkl/view.js';
import { readFileSync, readdirSync } from 'node:fs';
import * as saver from '../saver/entry.js';
import { formatChanges, latestVersion, nextVersion, saverInputs } from '../tools/next-release.mjs';

const RU = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя';
const EN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';

const view = (over = {}) => ({
  lang: 'ru', name: 'ЦСКА', line: '11', date: '03.12.2026', time: '22:11', remaining: 9, ...over,
});
const render = (over) => {
  const fb = new Framebuffer(PANEL.width, PANEL.height);
  drawScreen(fb, view(over));
  return fb;
};
const litRows = (fb) => {
  const rows = [];
  for (let y = 0; y < fb.height; y++) if (fb.data.subarray(y * fb.width, (y + 1) * fb.width).some(Boolean)) rows.push(y);
  return rows;
};
const litCols = (fb) => {
  const cols = new Set();
  fb.data.forEach((v, i) => v && cols.add(i % fb.width));
  return [...cols].sort((a, b) => a - b);
};

test('every font covers both alphabets and the digits', () => {
  for (const [label, font] of [['small', small], ['name', name]]) {
    for (const ch of RU + EN + DIGITS + ' .,-') assert.ok(font.has(ch), `${label} font lacks "${ch}"`);
  }
  // The bold font draws its own label letters and borrows the rest from the small font.
  for (const ch of RU + EN + DIGITS) assert.ok(bold.glyph(ch).width > 0, `bold font cannot draw "${ch}"`);
  for (const ch of STRINGS.ru.arrives + STRINGS.en.arrives) assert.ok(bold.has(ch), `bold font lacks its own "${ch}"`);
});

test('glyph bitmaps are rectangular and as tall as their font', () => {
  for (const font of [small, bold, name, digits]) {
    const height = font.ascent + font.capHeight + font.descent;
    for (const [ch, g] of font.glyphs) {
      assert.equal(g.rows.length, height, `"${ch}" has ${g.rows.length} rows`);
      for (const row of g.rows) assert.equal(row.length, g.width, `"${ch}" has a ragged row`);
    }
  }
});

test('big digits are 31 × 42 and each one is distinct', () => {
  const seen = new Set();
  for (const d of DIGITS) {
    const g = digits.glyph(d);
    assert.equal(g.width, DIGIT_WIDTH);
    assert.equal(g.rows.length, DIGIT_HEIGHT);
    assert.ok(g.rows[0].includes('#') && g.rows.at(-1).includes('#'), `${d} does not fill its height`);
    seen.add(g.rows.join('\n'));
  }
  assert.equal(seen.size, 10);
  assert.equal(digits.glyph('9').rows.join(''), [...digits.glyph('6').rows.join('')].reverse().join(''));
});

test('text measuring and right alignment agree', () => {
  const fb = new Framebuffer(120, 12);
  // "07:06" starts and ends on glyphs that fill their full width (the 1 keeps a blank column each side).
  const end = fb.drawText(small, '07:06', 100, 0, 1, 'right');
  assert.equal(end, 100);
  assert.equal(litCols(fb).at(-1), 99);
  assert.equal(litCols(fb)[0], 100 - small.measure('07:06'));
});

test('countdown screen stays inside the panel margins', () => {
  for (const over of [{}, { lang: 'en', name: 'CSKA', remaining: 168 }, { name: 'Проспект Вернадского', remaining: 5999 }]) {
    const fb = render(over);
    const rows = litRows(fb);
    const cols = litCols(fb);
    assert.ok(rows[0] >= 5 && rows.at(-1) <= 89, `rows ${rows[0]}..${rows.at(-1)}`);
    assert.ok(cols[0] >= 7 && cols.at(-1) <= 248, `columns ${cols[0]}..${cols.at(-1)}`);
  }
});

test('with arrival "blank" the digits and units vanish while the train is at the platform', () => {
  const arrived = render({ remaining: null, arrival: 'blank' });
  assert.ok(litRows(arrived).at(-1) < 48, 'something is lit below the "arrives" label');
  const counting = render({ remaining: 1 });
  assert.equal(litRows(counting).at(-1), 89);
  // Rows above the digits are identical in both states.
  assert.deepEqual(arrived.data.subarray(0, 48 * PANEL.width), counting.data.subarray(0, 48 * PANEL.width));
});

test('the arrival screen keeps the header and shows the message and the train', () => {
  const arrived = render({ remaining: null });
  const counting = render({ remaining: 1 });
  // Direction label, clock, badge and station name are untouched.
  assert.deepEqual(arrived.data.subarray(0, 36 * PANEL.width), counting.data.subarray(0, 36 * PANEL.width));
  assert.notDeepEqual(arrived.data, counting.data);
  assert.notEqual(arrived.toText(), render({ remaining: null, lang: 'en', name: 'CSKA' }).toText());
  // The train strip is drawn in the line colour on its seven rows and nowhere else below the header.
  const lineRows = new Set();
  arrived.data.forEach((v, i) => v === 2 && i >= 40 * PANEL.width && lineRows.add(Math.floor(i / PANEL.width)));
  assert.deepEqual([...lineRows], [83, 84, 85, 86, 87, 88, 89]);
  const cols = litCols(arrived);
  assert.ok(cols[0] >= 7 && cols.at(-1) <= 248, `columns ${cols[0]}..${cols.at(-1)}`);
});

test('the train strip slides without leaving the content area and is gone at full travel', () => {
  const stripLeds = (offset) => {
    const fb = render({ remaining: null, trainOffset: offset });
    const xs = [];
    for (let x = 0; x < PANEL.width; x++) if (fb.get(x, 86) === 2) xs.push(x);
    return xs;
  };
  assert.equal(stripLeds(TRAIN_TRAVEL).length, 0);
  assert.equal(stripLeds(-TRAIN_TRAVEL).length, 0);
  const entering = stripLeds(120);
  assert.ok(entering[0] >= 7 + 120 && entering.at(-1) === 248);
  const leaving = stripLeds(-120);
  assert.ok(leaving[0] === 7 && leaving.at(-1) < 248 - 100);
  assert.ok(stripLeds(0).length > entering.length);
});

test('each second and each language draws a different screen', () => {
  const a = render({ remaining: 9 }).toText();
  assert.notEqual(a, render({ remaining: 8 }).toText());
  assert.notEqual(a, render({ lang: 'en', name: 'CSKA' }).toText());
});

test('a name too long for the row is cut at a glyph boundary, not drawn over the edge', () => {
  const fb = render({ name: 'Очень длинное название станции метрополитена' });
  assert.ok(litCols(fb).at(-1) <= 248);
});

test('the line badge shows the line colour with the number cut out', () => {
  const fb = render();
  let colour = 0;
  let holes = 0;
  for (let y = 14; y < 35; y++) for (let x = 7; x < 28; x++) fb.get(x, y) === 2 ? colour++ : holes++;
  assert.ok(colour > 200, `only ${colour} badge LEDs`);
  const empty = new Framebuffer(PANEL.width, PANEL.height);
  empty.fillDisc(7, 14, 21, 2);
  assert.ok(empty.data.filter((v) => v === 2).length > colour, 'no digits were cut out of the badge');
  assert.ok(holes > 0);
});

test('train simulation counts down, hides during the dwell, then starts the next train', () => {
  const sim = new TrainSim({ headway: 180, dwell: 8, jitter: 0, random: () => 0.5 });
  const t0 = 1_700_000_000_000;
  const first = sim.remaining(t0);
  assert.ok(first > 0 && first <= 180);
  assert.equal(sim.remaining(t0 + 1000), first - 1);
  assert.equal(sim.remaining(t0 + (first - 1) * 1000), 1);
  assert.equal(sim.remaining(t0 + first * 1000), null);
  assert.equal(sim.remaining(t0 + (first + 7) * 1000), null);
  assert.equal(sim.remaining(t0 + (first + 8) * 1000), 180 - 8);

  // A tab that slept through several trains catches up to a sensible value.
  const later = sim.remaining(t0 + 3_600_000);
  assert.ok(later === null || (later > 0 && later <= 180));
});

test('while a train stands at the platform the simulation reports how far into the stop it is', () => {
  const sim = new TrainSim({ headway: 180, dwell: 8, jitter: 0, random: () => 0.5 });
  const t0 = 1_700_000_000_000;
  const first = sim.remaining(t0);
  const counting = sim.state(t0 + 1000);
  assert.equal(counting.remaining, first - 1);
  const standing = sim.state(t0 + first * 1000 + 2500);
  assert.deepEqual([standing.remaining, standing.sinceArrival, standing.untilDeparture], [null, 2500, 5500]);
  assert.deepEqual(standing.cars, counting.cars, 'the same train, so the same cars');
});

test('languages alternate every period on second boundaries', () => {
  const t = 1_700_000_000_000 - (1_700_000_000_000 % 12_000);
  assert.equal(languageAt(t, ['ru', 'en'], 6), 'ru');
  assert.equal(languageAt(t + 5999, ['ru', 'en'], 6), 'ru');
  assert.equal(languageAt(t + 6000, ['ru', 'en'], 6), 'en');
  assert.equal(languageAt(t + 12000, ['ru', 'en'], 6), 'ru');
  assert.equal(languageAt(t + 6000, ['ru'], 6), 'ru');
});

test('clock is formatted as on the sign, in Moscow time', () => {
  assert.deepEqual(clockAt(Date.parse('2026-12-03T19:11:32Z')), { date: '03.12.2026', time: '22:11' });
  assert.deepEqual(clockAt(Date.parse('2026-12-31T21:00:00Z')), { date: '01.01.2027', time: '00:00' });
});

test('the station list covers every line and has both names for each station', () => {
  assert.equal(new Set(LINES.map((l) => l.id)).size, LINES.length, 'duplicate line ids');
  assert.ok(LINES.length >= 18);
  const total = LINES.reduce((n, l) => n + l.stations.length, 0);
  assert.ok(total >= 300, `only ${total} stations`);
  for (const line of LINES) {
    assert.match(line.color, /^#[0-9A-F]{6}$/);
    assert.ok(line.stations.length >= 2, `line ${line.id} has ${line.stations.length} stations`);
    for (const [ru, en] of line.stations) {
      assert.match(ru, /^[А-Яа-яЁё0-9 .\-]+$/, `Russian name "${ru}"`);
      assert.match(en, /^[A-Za-z0-9 .'\-]+$/, `English name "${en}"`);
    }
  }
  const bkl = LINES.find((l) => l.id === '11');
  assert.ok(bkl.stations.some(([ru, en]) => ru === 'ЦСКА' && en === 'CSKA'));
  assert.ok(bkl.stations.some(([ru]) => ru === 'Мнёвники'));
});

test('every station can be drawn: glyphs exist, the name fits its row, the badge has its numerals', () => {
  for (const line of LINES) {
    for (const ch of line.id) assert.ok(badge.has(ch), `badge font lacks "${ch}" of line ${line.id}`);
    for (const names of line.stations) {
      for (const text of names) {
        for (const ch of text) assert.ok(name.has(ch), `name font lacks "${ch}" in "${text}"`);
        const fitted = fitName(text, name, 218);
        assert.ok(name.measure(fitted) <= 218, `"${text}" is ${name.measure(fitted)} LEDs wide as "${fitted}"`);
      }
    }
  }
});

test('names are only abbreviated when they would not fit', () => {
  assert.equal(fitName('Проспект Вернадского', name, 218), 'Проспект Вернадского');
  assert.equal(fitName('Бульвар Генерала Карбышева', name, 218), 'Б-р Генерала Карбышева');
  assert.equal(fitName('Preobrazhenskaya Ploshchad', name, 218), 'Preobrazhenskaya Pl.');
});

test('badge colours are bright enough to light, and line 11 keeps the colour seen on the sign', () => {
  for (const line of LINES) {
    const c = ledColor(line);
    assert.match(c, /^#[0-9A-F]{6}$/);
    const peak = Math.max(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
    assert.ok(peak >= 0xb0, `line ${line.id} badge ${c} is too dim`);
  }
  assert.equal(ledColor(LINES.find((l) => l.id === '11')), '#2FB5D2');
  assert.equal(ledColor({ id: 'x', color: '#FFCB31' }), '#FFCB31');
});

test('station search matches either language and ignores case and ё', () => {
  const station = { name: 'Семёновская', alt: 'Semyonovskaya' };
  for (const q of ['', '  ', 'семенов', 'СЕМЁН', 'semyon', 'OVSK']) assert.ok(matches(station, q), q);
  assert.ok(!matches(station, 'цска'));
  assert.ok(matches({ name: 'Bleecker St' }, 'bleeck') && !matches({ name: 'Bleecker St' }, 'canal'), 'a station with one name');
});

test('the sign fits the screen it is given, and fills an upright phone when turned', () => {
  const fits = (width, height, dpr, rotated) => {
    const u = ledPitch(width, height, dpr, rotated) / dpr;
    const [w, h] = rotated ? [HOUSING.height * u, HOUSING.width * u] : [HOUSING.width * u, HOUSING.height * u];
    return w <= width && h <= height;
  };
  for (const [w, h, dpr] of [[1300, 800, 1], [1512, 860, 2], [390, 844, 3], [844, 390, 3], [820, 1180, 2], [320, 568, 2]]) {
    assert.ok(fits(w, h, dpr, false), `${w}×${h} upright`);
    assert.ok(fits(w, h, dpr, true), `${w}×${h} turned`);
    assert.ok(Number.isInteger(ledPitch(w, h, dpr)));
  }
  assert.equal(ledPitch(1300, 800, 1), 4, 'desktop size is unchanged');
  // A 390 × 844 phone at 3× density: LEDs are twice as large with the sign turned.
  assert.equal(ledPitch(390, 844, 3, false), 4);
  assert.equal(ledPitch(390, 844, 3, true), 8);
  assert.equal(ledPitch(844, 390, 3, false), 8, 'same size as holding the phone sideways');
  assert.equal(ledPitch(10, 10, 1), 1, 'never less than one pixel per LED');
});

test('the view for an instant follows language, clock and the train state', () => {
  const config = { names: { ru: 'ЦСКА', en: 'CSKA' }, line: '11', languages: ['ru', 'en'], period: 6, timeZone: 'Europe/Moscow', arrival: 'message' };
  const t = Date.parse('2026-12-03T19:11:24Z'); // 22:11:24 in Moscow, in a Russian slot
  const counting = viewAt(t, config, { remaining: 94 });
  assert.deepEqual(counting.view, { lang: 'ru', name: 'ЦСКА', line: '11', date: '03.12.2026', time: '22:11', remaining: 94, closed: null, arrival: 'message', trainOffset: 0, cars: null });
  assert.equal(counting.sliding, false);
  assert.equal(viewAt(t + 6000, config, { remaining: 88 }).view.name, 'CSKA');

  // Arriving: the strip starts a full travel away, comes to rest, and leaves the other way.
  assert.equal(trainOffset({ sinceArrival: 0, untilDeparture: 8000 }), TRAIN_TRAVEL);
  assert.equal(trainOffset({ sinceArrival: SLIDE_IN_MS, untilDeparture: 8000 - SLIDE_IN_MS }), 0);
  assert.ok(trainOffset({ sinceArrival: 7900, untilDeparture: 100 }) < -TRAIN_TRAVEL / 2);
  const arriving = viewAt(t, config, { remaining: null, sinceArrival: 200, untilDeparture: 7800 });
  assert.ok(arriving.view.trainOffset > 0 && arriving.sliding);
  const standing = viewAt(t, config, { remaining: null, sinceArrival: 4000, untilDeparture: 4000 });
  assert.deepEqual([standing.view.trainOffset, standing.sliding], [0, false]);
  assert.equal(viewAt(t, config, { remaining: null, sinceArrival: 7000, untilDeparture: 1000 + SLIDE_OUT_MS - 1 }).sliding, true, 'redraw fast just before it leaves');

  // A host can supply the clock itself.
  assert.deepEqual(
    [viewAt(t, { ...config, clock: { date: '01.01.2027', time: '00:00' } }, { remaining: 5 }).view].map((v) => [v.date, v.time]),
    [['01.01.2027', '00:00']],
  );

  // Reduced motion, or the real sign's blank arrival: nothing moves.
  assert.deepEqual(Object.values(viewAt(t, config, { remaining: null, sinceArrival: 200, untilDeparture: 7800 }, true)).map((v) => v.trainOffset ?? v), [0, false]);
  assert.equal(viewAt(t, { ...config, arrival: 'blank' }, { remaining: null, sinceArrival: 200, untilDeparture: 7800 }).sliding, false);
});

test('the favicon badge is the badge on the sign', () => {
  // Cut the badge out of a full screen and compare it with the one drawn on its own.
  const screen = render({ line: '11' });
  const alone = new Framebuffer(BADGE_SIZE, BADGE_SIZE);
  drawBadge(alone, 0, 0, '11');
  for (let y = 0; y < BADGE_SIZE; y++) for (let x = 0; x < BADGE_SIZE; x++) assert.equal(alone.get(x, y), screen.get(7 + x, 14 + y), `LED ${x},${y}`);

  const cells = badgeCells('11');
  assert.equal(cells.length, BADGE_SIZE);
  assert.ok(cells.every((row) => row.length === BADGE_SIZE));
  const count = (v) => cells.flat().filter((c) => c === v).length;
  assert.ok(count(1) > 200, 'most of the disc is lit');
  assert.ok(count(2) > 20, 'the number is cut out of it');
  assert.equal(cells[0][0], 0, 'corners are outside the disc');
  assert.equal(count(0) + count(1) + count(2), BADGE_SIZE * BADGE_SIZE);
  // Disc cells are exactly the lit LEDs, number cells the dark ones inside the disc.
  cells.forEach((row, y) => row.forEach((cell, x) => assert.equal(cell === 1, alone.get(x, y) === 2)));
  assert.notDeepEqual(badgeCells('8А'), cells, 'another line has another number');
});

test('release versions count up from the highest vMAJOR.MINOR tag', () => {
  assert.equal(nextVersion(latestVersion([])), '1.0');
  assert.equal(nextVersion(latestVersion(['v1.0'])), '1.1');
  assert.equal(nextVersion(latestVersion(['v1.0', 'v1.9', 'v1.10'])), '1.11', 'compared as numbers, not text');
  assert.equal(nextVersion(latestVersion(['v1.7', 'v2.0'])), '2.1', 'a hand-made v2.0 tag starts the 2.x series');
  assert.equal(nextVersion(latestVersion(['nightly', 'v1.2.3', '1.5', 'v1.3', ''])), '1.4', 'other tags are ignored');
  assert.equal(latestVersion(['v1.3', 'v1.12']).tag, 'v1.12');
});

test('release notes list the commits since the previous release', () => {
  const commits = [
    { sha: 'a'.repeat(40), subject: 'Second change' },
    { sha: 'b'.repeat(40), subject: 'First change' },
  ];
  assert.equal(
    formatChanges(commits, 'v1.0', 'v1.1', 'someone/sign'),
    [
      '## Changes since v1.0',
      '',
      '- Second change ([`aaaaaaa`](https://github.com/someone/sign/commit/' + 'a'.repeat(40) + '))',
      '- First change ([`bbbbbbb`](https://github.com/someone/sign/commit/' + 'b'.repeat(40) + '))',
      '',
      'Full comparison: https://github.com/someone/sign/compare/v1.0...v1.1',
      '',
    ].join('\n'),
  );
  assert.equal(formatChanges(commits.slice(0, 1), null, 'v1.0', ''), '## Changes\n\n- Second change (`aaaaaaa`)\n');
});

test('the car-load row shows one coloured segment per car under the countdown', () => {
  const cars = ['low', 'low', 'medium', 'mediumHigh', 'High', 'medium', 'low', 'low'];
  const fb = render({ remaining: 94, cars });
  const plain = render({ remaining: 94 });
  // Rows 91–94 of the panel, and nothing else, differ from the screen without the row.
  const changedRows = new Set();
  fb.data.forEach((v, i) => v !== plain.data[i] && changedRows.add(Math.floor(i / PANEL.width)));
  assert.deepEqual([...changedRows].sort((a, b) => a - b), [91, 92, 93, 94]);
  // Along one row: eight runs, coloured by load in order, inside the margins.
  const runs = [];
  for (let x = 0; x < PANEL.width; x++) {
    const v = fb.get(x, 94);
    if (v && (runs.length === 0 || fb.get(x - 1, 94) === 0)) runs.push(v);
  }
  assert.deepEqual(runs, [COLOR.low, COLOR.low, COLOR.medium, COLOR.mediumHigh, COLOR.high, COLOR.medium, COLOR.low, COLOR.low]);
  const cols = litCols(fb);
  assert.ok(cols[0] >= 7 && cols.at(-1) <= 248);
  assert.ok(litRows(fb).at(-1) <= 94, 'the row fits above the panel edge');
  // The leading car has a slanted nose: its top row starts further right than its bottom row.
  const first = (y) => [...Array(PANEL.width).keys()].find((x) => fb.get(x, y) !== 0);
  assert.ok(first(91) > first(94));
  // Shorter trains span the same width with longer cars; no row while a train is at the platform.
  const six = render({ remaining: 5, cars: cars.slice(0, 6) });
  assert.ok(litCols(six).at(-1) <= 248 && litCols(six).at(-1) > 230);
  assert.deepEqual(render({ remaining: null, cars }).data, render({ remaining: null }).data);
});

test('load levels map to their own colours, whatever the feed\'s capitalisation', () => {
  assert.deepEqual(['low', 'medium', 'mediumHigh', 'High', 'high', 'HIGH'].map(loadColor), [3, 4, 5, 6, 6, 6]);
  assert.equal(loadColor('unheard-of'), COLOR.low);
  const colors = palette('#F2F6FF', '#2FB5D2');
  assert.equal(colors.length, 7);
  assert.equal(colors[0], null);
  assert.deepEqual(colors.slice(1, 3), ['#F2F6FF', '#2FB5D2']);
  assert.ok(colors.slice(3).every((c) => /^#[0-9A-F]{6}$/.test(c)) && new Set(colors.slice(3)).size === 4);
});

test('each simulated train has eight cars, and a new train gets new ones', () => {
  const levels = ['low', 'medium', 'mediumHigh', 'high'];
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const sim = new TrainSim({ headway: 60, dwell: 8, jitter: 0, random });
  const t0 = 1_700_000_000_000;
  const a = sim.state(t0);
  assert.equal(a.cars.length, 8);
  assert.ok(a.cars.every((c) => levels.includes(c)));
  assert.deepEqual(sim.state(t0 + 1000).cars, a.cars, 'unchanged while the same train approaches');
  const seen = new Set([a.cars.join()]);
  for (let i = 1; i <= 20; i++) seen.add(sim.state(t0 + i * 70_000).cars.join());
  assert.ok(seen.size > 3, 'trains differ');
});

test('changing the headway shortens a countdown that is now too long', () => {
  const sim = new TrainSim({ headway: 480, dwell: 8, jitter: 0, random: () => 0.999 });
  const t0 = 1_700_000_000_000;
  assert.ok(sim.remaining(t0) > 400);
  sim.setHeadway(120, t0);
  assert.equal(sim.remaining(t0), 120);
  sim.setHeadway(300, t0);
  assert.equal(sim.remaining(t0), 120, 'a longer headway applies from the next train');
});

test('the view shows cars only when the setting is on and a train is coming', () => {
  const config = { names: { ru: 'ЦСКА', en: 'CSKA' }, line: '11', languages: ['ru'], period: 6, timeZone: 'Europe/Moscow', arrival: 'message' };
  const t = Date.parse('2026-12-03T19:11:24Z');
  const state = fixedState('01:34');
  assert.equal(state.remaining, 94);
  assert.equal(state.cars.length, 8);
  assert.deepEqual(fixedState('none'), { remaining: null });
  assert.deepEqual(viewAt(t, { ...config, cars: true }, state).view.cars, state.cars);
  assert.equal(viewAt(t, { ...config, cars: false }, state).view.cars, null);
  assert.equal(viewAt(t, { ...config, cars: true }, { remaining: null, sinceArrival: 100, untilDeparture: 7900, cars: state.cars }).view.cars, null);
});

test('the savers\' entry point applies their settings', () => {
  const lit = (frame, value) => frame.data.reduce((n, v) => n + (v === value), 0);
  const t = Date.parse('2026-12-03T19:11:24Z'); // a Russian slot with both languages
  const chosen = saver.configure({ line: '1', station: 'Сокольники' }, 1, '01:34');
  assert.deepEqual([chosen.sign, chosen.line, chosen.station], ['moscow', '1', 'Сокольники']);
  assert.deepEqual(chosen.palette.slice(0, 3), ['', TEXT_COLOR, '#D92B2C']);
  assert.equal(chosen.palette.length, 7);
  assert.deepEqual([chosen.width, chosen.height, chosen.housing.width, chosen.housing.height], [256, 96, 284, 134]);
  assert.equal(lit(saver.frame(t), COLOR.high), 0, 'the car row is off by default');

  // Values arrive as text (the registry) or as numbers and booleans (older Mac settings).
  for (const cars of ['1', true, 1]) {
    saver.configure({ line: '1', station: 'Сокольники', cars }, 1, '01:34');
    assert.ok(lit(saver.frame(t), COLOR.high) > 0, `cars: ${JSON.stringify(cars)}`);
  }

  saver.configure({ languages: 'en' }, 1, '01:34');
  const english = saver.frame(t).data.slice();
  saver.configure({ languages: 'ru' }, 1, '01:34');
  assert.notDeepEqual(saver.frame(t).data, english);
  saver.configure({ languages: 'nonsense' }, 1, '01:34');
  assert.equal(saver.frame(t).data.length, 256 * 96, 'unknown languages fall back');

  saver.configure({ arrival: 'blank' }, 1, 'none');
  const blank = saver.frame(t).data.slice();
  saver.configure({}, 1, 'none');
  assert.ok(lit(saver.frame(t), COLOR.line) > lit({ data: blank }, COLOR.line), 'the arrival message adds its train strip');
  assert.equal(saver.configure({ line: 'nope' }).station, 'Народное Ополчение');

  // A display can have a station of its own; the others keep the shared one.
  const stored = { line: '1', station: 'Сокольники', 'line.2': '11', 'station.2': 'ЦСКА' };
  assert.equal(saver.configure(stored, 1).station, 'Сокольники');
  assert.equal(saver.configure(stored, 2).station, 'ЦСКА');
  assert.equal(saver.configure(stored, 3).station, 'Сокольники');
  saver.configure();
});

test('the savers\' dialogs are described, and what they save is decided, in one place', () => {
  const stored = { line: '1', station: 'Сокольники', 'line.2': '11', 'station.2': 'ЦСКА', headway: 300, cars: true, arrival: 'blank' };
  const shown = saver.dialog(stored, 2);
  assert.deepEqual(shown.signs.map((s) => s.id), ['moscow', 'nyc', 'london', 'berlin']);
  assert.equal(shown.sign, 'moscow');
  assert.deepEqual(shown.places, [{ group: '1', station: 'Сокольники' }, null, { group: '11', station: 'ЦСКА' }]);
  assert.equal(shown.groups.length, LINES.length);
  assert.equal(shown.groups[0].title, '1 · Сокольническая');
  assert.ok(shown.groups[0].stations.includes('Сокольники'));
  const values = Object.fromEntries(shown.options.map((o) => [o.key, o.value]));
  assert.deepEqual(values, { headway: '300', languages: 'ru,en', brightness: '100', hours: '1', arrival: 'blank', cars: '1' });
  for (const option of shown.options) {
    assert.ok(option.label && ['choice', 'check'].includes(option.kind), option.key);
    if (option.kind === 'choice') assert.ok(option.choices.some((c) => c.value === option.value), `${option.key} shows a choice`);
    else assert.ok([option.on, option.off].includes(option.value), `${option.key} is on or off`);
  }
  // Headway 0 is how older savers stored "by time of day".
  assert.equal(saver.dialog({ headway: '0' }, 1).options[0].value, 'auto');

  const kept = saver.storing('moscow', [{ group: '1', station: 'Сокольники' }, { group: '1', station: 'Сокольники' }, { group: '11', station: 'ЦСКА' }], values);
  assert.deepEqual(kept.set, {
    sign: 'moscow', line: '1', station: 'Сокольники', headway: '300', languages: 'ru,en', brightness: '100', hours: '1', arrival: 'blank', cars: '1',
    'line.2': '11', 'station.2': 'ЦСКА',
  });
  assert.ok(kept.remove.includes('line.1') && kept.remove.includes('station.3') && !kept.remove.includes('line.2'), 'a display like the rest keeps nothing of its own');
  // What is kept reads back as what was shown.
  assert.deepEqual(saver.dialog(kept.set, 2).places, shown.places);

  // Another sign keeps its settings under its own names, beside the Moscow ones.
  const york = saver.storing('nyc', [{ group: '1', station: 'South Ferry' }], { direction: 'N', layout: 'platform', brightness: '50' });
  assert.deepEqual(york.set, { sign: 'nyc', 'nyc.line': '1', 'nyc.station': 'South Ferry', 'nyc.direction': 'N', 'nyc.layout': 'platform', 'nyc.brightness': '50' });
  const both = { ...kept.set, ...york.set };
  assert.deepEqual([saver.configure(both).sign, saver.configure(both).station], ['nyc', 'South Ferry']);
  assert.equal(saver.configure({ ...both, sign: 'moscow' }).station, 'Сокольники');
  assert.equal(saver.dialog(both, 1, 'moscow').places[0].station, 'Сокольники', 'the dialog can show a sign other than the stored one');
  saver.configure();
});

test('the offline copy lists every file the page loads', () => {
  const root = new URL('../', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const listed = new Set([...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]));
  const walk = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
  const expected = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', ...walk('src/'), ...walk('icons/')].filter((f) => !f.endsWith('.DS_Store'));
  assert.deepEqual([...listed].sort(), expected.sort());
  // And the page itself asks for nothing else: every local file index.html names is on the list.
  const html = readFileSync(new URL('index.html', root), 'utf8');
  for (const [, ref] of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) assert.ok(listed.has(ref), `index.html uses ${ref}`);
});

test('a release is due only for what the savers are built from', () => {
  const inputs = saverInputs(new URL('../', import.meta.url).pathname);
  for (const path of ['src/signs/moscow-bkl/screens.js', 'src/signs/moscow-bkl/sim.js', 'src/signs/moscow-bkl/stations.js', 'src/signs/moscow-bkl/fonts/digits.js', 'src/signs/nyc-irt/screens.js', 'src/signs/nyc-irt/schedule.js', 'src/core/framebuffer.js', 'saver/entry.js', 'saver', 'windows', 'tools/bundle.mjs']) {
    assert.ok(inputs.includes(path), `${path} goes into the savers`);
  }
  for (const path of ['src/main.js', 'src/picker.js', 'src/core/led-renderer.js', 'src/signs/moscow-bkl/live.js', 'src/signs/nyc-irt/live.js', 'styles.css', 'index.html', 'sw.js', 'README.md', 'tests']) {
    assert.ok(!inputs.includes(path), `${path} is the page's or the project's alone`);
  }
  assert.ok(inputs.includes(':(exclude)windows/MetroSign.ShellTest'), 'the Windows test is not part of the saver');
});

// ----- Service hours, time-of-day headways, brightness -----

const moscow = (text) => Date.parse(`${text}+03:00`); // '2026-12-09T10:00:00' in Moscow → epoch ms
const TOWARDS_NARODNOYE = HOURS['11']['Народное Ополчение'][0]; // from Мнёвники

test('the first and last trains come from the metro\'s figures for the platform', () => {
  assert.equal(TOWARDS_NARODNOYE, '05480105054101030549010305410104');
  assert.equal(hoursFor(LINES, '11', 'Народное Ополчение'), TOWARDS_NARODNOYE, 'the sign hangs at the station before');
  assert.equal(hoursFor(LINES, '11', 'Народное Ополчение', 'Хорошёвская'), HOURS['11']['Народное Ополчение'][1], 'or at the one after');
  assert.equal(hoursFor(LINES, '1', 'Бульвар Рокоссовского'), HOURS['1']['Бульвар Рокоссовского'][1], 'a terminus is only reached from one side');
  assert.equal(hoursFor(LINES, '17', 'Шелепиха'), USUAL_HOURS, 'no figures: the usual hours');
  assert.equal(hoursFor(LINES, '11', 'Нет такой'), USUAL_HOURS);
  for (const stations of Object.values(HOURS)) {
    for (const pair of Object.values(stations)) for (const hours of pair) assert.ok(hours === null || /^(\d{8}){4}$/.test(hours), String(hours));
  }
});

test('a service day runs from its first train to its last, past midnight', () => {
  // Wednesday 9 December 2026, an odd date: 05:41 to 01:03; Thursday the 10th starts at 05:48.
  const day = { first: moscow('2026-12-09T05:41:00') / 1000, last: moscow('2026-12-10T01:03:00') / 1000, next: moscow('2026-12-10T05:48:00') / 1000 };
  for (const at of ['2026-12-09T03:00:00', '2026-12-09T10:00:00', '2026-12-10T00:30:00', '2026-12-10T02:59:59']) {
    assert.deepEqual(serviceDay(moscow(at) / 1000, TOWARDS_NARODNOYE), day, at);
  }
  // Saturday the 12th, an even date: the weekend figures.
  assert.equal(serviceDay(moscow('2026-12-12T12:00:00') / 1000, TOWARDS_NARODNOYE).first, moscow('2026-12-12T05:49:00') / 1000);
  assert.equal(moscowTime(day.next), '05:48');
  assert.equal(moscowTime(day.last), '01:03');
});

test('trains run closer together at rush hour than late in the evening', () => {
  const at = (text) => headwayAt(moscow(text) / 1000);
  assert.equal(at('2026-12-09T08:30:00'), 100);
  assert.equal(at('2026-12-09T13:00:00'), 150);
  assert.equal(at('2026-12-09T18:00:00'), 100);
  assert.equal(at('2026-12-09T21:00:00'), 180);
  assert.equal(at('2026-12-09T23:45:00'), 420);
  assert.equal(at('2026-12-10T00:40:00'), 420);
  assert.equal(at('2026-12-12T13:00:00'), 180, 'a Saturday afternoon');
  assert.equal(at('2026-12-12T00:40:00'), 420, 'after midnight is still the day before');
  const sim = new TrainSim({ headway: 'auto', dwell: 8, jitter: 0, random: () => 0.5 });
  const t = moscow('2026-12-09T08:30:00');
  const first = sim.remaining(t);
  assert.equal(sim.remaining(t + (first + 8) * 1000), 100 - 8, 'the next train is a rush-hour headway behind');
});

test('after the last train the sign waits for the first, then counts down to it', () => {
  const sim = new TrainSim({ headway: 180, dwell: 8, jitter: 0, random: () => 0.5, hours: TOWARDS_NARODNOYE });
  const at = (text) => sim.state(moscow(text));
  assert.equal(at('2026-12-10T01:00:00').remaining, 113, 'a train is still due before the last one');
  assert.equal(at('2026-12-10T01:01:53').remaining, null, 'it is in');
  assert.equal(at('2026-12-10T01:02:10').remaining, 50, 'the last train comes at its published time, 01:03');
  assert.equal(at('2026-12-10T01:03:04').sinceArrival, 4000);
  assert.deepEqual(at('2026-12-10T01:03:08'), { remaining: null, closed: '05:48' }, 'then nothing until the first train');
  assert.deepEqual(at('2026-12-10T03:30:00'), { remaining: null, closed: '05:48' });
  assert.deepEqual(at('2026-12-10T05:37:59'), { remaining: null, closed: '05:48' });
  assert.equal(at('2026-12-10T05:38:00').remaining, 600, 'ten minutes before it, the countdown is back');
  assert.equal(at('2026-12-10T05:47:59').remaining, 1);
  assert.equal(at('2026-12-10T05:48:03').sinceArrival, 3000, 'the first train, on time');
  assert.equal(at('2026-12-10T05:48:08').remaining, 172);

  // Switched on in the small hours, or with no hours to follow.
  const night = new TrainSim({ headway: 180, hours: TOWARDS_NARODNOYE });
  assert.deepEqual(night.state(moscow('2026-12-10T04:00:00')), { remaining: null, closed: '05:48' });
  const always = new TrainSim({ headway: 180 });
  assert.ok(always.remaining(moscow('2026-12-10T04:00:00')) > 0);
  // Changing the hours takes effect at once.
  always.setHours(TOWARDS_NARODNOYE);
  assert.equal(always.state(moscow('2026-12-10T04:00:01')).closed, '05:48');
  night.setHours(null);
  assert.ok(night.remaining(moscow('2026-12-10T04:00:01')) > 0);
});

test('a long gap is not replayed train by train', () => {
  let calls = 0;
  const sim = new TrainSim({ headway: 60, dwell: 8, jitter: 0, random: () => (calls++, 0.5) });
  const t0 = moscow('2026-12-09T12:00:00');
  sim.state(t0);
  calls = 0;
  const later = sim.state(t0 + 9 * 3600 * 1000); // the computer slept for nine hours
  assert.ok(later.remaining > 0 && later.remaining <= 60);
  assert.ok(calls < 50, `${calls} random numbers drawn`);
});

test('the screen for the hours with no trains shows when the first one is due', () => {
  const closed = render({ remaining: null, closed: '05:48' });
  const countdown = render({ remaining: 5 * 60 + 48 });
  // The same big digits as a countdown of 05:48, under a different caption and units.
  const band = (fb) => Array.from({ length: 31 * 2 + 3 }, (_, x) => Array.from({ length: 42 }, (_, y) => fb.get(7 + x, 5 + 43 + y)).join('')).join('|');
  assert.equal(band(closed), band(countdown));
  assert.notDeepEqual(closed.data, countdown.data);
  assert.equal(describe(view({ remaining: null, closed: '05:48' })), 'Направление ЦСКА. Первый поезд в 05:48');
  assert.equal(describe(view({ lang: 'en', name: 'CSKA', remaining: null, closed: '05:48' })), 'Destination CSKA. First train at 05:48');
  assert.deepEqual(fixedState('closed'), { remaining: null, closed: '05:43' });
  const config = { names: { ru: 'ЦСКА', en: 'CSKA' }, line: '11', languages: ['ru'], period: 6, timeZone: 'Europe/Moscow', arrival: 'message', cars: true };
  assert.equal(viewAt(moscow('2026-12-10T04:00:00'), config, fixedState('closed')).view.closed, '05:43');
});

test('brightness dims every lit colour, and nothing else', () => {
  assert.deepEqual(palette('#F2F6FF', '#2FB5D2', 1), palette('#F2F6FF', '#2FB5D2'));
  const half = palette('#F2F6FF', '#2FB5D2', 0.5);
  assert.deepEqual(half.slice(0, 3), [null, '#797b80', '#185b69']);
  assert.equal(half.length, 7);
  assert.deepEqual([brightnessFrom('50'), brightnessFrom(75), brightnessFrom(undefined), brightnessFrom('x'), brightnessFrom(3), brightnessFrom(400)], [0.5, 0.75, 1, 1, 0.1, 1]);
  assert.deepEqual(BRIGHTNESS_LEVELS, [100, 75, 50, 30]);
});

test('the savers follow the hours, the time of day and the brightness too', () => {
  const night = moscow('2026-12-10T03:30:00');
  const frameAt = (ms) => saver.frame(ms).data.slice();
  const station = { line: '11', station: 'Народное Ополчение' };
  saver.configure(station);
  // 36 seconds on: the same minute on the clock and the same language's turn.
  assert.deepEqual(frameAt(night), frameAt(night + 36_000), 'no trains: the screen stands still');
  saver.configure(station, 1, 'closed');
  const closed = frameAt(night);
  saver.configure({ ...station, hours: '0' });
  assert.notDeepEqual(frameAt(night), closed, 'round the clock: a countdown');
  assert.notDeepEqual(frameAt(night), frameAt(night + 10 * 60_000));
  assert.equal(saver.configure({ brightness: '50' }).palette[1], '#797b80');
  assert.equal(saver.configure({}).palette[1], TEXT_COLOR);
  // The clock is worked out without the engine's help, so it needs no date and time from the host.
  saver.configure(station, 1, '01:34');
  const drawn = saver.frame(Date.parse('2026-12-03T19:11:24Z')).data;
  const expected = new Framebuffer(PANEL.width, PANEL.height);
  drawScreen(expected, { lang: 'ru', name: 'Народное Ополчение', line: '11', date: '03.12.2026', time: '22:11', remaining: 94 });
  assert.deepEqual(drawn, expected.data);
});
