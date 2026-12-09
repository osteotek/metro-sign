// The New York City Subway's LED countdown clocks (the Siemens signs on the numbered lines, and
// the L line's own), as a sign module. See src/signs/index.js for the shape every module has.

import { localParts } from '../../core/clock.js';
import { BRIGHTNESS_OPTION, brightnessFrom } from '../../core/color.js';
import { feedsFor, readFeeds } from './feed.js';
import { Framebuffer } from '../../core/framebuffer.js';
import { optionValues } from '../../core/options.js';
import { BOARD, BULLET, COLOR, PLATFORM, bulletColor, describe, drawBullet, drawScreen, palette } from './screens.js';
import { SCHEDULE } from './schedule.js';
import { ArrivalSim, ZONE } from './sim.js';
import { LINES, STOPS } from './stations.js';

const DEFAULT_LINE = '6';
const DEFAULT_STATION = 'Bleecker St';
const TURN_SECONDS = 4; // how long each following train stays on the second row (timed on video), and the arriving message on the sign
// The MTA's terms ask that its data be marked once it is more than a minute behind. The sign
// has nowhere to say so, so it shows the MTA's trains only while they are fresher than that.
const LIVE_FOR = 60; // seconds after the MTA made its feed

// The housing in LED pitches for a panel of the given size: a black box with a deep bezel and
// slightly rounded corners, hung from the ceiling on two poles.
function housingFor(panel) {
  const bezel = { x: 8, y: 7 };
  const poles = 24; // the part of the two poles that shows above the box
  const width = panel.width + 2 * bezel.x;
  const height = panel.height + 2 * bezel.y;
  const k = width / 192; // the reflections were drawn for the platform sign and stretch with the box
  const h = height / 46;
  const scale = (points) => points.map(([x, y]) => [Math.round(x * k), Math.round(y * h)]);
  return {
    width,
    height: height + poles,
    panel: { x: bezel.x, y: poles + bezel.y },
    front: { x: 0, y: poles, width, height, radius: 7 },
    box: null,
    mount: { kind: 'poles', x: [Math.round(width * 0.22), Math.round(width * 0.78)], width: 6 },
    marks: null,
    reflection: {
      ceiling: scale([[0, 0], [192, 0], [192, 13], [140, 20], [80, 17], [0, 23]]),
      seams: [[62, 0, 55, 18], [120, 0, 112, 19], [166, 0, 162, 17]].map(([a, b, c, d]) => [Math.round(a * k), Math.round(b * h), Math.round(c * k), Math.round(d * h)]),
      glint: scale([[100, 0], [114, 0], [98, 46], [84, 46]]),
    },
    // Bigger, rounder LEDs than Moscow's, with the dark mesh between them plain to see.
    led: { gap: 0.3, corner: 0.5, unlit: '#1B1D18', unlitAlpha: 0.6, back: '#050505', module: [16, 16] },
  };
}

const OPTIONS = [
  { key: 'direction', kind: 'choice', label: 'Trains', default: 'N', choices: [['N', 'Uptown (northbound)'], ['S', 'Downtown (southbound)']] },
  { key: 'layout', kind: 'choice', label: 'Layout', default: 'platform', choices: [['platform', 'Platform sign, two rows'], ['board', 'Fare-control board, four rows']] },
  { key: 'arriving', kind: 'check', label: 'Show “train arriving” as a train comes in', default: '0' },
  { ...BRIGHTNESS_OPTION, parse: (value) => (Number(value) > 0 ? String(Math.round(brightnessFrom(value) * 100)) : null) },
];

function places() {
  return LINES.map((line) => ({ id: line.id, name: line.name, color: line.color, stations: line.stations.map(([, name]) => ({ name })) }));
}

function pick(groupId, stationName) {
  const line = LINES.find((l) => l.id === groupId);
  return line?.stations.some(([, name]) => name === stationName) ? { line: line.id, station: stationName } : null;
}

/** The line and station asked for (the station by name or by stop id), or the default pair. */
function stationFrom(raw) {
  const find = (line) => line?.stations.find(([id, name]) => name === raw.station || id === raw.station);
  let line = LINES.find((l) => l.id === String(raw.line ?? ''));
  let station = find(line);
  if (!station && raw.station !== undefined) {
    line = LINES.find(find); // a station given without its line, or with the wrong one
    station = find(line);
  }
  if (!station) {
    line = LINES.find((l) => l.id === DEFAULT_LINE);
    station = line.stations.find(([, name]) => name === DEFAULT_STATION);
  }
  return { line, id: station[0], name: station[1] };
}

/** The trains a frozen sign shows: the platform's own services, the first due in `first` seconds. */
function fixedTrains(platforms, first) {
  // Its busiest services first, as they are on a weekday afternoon.
  const midday = (service) => Number(service[2].split(' ')[4]) || 999;
  const all = new ArrivalSim({ platforms, random: () => 0.5 }).services
    .sort((a, b) => midday(a.service) - midday(b.service))
    .map((s) => ({ route: s.route, destination: s.destination, direction: s.direction }));
  if (!all.length) return [];
  const gaps = [0, 180, 420, 660, 840, 1080, 1320];
  return gaps.map((gap, i) => ({ ...all[i % all.length], seconds: first + gap }));
}

/** The bullet as rows of cells (0 outside, 1 lit, 2 the dark figure), for the page's tab icon. */
function bulletCells(route) {
  const fb = new Framebuffer(BULLET, BULLET);
  const whole = new Framebuffer(BULLET, BULLET);
  whole.fillDisc(0, 0, BULLET, 1);
  drawBullet(fb, 0, 0, route, 1);
  const rows = [];
  for (let y = 0; y < BULLET; y++) {
    const row = [];
    for (let x = 0; x < BULLET; x++) row.push(whole.get(x, y) ? (fb.get(x, y) ? 1 : 2) : 0);
    rows.push(row);
  }
  return rows;
}

/**
 * A sign showing what `raw` asks for: { line, station } (the station by name), the options
 * above, and for testing:
 *   fixed: 'MM:SS' freezes the next train that far away, 'none' has it at the platform, and
 *          'closed' shows the idle screen (the date and time, as when there are no trains).
 */
function create(raw = {}) {
  let values = null;
  let station = null;
  let platforms = [];
  let panel = PLATFORM;
  let housing = null;
  let colors = [];
  let fixed = null;
  let sim = null;
  let live = null; // { trains: [{ route, destination, direction, due }], at } from the MTA's feed, made at `at` (epoch seconds)

  function apply(next) {
    raw = next;
    const before = platforms.join();
    values = optionValues(OPTIONS, raw);
    station = stationFrom(raw);
    // A platform sign serves one direction; the board at fare control lists both. At the end of
    // a line trains leave one way only, and the sign is for that way whichever was asked for.
    const other = values.direction === 'N' ? 'S' : 'N';
    const direction = SCHEDULE[`${station.id}${values.direction}`] || !SCHEDULE[`${station.id}${other}`] ? values.direction : other;
    platforms = values.layout === 'board' ? [`${station.id}N`, `${station.id}S`] : [`${station.id}${direction}`];
    const size = values.layout === 'board' ? BOARD : PLATFORM;
    if (size !== panel || !housing) housing = housingFor(size);
    panel = size;
    colors = palette(brightnessFrom(values.brightness));
    const text = typeof raw.fixed === 'string' ? raw.fixed : '';
    fixed = null;
    if (text === 'closed') fixed = [];
    else if (text === 'none') fixed = fixedTrains(platforms, 0);
    else if (text.includes(':')) fixed = fixedTrains(platforms, Number(text.split(':')[0]) * 60 + Number(text.split(':')[1]));
    if (platforms.join() !== before) {
      sim = new ArrivalSim({ platforms });
      live = null;
    }
  }
  apply(raw);

  function trainsAt(nowMs) {
    if (fixed) return fixed;
    const now = Math.floor(nowMs / 1000);
    if (live && now - live.at <= LIVE_FOR) {
      return live.trains
        .filter((t) => t.due > now - 30)
        .map((t) => ({ route: t.route, destination: STOPS[t.destination] ?? t.destination, direction: t.direction, seconds: Math.max(0, t.due - now) }));
    }
    return sim.trains(nowMs);
  }

  return {
    get panel() {
      return panel;
    },
    get housing() {
      return housing;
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
      return { cells: bulletCells(station.line.id), color: colors[bulletColor(station.line.id)] };
    },
    get palette() {
      return colors;
    },
    /** The platforms this sign lists, as the MTA's feed names them: ['635N'], or both directions. */
    get platforms() {
      return platforms;
    },
    get frozen() {
      return fixed !== null;
    },
    /** The MTA's arrivals for the platforms, from feed.js's arrivalsAt(), out of a feed made at `at` (epoch seconds); null to forget them. */
    setTrains(trains, at) {
      live = trains ? { trains, at } : null;
    },
    /** The addresses to fetch for live arrivals: what a screen saver's host asks for, every `liveInterval` seconds. */
    get liveFeeds() {
      return feedsFor(platforms);
    },
    liveInterval: 30,
    /** What was fetched from liveFeeds, in the same order, as Uint8Arrays; nowMs is when. Throws if it cannot be read. */
    takeFeeds(buffers, nowMs) {
      const { trains, made } = readFeeds(buffers, platforms, Math.floor(nowMs / 1000));
      live = { trains, at: made };
    },
    /** Whether the trains on show are the MTA's. */
    isLive(nowMs) {
      return !fixed && live !== null && Math.floor(nowMs / 1000) - live.at <= LIVE_FOR;
    },
    frame(fb, nowMs) {
      const view = {
        // The L line's platforms had a sign of their own.
        layout: values.layout === 'platform' && station.line.id === 'L' ? 'canarsie' : values.layout,
        trains: trainsAt(nowMs),
        turn: Math.floor(nowMs / 1000 / TURN_SECONDS),
        // The message takes turns with the rows, so the times stay in sight.
        message: values.arriving === '1' && Math.floor(nowMs / 1000 / TURN_SECONDS) % 2 === 0,
        clock: localParts(nowMs / 1000, ZONE),
      };
      drawScreen(fb, view);
      return { sliding: false, text: describe(view), lang: 'en' };
    },
  };
}

export const nyc = {
  id: 'nyc',
  name: 'New York City Subway: countdown clock',
  groupLabel: 'Line',
  // What the page's live setting is called here: simulated trains unless it is switched on.
  // savers: a screen saver can show it too, by fetching the sign's liveFeeds itself.
  live: { label: 'Arrivals', simulated: 'Simulated, from the timetable', live: 'Live, from the MTA', savers: true },
  placeParams: ['line', 'station'],
  placeAnchor: 'station',
  defaultPlace: { group: DEFAULT_LINE, station: DEFAULT_STATION },
  options: OPTIONS,
  places,
  pick,
  create,
};
