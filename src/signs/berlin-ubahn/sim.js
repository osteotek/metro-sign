// Simulated trains for a U-Bahn platform: every destination served from it, as far apart as
// VBB's timetable has its trains at that time on that kind of day; none while the U-Bahn is
// shut on weeknights, and through the night on Fridays and Saturdays.

import { timetableServices, timetableSim } from '../../core/timetable.js';
import { BAND_HOURS, DESTINATIONS, HEADWAYS, SCHEDULE } from './schedule.js';

export const ZONE = 'Europe/Berlin';
const TABLE = { destinations: DESTINATIONS, headways: HEADWAYS, bandHours: BAND_HOURS, zone: ZONE };

/** The key of a platform's entry in the timetable figures: 'U5/100003/2'. */
export const platformKey = (line, code, track) => `${line}/${code}/${track}`;

/** The services of a platform, busiest first: [{ train: { destination }, headwayAt }]. */
export const servicesFor = (line, code, track) => timetableServices(SCHEDULE[platformKey(line, code, track)], TABLE);

/** A simulator for that platform. random: () => [0, 1). */
export const simFor = (line, code, track, random = Math.random) => timetableSim(SCHEDULE[platformKey(line, code, track)], TABLE, random);
