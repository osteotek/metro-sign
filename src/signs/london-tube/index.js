// The London Underground's dot-matrix platform indicator ("next train" sign), as a sign
// module: the three-row amber one with a clock under it, as at Mile End. See
// src/signs/index.js for the shape every module has.

import { localParts } from '../../core/clock.js';
import { BRIGHTNESS_OPTION, brightnessFrom, dim } from '../../core/color.js';
import { optionValues } from '../../core/options.js';
import { textFromBytes } from '../../core/utf8.js';
import { arrivalsFrom, feedFor } from './feed.js';
import { tall } from './fonts/text.js';
import { COLORS, KINDS, PANEL, WINDOWS, describe, drawScreen } from './screens.js';
import { ZONE, hasService, platformKey, servicesFor, simFor } from './sim.js';
import { LINES } from './stations.js';

const DEFAULT_LINE = 'central';
const DEFAULT_STATION = 'Mile End';
// Arrivals asked of TfL are shown for this long after they were fetched; then the simulated ones
// come back. They are shown only if TfL listed a train for the platform at all: it has none for
// what leaves a terminus, and at times none for a platform whose trains are running.
const LIVE_FOR = 120; // seconds

// The housing in LED pitches, from the photo of the one at Mile End: a grey metal box hung
// from the ceiling, with a window for the three rows and a smaller one for the clock.
const POLES = 14; // the part of the two hangers that shows above the box
const housingIn = (color) => ({
  width: PANEL.width + 24,
  height: 72 + POLES,
  panel: { x: 12, y: POLES + 13 },
  front: { x: 0, y: POLES, width: PANEL.width + 24, height: 72, radius: 1.5, color },
  box: null,
  mount: { kind: 'poles', x: [62, 218], width: 8 },
  marks: null,
  reflection: null,
  windows: WINDOWS,
  // Round amber LEDs close together; unlit ones barely show behind the dark window.
  led: { gap: 0.22, corner: 0.5, unlit: '#3A2608', unlitAlpha: 0.45, back: '#070605', module: [8, 8] },
});
// The box is grey at Mile End, dark grey at Northwood, and black at Camden Town and on the Central line.
const HOUSINGS = { three: housingIn('#857D72'), small: housingIn('#4B4C52'), two: housingIn('#1D1E20'), central: housingIn('#1D1E20') };

const DIRECTIONS = ['outbound', 'inbound'];

/** The direction setting; with a line, in that line's own words: "Eastbound, towards Epping and Hainault". */
function directionOption(line) {
  return {
    key: 'direction',
    kind: 'choice',
    label: 'Trains',
    default: 'outbound',
    choices: DIRECTIONS.map((direction) => [direction, line ? `${line.directions[direction].name}, towards ${line.directions[direction].towards}` : direction === 'outbound' ? 'One way' : 'The other way']),
  };
}

// Which of the indicators photographed: they share a matrix and differ in how they fill it.
const KIND = {
  key: 'kind',
  kind: 'choice',
  label: 'Indicator',
  default: 'three',
  choices: [
    ['three', 'Three rows, tall letters (as at Mile End)'],
    ['small', 'Three rows, small letters (as at Northwood)'],
    ['two', 'Two rows (as on the Northern line)'],
    ['central', 'Two rows, the line in green (as on the Central line)'],
  ],
};
const BRIGHTNESS = { ...BRIGHTNESS_OPTION, parse: (value) => (Number(value) > 0 ? String(Math.round(brightnessFrom(value) * 100)) : null) };
const OPTIONS = [directionOption(null), KIND, BRIGHTNESS];

const lineById = (id) => LINES.find((line) => line.id === id);

/** The settings as they read for a line: its directions have names of their own. */
function optionsFor(group) {
  return [directionOption(lineById(group) ?? null), KIND, BRIGHTNESS];
}

function places() {
  // badge: '' — a line is known by its colour and name, with nothing written on the colour.
  return LINES.map((line) => ({ id: line.id, name: line.name, badge: '', color: line.color, stations: line.stations.map(([, name]) => ({ name })) }));
}

function pick(groupId, stationName) {
  const line = lineById(groupId);
  return line?.stations.some(([, name]) => name === stationName) ? { line: line.id, station: stationName } : null;
}

/** The line and station asked for (the line by id or name, the station by name or code), or the default pair. */
function stationFrom(raw) {
  const find = (line) => line?.stations.find(([code, name]) => name === raw.station || code === raw.station);
  const wanted = String(raw.line ?? '').toLowerCase();
  let line = LINES.find((l) => l.id === wanted || l.name.toLowerCase() === wanted);
  let station = find(line);
  if (!station && raw.station !== undefined) {
    line = LINES.find(find); // a station given without its line, or with the wrong one
    station = find(line);
  }
  if (!station) {
    line = lineById(DEFAULT_LINE) ?? LINES[0];
    station = line.stations.find(([, name]) => name === DEFAULT_STATION) ?? line.stations[0];
  }
  return { line, code: station[0], name: station[1] };
}

/** The trains a frozen sign shows: the platform's own destinations, busiest first, the first due in `first` seconds. */
function fixedTrains(services, first) {
  if (!services.length) return [];
  return [0, 70, 190, 420].map((gap, i) => ({ destination: services[i % services.length].train.destination, seconds: first + gap }));
}

/** The tab icon's cells: a block of lit LEDs with the line's initial left dark in it (0 outside, 1 lit, 2 dark). */
function badgeCells(line) {
  const size = 13;
  const glyph = tall.glyph(line.name[0]);
  const left = Math.floor((size - glyph.width) / 2);
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      const corner = (x === 0 || x === size - 1) && (y === 0 || y === size - 1);
      const inGlyph = glyph.rows[y - 2]?.[x - left] === '#';
      row.push(corner ? 0 : inGlyph ? 2 : 1);
    }
    rows.push(row);
  }
  return rows;
}

/**
 * A sign showing what `raw` asks for: { line, station } (the line by id, the station by name),
 * the options above, and for testing:
 *   fixed: 'MM:SS' freezes the next train that far away, 'none' has it at the platform, and
 *          'closed' shows the sign with no trains (the clock alone, as at night).
 */
function create(raw = {}) {
  let values = null;
  let station = null;
  let direction = 'outbound';
  let platform = '';
  let colors = [];
  let fixed = null;
  let sim = null;
  let live = null; // { trains: [{ destination, due }], at }: TfL's arrivals, fetched at `at` (epoch seconds)

  function apply(next) {
    raw = next;
    values = optionValues(OPTIONS, raw);
    station = stationFrom(raw);
    // At the end of a line trains leave one way only, and the sign is for that way whichever was asked for.
    const other = values.direction === 'outbound' ? 'inbound' : 'outbound';
    const one = hasService(station.line.id, station.code, values.direction) || !hasService(station.line.id, station.code, other) ? values.direction : other;
    const key = platformKey(station.line.id, station.code, one);
    colors = [null, ...COLORS.map((color) => dim(color, brightnessFrom(values.brightness)))];
    const services = servicesFor(station.line.id, station.code, one);
    const text = typeof raw.fixed === 'string' ? raw.fixed : '';
    fixed = null;
    if (text === 'closed') fixed = [];
    else if (text === 'none') fixed = fixedTrains(services, 0);
    else if (text.includes(':')) fixed = fixedTrains(services, Number(text.split(':')[0]) * 60 + Number(text.split(':')[1]));
    if (key !== platform) {
      sim = simFor(station.line.id, station.code, one);
      live = null;
    }
    direction = one;
    platform = key;
  }
  apply(raw);

  const isLive = (nowMs) => !fixed && live !== null && live.trains.length > 0 && Math.floor(nowMs / 1000) - live.at <= LIVE_FOR;

  function trainsAt(nowMs) {
    if (fixed) return fixed;
    if (!isLive(nowMs)) return sim.trains(nowMs);
    const now = Math.floor(nowMs / 1000);
    // A train stays on the sign for a moment after its time: it is standing at the platform.
    return live.trains.filter((t) => t.due > now - 20).map((t) => ({ destination: t.destination, seconds: Math.max(0, t.due - now) }));
  }

  return {
    panel: PANEL,
    get housing() {
      return HOUSINGS[values.kind];
    },
    apply,
    get values() {
      return values;
    },
    get place() {
      return { group: station.line.id, station: station.name };
    },
    get title() {
      return station.name;
    },
    get badge() {
      return { cells: badgeCells(station.line), color: colors[KINDS[values.kind].color] };
    },
    get palette() {
      return colors;
    },
    /** The platforms this sign lists: one line's trains one way from one station, as 'central/MED/o'. */
    get platforms() {
      return [platform];
    },
    /** The line (its entry in stations.js), the station's code there, and the direction ('outbound' or 'inbound') in force. */
    get line() {
      return station.line;
    },
    get code() {
      return station.code;
    },
    get direction() {
      return direction;
    },
    get frozen() {
      return fixed !== null;
    },
    /** TfL's arrivals for the platform, from feed.js's arrivalsFrom(), fetched at `at` (epoch seconds); null to forget them. */
    setTrains(trains, at) {
      live = trains ? { trains, at } : null;
    },
    /** The address to fetch for live arrivals: what a screen saver's host asks for, every `liveInterval` seconds. */
    get liveFeeds() {
      return [feedFor(station.line.id, station.code)];
    },
    liveInterval: 30,
    /** What was fetched from liveFeeds, as Uint8Arrays; nowMs is when. Throws if it cannot be read. */
    takeFeeds(buffers, nowMs) {
      const now = Math.floor(nowMs / 1000);
      live = { trains: arrivalsFrom(JSON.parse(textFromBytes(buffers[0])), station.line, direction, now, station.code), at: now };
    },
    /** Whether the trains on show are TfL's. */
    isLive,
    frame(fb, nowMs) {
      const view = { kind: values.kind, trains: trainsAt(nowMs), clock: localParts(nowMs / 1000, ZONE), line: station.line.name };
      drawScreen(fb, view);
      return { sliding: false, text: describe(view), lang: 'en' };
    },
  };
}

export const london = {
  id: 'london',
  name: 'London Underground: platform indicator',
  groupLabel: 'Line',
  // TfL's licence asks for this wording wherever its data is used: the stations and the
  // timetable figures are its data too, so the credit shows whether or not arrivals are live.
  live: { label: 'Arrivals', simulated: 'Simulated, from the timetable', live: 'Live (Powered by TfL Open Data)', savers: true },
  credit: 'Powered by TfL Open Data. Contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights [2019].',
  placeParams: ['line', 'station'],
  placeAnchor: 'station',
  defaultPlace: { group: DEFAULT_LINE, station: DEFAULT_STATION },
  options: OPTIONS,
  optionsFor,
  places,
  pick,
  create,
};
