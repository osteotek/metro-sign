// What the sign shows over time: a simulated train schedule, the RU/EN alternation and the clock.
//
// Observed on the real sign: the countdown ticks once a second; when it reaches zero the digits
// disappear while the train is at the platform; a few seconds later a countdown to the next
// train appears. The two languages alternate as a hard cut on a second boundary.
// (This page fills that pause with an arrival screen of its own; see screens.js.)

export class TrainSim {
  /**
   * headway: seconds between trains; dwell: seconds a train stays at the platform;
   * jitter: fraction by which each headway varies; random: () => [0, 1).
   */
  constructor({ headway = 180, dwell = 8, jitter = 0.1, random = Math.random } = {}) {
    this.headway = Math.max(dwell + 5, headway);
    this.dwell = dwell;
    this.jitter = jitter;
    this.random = random;
    this.arrival = null; // epoch second at which the next (or current) train arrives
    this.previous = null; // epoch second at which the train before that arrived
  }

  nextHeadway() {
    return Math.round(this.headway * (1 + (this.random() * 2 - 1) * this.jitter));
  }

  /**
   * Moves the next arrival to the time a live feed reports (epoch seconds). Returns whether it
   * was applied. Ignored while a train is at the platform, so the arrival screen is not cut
   * short, and for a minute after one left if the feed still says "arriving now": that is the
   * same train standing at the platform, not a new one.
   */
  correct(arrivalSec, nowMs) {
    const now = Math.floor(nowMs / 1000);
    this.state(nowMs);
    if (now >= this.arrival) return false; // state() has already moved on from any finished stop
    if (arrivalSec <= now + 1 && this.previous !== null && now - this.previous < 60) return false;
    this.arrival = Math.max(Math.round(arrivalSec), now);
    return true;
  }

  /** Whole seconds until the next train, or null while a train is at the platform. */
  remaining(nowMs) {
    return this.state(nowMs).remaining;
  }

  /**
   * { remaining } while counting down. While a train is at the platform remaining is null and
   * sinceArrival / untilDeparture give the milliseconds into and left of its stop.
   */
  state(nowMs) {
    const now = Math.floor(nowMs / 1000);
    if (this.arrival === null) this.arrival = now + Math.round(this.headway * (0.25 + this.random() * 0.75));
    while (now >= this.arrival + this.dwell) {
      this.previous = this.arrival;
      this.arrival += this.nextHeadway();
    }
    const left = this.arrival - now;
    if (left > 0) return { remaining: left };
    const sinceArrival = nowMs - this.arrival * 1000;
    return { remaining: null, sinceArrival, untilDeparture: this.dwell * 1000 - sinceArrival };
  }
}

/** Which language is on screen: each one holds for `period` seconds, switching on a second boundary. */
export function languageAt(nowMs, languages, period = 6) {
  return languages[Math.floor(nowMs / 1000 / period) % languages.length];
}

/** The sign's clock: { date: 'dd.MM.yyyy', time: 'HH:mm' } in the given time zone. */
export function clockAt(nowMs, timeZone = 'Europe/Moscow') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));
  const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${p.day}.${p.month}.${p.year}`, time: `${p.hour}:${p.minute}` };
}
