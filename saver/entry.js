// The screen savers' side of the sign: everything a native host asks the shared code for.
// Bundled into one script by tools/bundle.mjs and run in an embedded JavaScript engine
// (JavaScriptCore on macOS, Jint on Windows), so no browser APIs.

import { Framebuffer } from '../src/framebuffer.js';
import { brightnessFrom, drawScreen, palette as paletteFor, PANEL, STRINGS } from '../src/screens.js';
import { hoursFor } from '../src/service.js';
import { TrainSim } from '../src/sim.js';
import { fixedState, viewAt } from '../src/view.js';
import { LINES } from '../src/stations.js';
import { ledColor } from '../src/line-colors.js';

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
 * options: {
 *   line, station,
 *   headway: seconds between trains, or 'auto' (default) for the usual figure at each time of day,
 *   dwell: seconds at the platform (8),
 *   hours: false for trains round the clock; otherwise the sign follows the metro's first and
 *          last trains for the platform,
 *   brightness: of the lit LEDs, in percent (default 100),
 *   languages: 'ru,en' (default) | 'ru' | 'en',
 *   arrival: 'message' (default) | 'blank', as on the real sign,
 *   cars: true to show the car-load row,
 *   fixed: freezes the sign for testing: 'MM:SS', 'none' for the arrival screen, or 'closed'
 *          for the hours with no trains
 * }
 * Returns { line, station, color, palette }: what was chosen, and the colour of every palette
 * index in the frames ('' for index 0, off).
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
    languages: languagesFrom(options.languages),
    period: 6,
    timeZone: 'Europe/Moscow',
    arrival: options.arrival === 'blank' ? 'blank' : 'message',
    cars: options.cars === true || options.cars === 'true' || options.cars === 1,
  };
  const everyHour = options.hours === false || options.hours === 'false' || options.hours === 0;
  sim = new TrainSim({
    headway: Number(options.headway) > 0 ? Number(options.headway) : 'auto',
    dwell: Number(options.dwell) || 8,
    hours: everyHour ? null : hoursFor(LINES, line.id, station[0]),
  });
  const frozen = typeof options.fixed === 'string' && (options.fixed === 'none' || options.fixed === 'closed' || options.fixed.includes(':'));
  fixed = frozen ? fixedState(options.fixed) : null;
  const colors = paletteFor(textColor, config.lineColor, brightnessFrom(options.brightness)).map((c) => c ?? '');
  return { line: config.line, station: config.names.ru, color: config.lineColor, palette: colors };
}

function languagesFrom(value) {
  const list = String(value ?? '').split(',').map((s) => s.trim()).filter((s) => s in STRINGS);
  return list.length ? list : ['ru', 'en'];
}

/**
 * The LED matrix at time nowMs (epoch milliseconds).
 * date and time ('dd.MM.yyyy', 'HH:mm') are optional: a host whose engine has no time zone
 * support passes the Moscow date and time itself.
 * Returns { data, sliding }: data is a Uint8Array of width × height palette indices (0 off;
 * the rest as in configure()'s palette); sliding says the train strip is moving, so ask again soon.
 */
export function frame(nowMs, date, time) {
  if (!config) configure();
  const shown = date && time ? { ...config, clock: { date, time } } : config;
  const { view, sliding } = viewAt(nowMs, shown, fixed ?? sim.state(nowMs));
  drawScreen(fb, view);
  return { data: fb.data, sliding };
}
