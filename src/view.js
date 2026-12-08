// What the sign shows at one instant. No browser APIs here: the page and the macOS screen
// saver both build their screens through this.

import { TRAIN_TRAVEL } from './screens.js';
import { languageAt, clockAt } from './sim.js';

// The train strip on the arrival screen brakes in from the right and pulls away to the left.
export const SLIDE_IN_MS = 1600;
export const SLIDE_OUT_MS = 1300;

/**
 * A frozen train state, for tests and screenshots: 'MM:SS' is a countdown stuck at that value
 * (with a fixed set of car loads), 'none' a train standing at the platform, and 'closed' the
 * hours with no trains, the first one due at 05:43.
 */
export function fixedState(text) {
  if (text === 'none') return { remaining: null };
  if (text === 'closed') return { remaining: null, closed: '05:43' };
  const [m, s] = String(text).split(':').map(Number);
  return { remaining: (m || 0) * 60 + (s || 0), cars: ['low', 'low', 'medium', 'mediumHigh', 'high', 'medium', 'low', 'low'] };
}

/** Columns the train strip is away from its resting place, for a state from TrainSim.state(). */
export function trainOffset(state) {
  if (state.sinceArrival === undefined) return 0;
  if (state.sinceArrival < SLIDE_IN_MS) {
    const t = 1 - state.sinceArrival / SLIDE_IN_MS;
    return Math.round(TRAIN_TRAVEL * t * t * t);
  }
  if (state.untilDeparture < SLIDE_OUT_MS) {
    const t = 1 - state.untilDeparture / SLIDE_OUT_MS;
    return -Math.round(TRAIN_TRAVEL * t * t);
  }
  return 0;
}

/**
 * config: { names: { ru, en }, line, languages, period, timeZone, arrival, cars, clock }
 *         cars: show the car-load row under the countdown
 *         clock is optional: { date, time } to show instead of working it out from `now`, for
 *         hosts whose JavaScript engine cannot do time zones
 * state:  { remaining, cars }, { remaining: null, sinceArrival, untilDeparture } or
 *         { remaining: null, closed } (see TrainSim.state)
 * still:  keep the train strip at rest (reduced motion)
 * Returns { view, sliding }: the argument for drawScreen(), and whether the strip is moving or
 * about to, which calls for redrawing many times a second instead of once.
 */
export function viewAt(now, config, state, still = false) {
  const lang = languageAt(now, config.languages, config.period);
  const clock = config.clock ?? clockAt(now, config.timeZone);
  const animated = config.arrival === 'message' && !still && state.sinceArrival !== undefined;
  const view = {
    lang,
    name: config.names[lang] ?? config.names.ru,
    line: config.line,
    date: clock.date,
    time: clock.time,
    remaining: state.remaining,
    closed: state.closed ?? null,
    arrival: config.arrival,
    trainOffset: animated ? trainOffset(state) : 0,
    cars: config.cars && state.remaining != null ? (state.cars ?? null) : null,
  };
  const sliding = animated && (state.sinceArrival < SLIDE_IN_MS || state.untilDeparture < SLIDE_OUT_MS + 1000);
  return { view, sliding };
}
