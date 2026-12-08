// The screen savers' side of the sign: everything a native host asks the shared code for.
// Bundled into one script by tools/bundle.mjs and run in an embedded JavaScript engine
// (JavaScriptCore on macOS, Jint on Windows), so no browser APIs.

import { Framebuffer } from '../src/framebuffer.js';
import { drawScreen, PANEL } from '../src/screens.js';
import { TrainSim } from '../src/sim.js';
import { viewAt } from '../src/view.js';
import { LINES } from '../src/stations.js';
import { ledColor } from '../src/picker.js';

const DEFAULT_LINE = '11';
const DEFAULT_STATION = 'Народное Ополчение';

export const width = PANEL.width;
export const height = PANEL.height;
export const textColor = '#F2F6FF';

const fb = new Framebuffer(PANEL.width, PANEL.height);
let config = null;
let sim = null;
let fixed = null;

/** Lines and their stations (Russian names), for the options sheet. */
export function lines() {
  return LINES.map((line) => ({ id: line.id, name: line.name, stations: line.stations.map(([ru]) => ru) }));
}

/**
 * Chooses what the sign shows. Unknown lines or stations fall back to the default.
 * options: { line, station, headway, dwell, fixed } where fixed freezes the countdown for
 * testing: 'MM:SS', or 'none' for the arrival screen.
 * Returns { line, station, color }: what was actually chosen.
 */
export function configure(options = {}) {
  let line = LINES.find((l) => l.id === options.line);
  let station = line?.stations.find(([ru]) => ru === options.station);
  if (!station) {
    line = LINES.find((l) => l.id === DEFAULT_LINE);
    station = line.stations.find(([ru]) => ru === DEFAULT_STATION);
  }
  config = {
    names: { ru: station[0], en: station[1] },
    line: line.id,
    lineColor: ledColor(line),
    languages: ['ru', 'en'],
    period: 6,
    timeZone: 'Europe/Moscow',
    arrival: 'message',
  };
  sim = new TrainSim({ headway: Number(options.headway) || 180, dwell: Number(options.dwell) || 8 });
  fixed = null;
  if (options.fixed === 'none') fixed = { remaining: null };
  else if (typeof options.fixed === 'string' && options.fixed.includes(':')) {
    const [m, s] = options.fixed.split(':').map(Number);
    fixed = { remaining: (m || 0) * 60 + (s || 0) };
  }
  return { line: config.line, station: config.names.ru, color: config.lineColor };
}

/**
 * The LED matrix at time nowMs (epoch milliseconds).
 * date and time ('dd.MM.yyyy', 'HH:mm') are optional: a host whose engine has no time zone
 * support passes the Moscow date and time itself.
 * Returns { data, sliding }: data is a Uint8Array of width × height palette indices
 * (0 off, 1 text, 2 line colour); sliding says the train strip is moving, so ask again soon.
 */
export function frame(nowMs, date, time) {
  if (!config) configure();
  const shown = date && time ? { ...config, clock: { date, time } } : config;
  const { view, sliding } = viewAt(nowMs, shown, fixed ?? sim.state(nowMs));
  drawScreen(fb, view);
  return { data: fb.data, sliding };
}
