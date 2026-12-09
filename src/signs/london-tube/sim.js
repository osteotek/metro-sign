// Simulated trains for an Underground platform: every destination served from it, as far apart
// as TfL's timetable has its trains at that time on that kind of day, and none between the
// last train of the night and the first of the morning.

import { ArrivalSim } from '../../core/arrival-sim.js';
import { localParts } from '../../core/clock.js';
import { BAND_HOURS, DESTINATIONS, HEADWAYS, SCHEDULE } from './schedule.js';

export const ZONE = 'Europe/London';
const DAY = 24 * 60; // minutes
const LOOK = 15 * 60; // a platform that is closed is looked at again every quarter of an hour ahead

// A timetable's kinds of day, in the order of a service's figures: Monday to Thursday, Friday, Saturday, Sunday.
const kindOf = (weekday) => (weekday === 0 ? 3 : weekday === 6 ? 2 : weekday === 5 ? 1 : 0);

/** The key of a platform's entry in the timetable figures: 'central/MED/o'. */
export const platformKey = (line, code, direction) => `${line}/${code}/${direction[0]}`;

/** Whether any train is timetabled from there in that direction. */
export const hasService = (line, code, direction) => platformKey(line, code, direction) in SCHEDULE;

/** [first, last] train of each kind of day, in minutes from midnight (past 1440 after it); null where none run. */
function hoursOf(entry) {
  return entry[0].split(' ').map((text) => (text === '-' ? null : text.split('-').map(Number)));
}

/**
 * Minutes between a service's trains at an epoch second; 0 when it is not running. A timetable's
 * day runs on past midnight, so the small hours belong to the day before as well: both are asked.
 */
function headwayAt(service, hours, sec) {
  const t = localParts(sec, ZONE);
  const minute = t.hour * 60 + t.minute;
  const from = (kind, at) => {
    const open = hours[kind];
    if (!open || at < open[0] || at > open[1]) return 0;
    const figures = service[1 + kind] || service[1]; // a Friday left empty is like the other weekdays
    return HEADWAYS[parseInt(figures[Math.floor(at / 60 / BAND_HOURS)] ?? '0', 36)] ?? 0;
  };
  const today = from(kindOf(t.weekday), minute);
  const before = from(kindOf((t.weekday + 6) % 7), minute + DAY);
  return today && before ? 1 / (1 / today + 1 / before) : today || before;
}

/** The services of a platform, for the shared simulator, busiest first: [{ train: { destination }, headwayAt }]. */
export function servicesFor(line, code, direction) {
  const entry = SCHEDULE[platformKey(line, code, direction)];
  if (!entry) return [];
  const hours = hoursOf(entry);
  return entry.slice(1).map((service) => ({
    train: { destination: DESTINATIONS[service[0]] },
    headwayAt: (sec) => headwayAt(service, hours, sec),
  }));
}

/** A simulator for that platform. random: () => [0, 1). */
export function simFor(line, code, direction, random = Math.random) {
  return new ArrivalSim({ services: servicesFor(line, code, direction), zone: ZONE, bandSeconds: LOOK, bands: (30 * 3600) / LOOK, random });
}
