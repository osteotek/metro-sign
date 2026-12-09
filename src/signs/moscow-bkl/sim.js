// What the sign shows over time: a simulated train schedule, the RU/EN alternation and the clock.
//
// Observed on the real sign: the countdown ticks once a second; when it reaches zero the digits
// disappear while the train is at the platform; a few seconds later a countdown to the next
// train appears. The two languages alternate as a hard cut on a second boundary.
// (This page fills that pause with an arrival screen of its own; see screens.js.)

import { knownZone, localParts } from '../../core/clock.js';
import { headwayAt, moscowTime, serviceDay } from './service.js';

// Before the first train of the day the sign says when it is due; this long before it, in
// seconds, the usual countdown takes over.
const FIRST_TRAIN_LEAD = 600;

export class TrainSim {
  /**
   * headway: seconds between trains, or 'auto' for the usual figure at each time of day;
   * dwell: seconds a train stays at the platform; jitter: fraction by which each headway varies;
   * random: () => [0, 1);
   * hours: the platform's first and last trains (see hours.js), or null for trains round the clock.
   */
  constructor({ headway = 180, dwell = 8, jitter = 0.1, random = Math.random, hours = null } = {}) {
    this.dwell = dwell;
    this.headway = this.cleanHeadway(headway);
    this.jitter = jitter;
    this.random = random;
    this.hours = hours;
    this.arrival = null; // epoch second at which the next (or current) train arrives
    this.firstTrain = false; // that train is the first of its day
    this.cars = this.makeCars(); // how full each car of that train is
  }

  cleanHeadway(headway) {
    return headway === 'auto' ? 'auto' : Math.max(this.dwell + 5, Number(headway) || 180);
  }

  /** Seconds between trains around the epoch second `at`. */
  headwayAround(at) {
    return this.headway === 'auto' ? headwayAt(at) : this.headway;
  }

  /** Changes the time between trains; a countdown longer than the new headway is cut to it. */
  setHeadway(headway, nowMs) {
    this.headway = this.cleanHeadway(headway);
    const now = Math.floor(nowMs / 1000);
    const limit = this.headwayAround(now);
    if (this.arrival !== null && !this.firstTrain && this.arrival - now > limit) this.arrival = now + limit;
  }

  /** Changes the platform's first and last trains (null: trains round the clock) and starts afresh. */
  setHours(hours) {
    this.hours = hours;
    this.arrival = null;
  }

  /** A plausible train: eight cars around one level of crowding, the end cars a little emptier. */
  makeCars() {
    const levels = ['low', 'medium', 'mediumHigh', 'high'];
    const roll = this.random();
    const base = roll < 0.45 ? 0 : roll < 0.8 ? 1 : roll < 0.95 ? 2 : 3;
    return Array.from({ length: 8 }, (_, i) => {
      const wobble = this.random() < 0.3 ? (this.random() < 0.5 ? -1 : 1) : 0;
      const ends = i === 0 || i === 7 ? -1 : 0;
      return levels[Math.min(3, Math.max(0, base + wobble + ends))];
    });
  }

  nextHeadway(at) {
    return Math.round(this.headwayAround(at) * (1 + (this.random() * 2 - 1) * this.jitter));
  }

  /** Picks the next arrival from scratch, as if the sign had just been switched on at `now`. */
  seed(now) {
    const soon = now + Math.round(this.headwayAround(now) * (0.25 + this.random() * 0.75));
    if (!this.hours) return this.setArrival(soon, false);
    const day = serviceDay(now, this.hours);
    if (now < day.first) return this.setArrival(day.first, true);
    if (now >= day.last) return this.setArrival(day.next, true);
    return this.setArrival(Math.min(soon, day.last), false);
  }

  /** Moves on from the train that has just left to the one after it. */
  advance() {
    const from = this.arrival;
    const next = from + this.nextHeadway(from);
    this.cars = this.makeCars(); // a new train
    if (!this.hours) return this.setArrival(next, false);
    const day = serviceDay(from, this.hours);
    if (next <= day.last) return this.setArrival(next, false);
    // The last train of the day comes at its published time; after it, the next day's first.
    if (day.last - from >= 60) return this.setArrival(day.last, false);
    return this.setArrival(day.next, true);
  }

  setArrival(arrival, firstTrain) {
    this.arrival = arrival;
    this.firstTrain = firstTrain;
  }

  /** Whole seconds until the next train, or null while a train is at the platform or none run. */
  remaining(nowMs) {
    return this.state(nowMs).remaining;
  }

  /**
   * { remaining, cars } while counting down. While a train is at the platform remaining is null
   * and sinceArrival / untilDeparture give the milliseconds into and left of its stop.
   * Between the last train and shortly before the first, remaining is null and closed is the
   * first train's time, 'HH:MM'.
   * cars is how full each car of the train is: 'low' | 'medium' | 'mediumHigh' | 'high'.
   */
  state(nowMs) {
    const now = Math.floor(nowMs / 1000);
    // Start afresh at the beginning, and after a long gap (the computer slept) rather than replay it.
    if (this.arrival === null || now - this.arrival > 3600) this.seed(now);
    while (now >= this.arrival + this.dwell) this.advance();
    const left = this.arrival - now;
    if (this.firstTrain && left > FIRST_TRAIN_LEAD) return { remaining: null, closed: moscowTime(this.arrival) };
    if (left > 0) return { remaining: left, cars: this.cars };
    const sinceArrival = nowMs - this.arrival * 1000;
    return { remaining: null, sinceArrival, untilDeparture: this.dwell * 1000 - sinceArrival, cars: this.cars };
  }
}

/** Which language is on screen: each one holds for `period` seconds, switching on a second boundary. */
export function languageAt(nowMs, languages, period = 6) {
  return languages[Math.floor(nowMs / 1000 / period) % languages.length];
}

/** The sign's clock: { date: 'dd.MM.yyyy', time: 'HH:mm' } in the given time zone. */
export function clockAt(nowMs, timeZone = 'Europe/Moscow') {
  const pad = (n) => String(n).padStart(2, '0');
  if (knownZone(timeZone)) {
    // By arithmetic: it needs no time zone data, which the screen savers' engines lack.
    const t = localParts(nowMs / 1000, timeZone);
    return { date: `${pad(t.day)}.${pad(t.month)}.${t.year}`, time: `${pad(t.hour)}:${pad(t.minute)}` };
  }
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
