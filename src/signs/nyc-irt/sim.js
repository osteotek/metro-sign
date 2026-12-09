// Simulated trains for a New York platform: every service that calls there, as far apart as
// the MTA's schedule has it at that time of day and day of the week.

import { ArrivalSim as Sim } from '../../core/arrival-sim.js';
import { localParts } from '../../core/clock.js';
import { BAND_HOURS, SCHEDULE } from './schedule.js';
import { STOPS } from './stations.js';

export const ZONE = 'America/New_York';
export const DWELL = 25; // seconds a train stands at the platform (the shared simulator's figure)

/** Minutes between a service's trains at an epoch second (0: it is not running then). */
function headwayAt(service, sec) {
  const t = localParts(sec, ZONE);
  const day = t.weekday === 0 ? 4 : t.weekday === 6 ? 3 : 2; // the service's Sunday, Saturday or weekday figures
  return Number(service[day].split(' ')[Math.floor(t.hour / BAND_HOURS)]);
}

export class ArrivalSim extends Sim {
  /** platforms: stop ids with their direction, e.g. ['635N'] or ['635N', '635S']; random: () => [0, 1). */
  constructor({ platforms, random = Math.random }) {
    super({
      zone: ZONE,
      bandSeconds: BAND_HOURS * 3600,
      bands: 24 / BAND_HOURS,
      random,
      services: platforms.flatMap((platform) =>
        (SCHEDULE[platform] ?? []).map((service) => {
          const train = { route: service[0], destination: STOPS[service[1]] ?? service[1], direction: platform.slice(-1) };
          return { service, ...train, train, headwayAt: (sec) => headwayAt(service, sec) };
        }),
      ),
    });
  }
}
