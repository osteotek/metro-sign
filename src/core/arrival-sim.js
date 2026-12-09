// Simulated trains for a platform served by several services, each with its own interval
// between trains that changes through the day. A sign gives it its services and says, for any
// moment, how far apart a service's trains are then; the New York and London signs do.

import { localParts } from './clock.js';

export const DWELL = 25; // seconds a train stands at the platform
const HORIZON = 45 * 60; // how far ahead trains are worked out, in seconds

export class ArrivalSim {
  /**
   * services: [{ train, headwayAt(sec) }] — train: what the sign shows of it ({ route,
   *           destination, … }); headwayAt: minutes between its trains at an epoch second, 0
   *           when it is not running;
   * zone: the city's time zone (see clock.js);
   * bandSeconds, bands: a service that is not running is looked for again at the start of each
   *           of the next `bands` stretches of `bandSeconds`, counted from local midnight;
   * random: () => [0, 1).
   */
  constructor({ services, zone, bandSeconds, bands, random = Math.random }) {
    this.random = random;
    this.zone = zone;
    this.bandSeconds = bandSeconds;
    this.bands = bands;
    // due: epoch seconds of the service's coming trains, in order
    this.services = services.map((service) => ({ ...service, due: [] }));
    this.last = null;
  }

  /** The gap after a train due at `at`, in seconds; where the service is not running, until it next is. */
  gap(entry, at) {
    for (let band = 0; band <= this.bands; band++) {
      const minutes = entry.headwayAt(at + band * this.bandSeconds);
      if (!minutes) continue;
      const jitter = 1 + (this.random() * 2 - 1) * 0.15;
      if (band === 0) return Math.max(60, Math.round(minutes * 60 * jitter));
      // Not running now: its first train comes some way into the band in which it starts again.
      const t = localParts(at, this.zone);
      const intoBand = (t.hour * 3600 + t.minute * 60 + t.second) % this.bandSeconds;
      return band * this.bandSeconds - intoBand + Math.round(this.random() * minutes * 60);
    }
    return Infinity; // never runs on this kind of day
  }

  /**
   * The coming trains at nowMs, soonest first: each service's `train` with `seconds` until it
   * arrives. A train stays on the list, at zero, while it stands at the platform.
   */
  trains(nowMs) {
    const now = Math.floor(nowMs / 1000);
    // Start afresh at the beginning, and after a long gap (the computer slept) or a clock set back.
    if (this.last === null || now - this.last > 1800 || now < this.last) {
      for (const entry of this.services) {
        entry.due = [];
        const first = this.gap(entry, now);
        // Somewhere inside its first interval, as if the sign had just been switched on.
        if (Number.isFinite(first)) entry.due.push(now + (entry.headwayAt(now) ? Math.round(first * this.random()) : first));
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
        if (due < now + HORIZON) list.push({ ...entry.train, seconds: Math.max(0, due - now) });
      }
    }
    return list.sort((a, b) => a.seconds - b.seconds);
  }
}
