// Trains from timetable figures of the form the London and Berlin signs keep: for a platform,
//
//   [hours, [destination, weekday, Friday, Saturday, Sunday], …]
//
// hours: the first and last train of each of those four kinds of day (weekday: Monday to
// Thursday), in minutes from midnight and past 1440 after it, '-' where none run. Each service
// has a character per band of the day, from midnight to 30:00: the place, as a base-36 digit,
// of the minutes between its trains in the table's list of intervals; 0: none run. An empty
// Friday is the same as the weekday.

import { ArrivalSim } from './arrival-sim.js';
import { localParts } from './clock.js';

const DAY = 24 * 60; // minutes
const LOOK = 15 * 60; // a platform that is closed is looked at again every quarter of an hour ahead

// The kinds of day, in the order of a service's figures.
const kindOf = (weekday) => (weekday === 0 ? 3 : weekday === 6 ? 2 : weekday === 5 ? 1 : 0);

/** [first, last] train of each kind of day; null where none run. */
function hoursOf(entry) {
  return entry[0].split(' ').map((text) => (text === '-' ? null : text.split('-').map(Number)));
}

/**
 * Minutes between a service's trains at an epoch second; 0 when it is not running. A timetable's
 * day runs on past midnight, so the small hours belong to the day before as well: both are asked.
 */
function headwayAt(service, hours, sec, { headways, bandHours, zone }) {
  const t = localParts(sec, zone);
  const minute = t.hour * 60 + t.minute;
  const from = (kind, at) => {
    const open = hours[kind];
    if (!open || at < open[0] || at > open[1]) return 0;
    const figures = service[1 + kind] || service[1]; // a Friday left empty is like the other weekdays
    return headways[parseInt(figures[Math.floor(at / 60 / bandHours)] ?? '0', 36)] ?? 0;
  };
  const today = from(kindOf(t.weekday), minute);
  const before = from(kindOf((t.weekday + 6) % 7), minute + DAY);
  return today && before ? 1 / (1 / today + 1 / before) : today || before;
}

/**
 * A platform's services for the shared simulator, busiest first: [{ train: { destination }, headwayAt }].
 * entry: the platform's figures (undefined: no trains); table: { destinations, headways, bandHours, zone }.
 */
export function timetableServices(entry, table) {
  if (!entry) return [];
  const hours = hoursOf(entry);
  return entry.slice(1).map((service) => ({
    train: { destination: table.destinations[service[0]] },
    headwayAt: (sec) => headwayAt(service, hours, sec, table),
  }));
}

/** A simulator for a platform's figures. random: () => [0, 1). */
export function timetableSim(entry, table, random = Math.random) {
  return new ArrivalSim({ services: timetableServices(entry, table), zone: table.zone, bandSeconds: LOOK, bands: (30 * 3600) / LOOK, random });
}
