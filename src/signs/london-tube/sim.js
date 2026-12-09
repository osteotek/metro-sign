// Simulated trains for an Underground platform: every destination served from it, as far apart
// as TfL's timetable has its trains at that time on that kind of day, and none between the
// last train of the night and the first of the morning.

import { timetableServices, timetableSim } from '../../core/timetable.js';
import { BAND_HOURS, DESTINATIONS, HEADWAYS, SCHEDULE } from './schedule.js';

export const ZONE = 'Europe/London';
const TABLE = { destinations: DESTINATIONS, headways: HEADWAYS, bandHours: BAND_HOURS, zone: ZONE };

/** The key of a platform's entry in the timetable figures: 'central/MED/o'. */
export const platformKey = (line, code, direction) => `${line}/${code}/${direction[0]}`;

/** Whether any train is timetabled from there in that direction. */
export const hasService = (line, code, direction) => platformKey(line, code, direction) in SCHEDULE;

/** The services of a platform, for the shared simulator, busiest first: [{ train: { destination }, headwayAt }]. */
export const servicesFor = (line, code, direction) => timetableServices(SCHEDULE[platformKey(line, code, direction)], TABLE);

/** A simulator for that platform. random: () => [0, 1). */
export const simFor = (line, code, direction, random = Math.random) => timetableSim(SCHEDULE[platformKey(line, code, direction)], TABLE, random);
