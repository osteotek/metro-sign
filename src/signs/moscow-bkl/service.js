// When trains run: the metro's first and last trains for a platform, and how far apart trains
// are at each time of day.
//
// The first and last trains are the metro's own figures (hours.js). The times between trains
// are not data: they are typical values for the Moscow Metro, chosen by hand.
//
// All of it is in Moscow time, worked out with plain arithmetic (UTC+3, no daylight saving
// since 2014), because the screen savers' JavaScript engines have no time zone data.

import { HOURS } from './hours.js';

const MOSCOW = 3 * 3600; // seconds ahead of UTC
const DAY = 86400;
// A service day runs from 03:00 to 03:00: every last train (the latest is about 02:10) belongs
// to the day it set out in, and every first train (the earliest is about 05:30) to the new one.
const DAY_START = 3 * 3600;

/** Used where the metro gives no figures for a platform: 05:30 to 01:00 every day. */
export const USUAL_HOURS = '05300100'.repeat(4);

/** Lines that close on themselves, so the first and last stations in the list are neighbours. */
export const CIRCULAR = new Set(['5', '11', '14']);

/**
 * The first and last trains towards `towards` (a station's Russian name) for a sign hung at the
 * station before it in the line's list, or at `platform` if that is its other neighbour.
 * Returns four "HHMMHHMM" pairs (see hours.js), or USUAL_HOURS if the metro gives none.
 */
export function hoursFor(lines, lineId, towards, platform) {
  const line = lines.find((l) => l.id === lineId);
  const [fromBefore, fromAfter] = HOURS[lineId]?.[towards] ?? [null, null];
  if (!line) return USUAL_HOURS;
  const names = line.stations.map(([ru]) => ru);
  const at = names.indexOf(towards);
  const after = names[at + 1] ?? (CIRCULAR.has(lineId) ? names[0] : undefined);
  if (platform && platform === after && fromAfter) return fromAfter;
  return fromBefore ?? fromAfter ?? USUAL_HOURS;
}

/**
 * The service day that the moment `sec` (epoch seconds) falls in: { first, last, next } with
 * the epoch seconds of its first and last trains and of the following day's first train.
 * Between `last` and `next` no trains run.
 */
export function serviceDay(sec, hours = USUAL_HOURS) {
  const day = Math.floor((sec + MOSCOW - DAY_START) / DAY); // days since 1970 of the date it started on
  const times = (d) => {
    const date = new Date(d * DAY * 1000); // that date at midnight UTC: only its calendar fields are used
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    const odd = date.getUTCDate() % 2 === 1;
    const at = ((weekend ? 2 : 0) + (odd ? 1 : 0)) * 8;
    const clock = (i) => Number(hours.slice(at + i, at + i + 2)) * 3600 + Number(hours.slice(at + i + 2, at + i + 4)) * 60;
    const first = clock(0);
    let last = clock(4);
    if (last <= first) last += DAY; // after midnight
    return { first: d * DAY + first - MOSCOW, last: d * DAY + last - MOSCOW };
  };
  return { ...times(day), next: times(day + 1).first };
}

/** 'HH:MM' in Moscow for an epoch second. */
export function moscowTime(sec) {
  const t = (((sec + MOSCOW) % DAY) + DAY) % DAY;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}`;
}

// Seconds between trains from each time of day (hours, Moscow) on. Typical figures, not data:
// trains every minute and a half or so at rush hour, two to three minutes through the day,
// and several minutes apart late in the evening and first thing in the morning.
const WEEKDAY = [[0, 420], [5, 240], [6.5, 150], [7.5, 100], [10, 150], [16, 100], [20, 180], [22, 300], [23.5, 420]];
const WEEKEND = [[0, 420], [5, 300], [8, 210], [10, 180], [21, 300], [23, 420]];

/** The usual time between trains, in seconds, at the moment `sec` (epoch seconds). */
export function headwayAt(sec) {
  const local = sec + MOSCOW;
  const date = new Date(Math.floor((local - DAY_START) / DAY) * DAY * 1000); // the service day's date
  const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
  const hour = ((((local % DAY) + DAY) % DAY)) / 3600;
  let headway = 180;
  for (const [from, seconds] of weekend ? WEEKEND : WEEKDAY) if (hour >= from) headway = seconds;
  return headway;
}
