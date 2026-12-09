// Simulated trains for a New York platform: every service that calls there, as far apart as
// the MTA's schedule has it at that time of day and day of the week.

import { localParts } from '../../core/clock.js';
import { BAND_HOURS, SCHEDULE } from './schedule.js';
import { STOPS } from './stations.js';

export const ZONE = 'America/New_York';
export const DWELL = 25; // seconds a train stands at the platform
const HORIZON = 45 * 60; // how far ahead trains are worked out, in seconds
const BANDS = 24 / BAND_HOURS;

/** Minutes between a service's trains at an epoch second (0: it is not running then). */
function headwayAt(service, sec) {
  const t = localParts(sec, ZONE);
  const day = t.weekday === 0 ? 4 : t.weekday === 6 ? 3 : 2; // the service's Sunday, Saturday or weekday figures
  return Number(service[day].split(' ')[Math.floor(t.hour / BAND_HOURS)]);
}

export class ArrivalSim {
  /** platforms: stop ids with their direction, e.g. ['635N'] or ['635N', '635S']; random: () => [0, 1). */
  constructor({ platforms, random = Math.random }) {
    this.random = random;
    this.services = platforms.flatMap((platform) =>
      (SCHEDULE[platform] ?? []).map((service) => ({
        service,
        route: service[0],
        destination: STOPS[service[1]] ?? service[1],
        direction: platform.slice(-1),
        due: [], // epoch seconds of its coming trains, in order
      })),
    );
    this.last = null;
  }

  /** The gap after a train due at `at`, in seconds; where the service is not running, until it next is. */
  gap(entry, at) {
    for (let band = 0; band <= BANDS; band++) {
      const minutes = headwayAt(entry.service, at + band * BAND_HOURS * 3600);
      if (!minutes) continue;
      const jitter = 1 + (this.random() * 2 - 1) * 0.15;
      if (band === 0) return Math.max(60, Math.round(minutes * 60 * jitter));
      // Not running now: its first train comes some way into the band in which it starts again.
      const t = localParts(at, ZONE);
      const intoBand = (t.hour % BAND_HOURS) * 3600 + t.minute * 60 + t.second;
      return band * BAND_HOURS * 3600 - intoBand + Math.round(this.random() * minutes * 60);
    }
    return Infinity; // never runs on this kind of day
  }

  /**
   * The coming trains at nowMs, soonest first: [{ route, destination, direction, seconds }].
   * A train stays on the list, at zero, while it stands at the platform.
   */
  trains(nowMs) {
    const now = Math.floor(nowMs / 1000);
    // Start afresh at the beginning, and after a long gap (the computer slept) or a clock set back.
    if (this.last === null || now - this.last > 1800 || now < this.last) {
      for (const entry of this.services) {
        entry.due = [];
        const first = this.gap(entry, now);
        // Somewhere inside its first interval, as if the sign had just been switched on.
        if (Number.isFinite(first)) entry.due.push(now + (headwayAt(entry.service, now) ? Math.round(first * this.random()) : first));
      }
    }
    this.last = now;
    const list = [];
    for (const entry of this.services) {
      while (entry.due.length && entry.due[0] + DWELL <= now) entry.due.shift();
      if (!entry.due.length) {
        const next = this.gap(entry, now);
        if (Number.isFinite(next)) entry.due.push(now + next);
      }
      while (entry.due.length && entry.due[entry.due.length - 1] < now + HORIZON) {
        const lastDue = entry.due[entry.due.length - 1];
        const next = this.gap(entry, lastDue);
        if (!Number.isFinite(next)) break;
        entry.due.push(lastDue + next);
      }
      for (const due of entry.due) {
        if (due < now + HORIZON) list.push({ route: entry.route, destination: entry.destination, direction: entry.direction, seconds: Math.max(0, due - now) });
      }
    }
    return list.sort((a, b) => a.seconds - b.seconds);
  }
}
