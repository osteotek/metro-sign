// The Berlin U-Bahn's LED platform display (BVG's DAISY), as it read until 2024, as a sign
// module. See src/signs/index.js for the shape every module has.

import { clockHands, clockMarks } from '../../core/analog-clock.js';
import { localParts } from '../../core/clock.js';
import { BRIGHTNESS_OPTION, brightnessFrom, dim } from '../../core/color.js';
import { optionValues } from '../../core/options.js';
import { textFromBytes } from '../../core/utf8.js';
import { departuresFrom, feedFor } from './feed.js';
import { bold } from './fonts/text.js';
import { LABELS, LABEL_SCALE } from './labels.js';
import { LARGE, ORANGE, PAUSE, SMALL, describe, drawScreen, runSeconds } from './screens.js';
import { ZONE, platformKey, servicesFor, simFor } from './sim.js';
import { LINES } from './stations.js';

const DEFAULT_LINE = 'U5';
const DEFAULT_STATION = 'Friedrichsfelde'; // where the display that was measured hangs

// The housing in LED pitches, from the frontal photo at Friedrichsfelde: a flat black box with
// the matrix behind a window, hung from the ceiling.
const POLES = 14; // the part of the two hangers that shows above the box
const BEZEL = { left: 16, right: 16, top: 18, bottom: 19 };
const LABEL_COLOR = '#E6E3D8';

/**
 * A printed word for the housing: its picture, placed with its left edge (or with `right`, its
 * right edge) at x and the line its letters stand on at y, in LED pitches from the housing's corner.
 */
function label(key, x, baseline, right = false) {
  const picture = LABELS[key];
  const width = picture.width / LABEL_SCALE;
  return {
    x: right ? x - width : x,
    y: baseline - picture.baseline / LABEL_SCALE,
    width,
    height: picture.height / LABEL_SCALE,
    color: LABEL_COLOR,
    picture: { width: picture.width, height: picture.height, runs: picture.runs },
  };
}

// The clock's box is as tall as the display's and joined to one end of it. Beside a large
// display the dial is 70 LED pitches across in a box 114 wide (measured at Bundestag); beside
// a small one both are smaller in proportion.
const CLOCK = { small: { width: 74, radius: 23 }, large: { width: 114, radius: 35 } };

function housingFor(panel, track, clockSide) {
  const size = panel === LARGE ? CLOCK.large : CLOCK.small;
  const boxWidth = panel.width + BEZEL.left + BEZEL.right;
  const clockWidth = clockSide === 'none' ? 0 : size.width;
  const width = boxWidth + clockWidth;
  const height = panel.height + BEZEL.top + BEZEL.bottom;
  const boxLeft = clockSide === 'left' ? clockWidth : 0; // where the display's own box starts
  const left = boxLeft + BEZEL.left;
  const top = POLES + BEZEL.top;
  const clockLeft = clockSide === 'left' ? 0 : boxWidth;
  const [cx, cy] = [clockLeft + clockWidth / 2, POLES + height / 2 - 1];
  return {
    clock:
      clockSide === 'none'
        ? null
        : { box: { x: clockLeft, y: POLES, width: clockWidth, height }, cx, cy, radius: size.radius, dial: '#F3F1E9', ink: '#141414', marks: clockMarks(cx, cy, size.radius) },
    // What is printed on the box: "Linie" over the line numbers, "Ziel" over the destinations,
    // "Abfahrt" over the times, and under the matrix the platform's number.
    labels: [
      label('linie', left + 1, top - 1.4),
      label('ziel', left + 30.5, top - 1.4),
      label('abfahrt', left + panel.width - 1, top - 1.4, true),
      label(`gleis${track}`, left + panel.width + 2, top + panel.height + 16.3, true),
    ],
    width,
    height: height + POLES,
    panel: { x: left, y: top },
    front: { x: boxLeft, y: POLES, width: boxWidth, height, radius: 1, color: '#1B1C1F' },
    box: null,
    mount: { kind: 'poles', x: [boxLeft + Math.round(boxWidth * 0.25), boxLeft + Math.round(boxWidth * 0.75)], width: 8 },
    marks: null,
    reflection: null,
    windows: [{ x: 0, y: 0, width: panel.width, height: panel.height }],
    // Round orange LEDs close together; the unlit ones show as a faint grid.
    led: { gap: 0.22, corner: 0.5, unlit: '#3A2608', unlitAlpha: 0.5, back: '#070605', module: [16, 14] },
  };
}
const housings = new Map();
/** The housing of a display of that size over that platform; the same object each time it is asked for. */
function housingOf(display, track, clock) {
  const key = `${display}/${track}/${clock}`;
  if (!housings.has(key)) housings.set(key, housingFor(display === 'large' ? LARGE : SMALL, track, clock));
  return housings.get(key);
}

const TRACKS = ['1', '2', '3', '4', '5', '6']; // every track number the timetable has, and the labels there are
const lineById = (id) => LINES.find((line) => line.id === String(id ?? '').toUpperCase());
const stationOf = (line, name) => line?.stations.find(([code, station]) => station === name || code === name);

/** The platform setting; for a station, its own platforms with where their trains go. */
function trackOption(station) {
  const choices = station ? station[2].map(([track, towards]) => [track, `Gleis ${track}, towards ${towards}`]) : TRACKS.map((track) => [track, `Gleis ${track}`]);
  return { key: 'track', kind: 'choice', label: 'Platform', default: '1', choices };
}

const DISPLAY = {
  key: 'display',
  kind: 'choice',
  label: 'Display',
  default: 'small',
  choices: [
    ['small', 'Small: one train and a running text, or two trains'],
    ['large', 'Large: tall line numbers'],
  ],
};
// What the last row says as it runs through. BVG's own notices are not copied: it is empty unless set.
const TEXT = { key: 'text', kind: 'text', label: 'Running text', default: '', max: 160 };
// Many displays have an analogue clock in a box of its own at one end; many have none.
const CLOCK_OPTION = {
  key: 'clock',
  kind: 'choice',
  label: 'Clock',
  default: 'left',
  choices: [
    ['left', 'On the left'],
    ['right', 'On the right'],
    ['none', 'None'],
  ],
};
const BRIGHTNESS = { ...BRIGHTNESS_OPTION, parse: (value) => (Number(value) > 0 ? String(Math.round(brightnessFrom(value) * 100)) : null) };
const OPTIONS = [trackOption(null), DISPLAY, CLOCK_OPTION, TEXT, BRIGHTNESS];

/** The settings as they read for a station: its platforms, each with where its trains go. */
function optionsFor(group, stationName) {
  return [trackOption(stationOf(lineById(group), stationName) ?? null), DISPLAY, CLOCK_OPTION, TEXT, BRIGHTNESS];
}

function places() {
  return LINES.map((line) => ({
    id: line.id,
    name: `${line.stations[0][1]} – ${line.stations.at(-1)[1]}`,
    color: line.color,
    stations: line.stations.map(([, name]) => ({ name })),
  }));
}

function pick(groupId, stationName) {
  const line = lineById(groupId);
  return stationOf(line, stationName) ? { line: line.id, station: stationName } : null;
}

/** The line and station asked for (the station by name or by its code), or the default pair. */
function stationFrom(raw) {
  let line = lineById(raw.line);
  let station = stationOf(line, raw.station);
  if (!station && raw.station !== undefined) {
    line = LINES.find((l) => stationOf(l, raw.station)); // a station given without its line, or with the wrong one
    station = stationOf(line, raw.station);
  }
  if (!station) {
    line = lineById(DEFAULT_LINE) ?? LINES[0];
    station = stationOf(line, DEFAULT_STATION) ?? line.stations[0];
  }
  return { line, code: station[0], name: station[1], tracks: station[2].map(([track]) => track) };
}

/** The trains a frozen sign shows: the platform's own destinations, busiest first, the first due in `first` seconds. */
function fixedTrains(line, services, first) {
  if (!services.length) return [];
  return [0, 290, 590].map((gap, i) => ({ line, destination: services[i % services.length].train.destination, seconds: first + gap }));
}

/** The tab icon's cells: a block of lit LEDs with the line's figure left dark in it (0 outside, 1 lit, 2 dark). */
function badgeCells(line) {
  const size = 14;
  const glyph = bold.glyph(line.id[1]);
  const left = Math.floor((size - glyph.width) / 2);
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) row.push(glyph.rows[y - 2]?.[x - left] === '#' ? 2 : 1);
    rows.push(row);
  }
  return rows;
}

/**
 * A sign showing what `raw` asks for: { line, station } (the station by name), the options
 * above, and for testing:
 *   fixed: 'MM:SS' freezes the next train that far away, 'none' has it coming in, and
 *          'closed' shows the display with no trains (as while the U-Bahn is shut).
 */
function create(raw = {}) {
  let values = null;
  let station = null;
  let track = '1';
  let platform = '';
  let colors = [];
  let fixed = null;
  let sim = null;
  let live = null; // { trains: [{ destination, due }], at }: departures fetched at `at` (epoch seconds)

  function apply(next) {
    raw = next;
    values = optionValues(OPTIONS, raw);
    station = stationFrom(raw);
    // A platform the station does not have is its first one.
    track = station.tracks.includes(values.track) ? values.track : station.tracks[0];
    values.track = track;
    const key = platformKey(station.line.id, station.code, track);
    colors = [null, dim(ORANGE, brightnessFrom(values.brightness))];
    const services = servicesFor(station.line.id, station.code, track);
    const text = typeof raw.fixed === 'string' ? raw.fixed : '';
    fixed = null;
    if (text === 'closed') fixed = [];
    else if (text === 'none') fixed = fixedTrains(station.line.id, services, 0);
    else if (text.includes(':')) fixed = fixedTrains(station.line.id, services, Number(text.split(':')[0]) * 60 + Number(text.split(':')[1]));
    if (key !== platform) {
      sim = simFor(station.line.id, station.code, track);
      live = null;
    }
    platform = key;
  }
  apply(raw);

  const LIVE_FOR = 120; // seconds a fetched answer is shown for
  const isLive = (nowMs) => !fixed && live !== null && live.trains.length > 0 && Math.floor(nowMs / 1000) - live.at <= LIVE_FOR;

  function trainsAt(nowMs) {
    if (fixed) return fixed;
    if (!isLive(nowMs)) return sim.trains(nowMs).map((t) => ({ line: station.line.id, ...t }));
    const now = Math.floor(nowMs / 1000);
    return live.trains.filter((t) => t.due > now - 20).map((t) => ({ line: t.line, destination: t.destination, seconds: Math.max(0, t.due - now) }));
  }

  return {
    get panel() {
      return values.display === 'large' ? LARGE : SMALL;
    },
    get housing() {
      return housingOf(values.display, track, values.clock);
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
      return { cells: badgeCells(station.line), color: colors[1] };
    },
    get palette() {
      return colors;
    },
    /** The platform this sign hangs over, as 'U5/100003/2'; its line's id, its station's code and its track. */
    get platforms() {
      return [platform];
    },
    get line() {
      return station.line.id;
    },
    get code() {
      return station.code;
    },
    get track() {
      return track;
    },
    get frozen() {
      return fixed !== null;
    },
    /** Departures for the platform, fetched at `at` (epoch seconds): [{ line, destination, due }]; null to forget them. */
    setTrains(trains, at) {
      live = trains ? { trains, at } : null;
    },
    isLive,
    /** The address to fetch for live departures: what a screen saver's host asks for, every `liveInterval` seconds. */
    get liveFeeds() {
      return [feedFor(station.code)];
    },
    liveInterval: 30,
    /** What was fetched from liveFeeds, as Uint8Arrays; nowMs is when. Throws if it cannot be read. */
    takeFeeds(buffers, nowMs) {
      live = { trains: departuresFrom(JSON.parse(textFromBytes(buffers[0])), station.line.id, track), at: Math.floor(nowMs / 1000) };
    },
    /** still: nothing may move, so the running text is left out. */
    frame(fb, nowMs, still = false) {
      const text = still ? '' : values.text;
      // A running text runs through, then leaves its place to the second train for a while.
      let run = null;
      if (text) {
        const length = runSeconds(values.display, text);
        const into = (nowMs / 1000) % (length + PAUSE);
        if (into < length) run = into;
      }
      const view = { size: values.display, trains: trainsAt(nowMs), blink: Math.floor(nowMs / 1000) % 2 === 0, text, run };
      drawScreen(fb, view);
      // The clock beside the display shows Berlin's time; its hands step on the minute.
      const dial = housingOf(values.display, track, values.clock).clock;
      const t = localParts(nowMs / 1000, ZONE);
      const clock = dial ? { key: `${t.hour}:${t.minute}`, hands: clockHands(dial.cx, dial.cy, dial.radius, t.hour, t.minute) } : null;
      return { sliding: run !== null, text: describe(view), lang: 'de', clock };
    },
  };
}

export const berlin = {
  id: 'berlin',
  name: 'Berlin U-Bahn: platform display',
  groupLabel: 'Line',
  placeParams: ['line', 'station'],
  placeAnchor: 'station',
  defaultPlace: { group: DEFAULT_LINE, station: DEFAULT_STATION },
  // The only source of departures that needs no key is an unofficial one (see feed.js), and the choice says so.
  live: { label: 'Departures', simulated: 'Simulated, from the timetable', live: 'Live, from transport.rest (unofficial)', savers: true },
  // VBB's data is under CC BY 4.0, which asks that its source be named.
  credit: 'Timetable data: VBB Verkehrsverbund Berlin-Brandenburg, CC BY 4.0.',
  options: OPTIONS,
  optionsFor,
  places,
  pick,
  create,
  zone: ZONE,
};
