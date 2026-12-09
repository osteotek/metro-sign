// Local date and time in the cities the signs hang in, by plain arithmetic: the screen savers'
// JavaScript engines have no time zone data.

const DAY = 86400;

/** Epoch second of the `nth` Sunday (1 = first) of a month (1–12) at `hour` UTC. */
function sunday(year, month, nth, hour) {
  const first = Date.UTC(year, month - 1, 1) / 1000;
  const weekday = new Date(first * 1000).getUTCDay(); // 0 = Sunday
  return first + (((7 - weekday) % 7) + (nth - 1) * 7) * DAY + hour * 3600;
}

/** Epoch second of the last Sunday of a month (1–11) at `hour` UTC. */
const lastSunday = (year, month, hour) => sunday(year, month + 1, 1, hour) - 7 * DAY;

const ZONES = {
  // UTC+3 all year: Russia has had no daylight saving since 2014.
  'Europe/Moscow': () => 3 * 3600,
  // Eastern time: clocks go forward at 2:00 on the second Sunday of March (07:00 UTC) and back
  // at 2:00 on the first Sunday of November (06:00 UTC).
  'America/New_York': (sec) => {
    const year = new Date(sec * 1000).getUTCFullYear();
    return sec >= sunday(year, 3, 2, 7) && sec < sunday(year, 11, 1, 6) ? -4 * 3600 : -5 * 3600;
  },
  // British time: an hour ahead of UTC from 1:00 UTC on the last Sunday of March until 1:00 UTC
  // on the last Sunday of October.
  'Europe/London': (sec) => {
    const year = new Date(sec * 1000).getUTCFullYear();
    return sec >= lastSunday(year, 3, 1) && sec < lastSunday(year, 10, 1) ? 3600 : 0;
  },
  // Central European time: London's rule, an hour ahead (the change is at 1:00 UTC there too).
  'Europe/Berlin': (sec) => {
    const year = new Date(sec * 1000).getUTCFullYear();
    return sec >= lastSunday(year, 3, 1) && sec < lastSunday(year, 10, 1) ? 7200 : 3600;
  },
};

export const knownZone = (zone) => zone in ZONES;

/** Seconds a zone is ahead of UTC at an epoch second. */
export function zoneOffset(zone, sec) {
  return ZONES[zone](sec);
}

/** The calendar and clock fields of an epoch second in a zone; weekday 0 is Sunday. */
export function localParts(sec, zone) {
  const d = new Date((Math.floor(sec) + zoneOffset(zone, sec)) * 1000); // read with the UTC getters
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}
