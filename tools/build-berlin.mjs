#!/usr/bin/env node
// Regenerates the Berlin sign's data from VBB's timetable (GTFS, CC BY 4.0):
//
//   src/signs/berlin-ubahn/stations.js   the nine U-Bahn lines with their stations and platforms
//   src/signs/berlin-ubahn/schedule.js   for each platform, where its trains go and how far apart
//                                        they are at each time of day, and its first and last train
//
//   curl -L -o vbb.zip https://unternehmen.vbb.de/gtfs && unzip -d GTFS vbb.zip
//   node tools/build-berlin.mjs GTFS [YYYYMMDD]
//
// GTFS is the folder with routes.txt, stops.txt, trips.txt, stop_times.txt and calendar_dates.txt.
// The figures are in the same form as London's (see tools/build-london.mjs), so the two signs
// share the code that reads them.

import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node tools/build-berlin.mjs GTFS_FOLDER');
  process.exit(2);
}

export const BAND_HOURS = 3;
const BANDS = 10; // a timetable's day runs from midnight to 30:00, for the trains after midnight
// What each character of a service's figures stands for: minutes between its trains.
export const HEADWAYS = [0, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 60, 90, 180];
// One ordinary week stands for every week: its Tuesday for Monday to Thursday, then Friday,
// Saturday and Sunday. It is the first whole week of the timetable, or the one starting on or
// after a date given as a second argument (YYYYMMDD) if that one has a holiday in it.
const KINDS = ['weekday', 'friday', 'saturday', 'sunday'];

/** One line of CSV into fields; quoted fields may contain commas. */
function fields(line) {
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') field += line[++i];
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(field);
      field = '';
    } else field += ch;
  }
  out.push(field);
  return out;
}

function table(name) {
  const [head, ...rows] = readFileSync(join(dir, name), 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const keys = fields(head);
  return rows.map((row) => Object.fromEntries(fields(row).map((value, i) => [keys[i], value])));
}

/** A station's or destination's name as the displays have it: "S+U Hermannstr. (Berlin)" → "Hermannstraße". */
export function plainName(name) {
  return name
    .replace(/\s*\(Berlin\)/, '')
    .replace(/^(S\+U|U|S)\s+/, '')
    .replace(/^Berlin\s+(?=Hauptbahnhof)/, '')
    .replace(/\s+Bhf$/, '')
    .replace(/\bStr\.$/, 'Straße')
    .replace(/str\.$/, 'straße')
    .replace(/\bPl\.$/, 'Platz')
    .replace(/pl\.$/, 'platz')
    .trim();
}

/** The character for `count` trains in a band. */
function headwayChar(count) {
  if (!count) return '0';
  const minutes = (BAND_HOURS * 60) / count;
  let best = 1;
  for (let i = 1; i < HEADWAYS.length; i++) if (Math.abs(HEADWAYS[i] - minutes) < Math.abs(HEADWAYS[best] - minutes)) best = i;
  return best.toString(36);
}

async function main() {
  const routes = new Map(table('routes.txt').filter((r) => r.route_type === '400' && /^U\d$/.test(r.route_short_name)).map((r) => [r.route_id, r]));
  const stops = new Map(table('stops.txt').map((s) => [s.stop_id, s]));

  // Which services run on each of the four days of the ordinary week.
  const dates = table('calendar_dates.txt');
  const first = dates.reduce((least, d) => (d.date < least ? d.date : least), '99999999');
  const day = (text) => new Date(Date.UTC(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8))));
  const monday = day(process.argv[3] ?? first);
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7)); // the Monday on or after it
  const stamp = (offset) => {
    const d = new Date(monday);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10).replaceAll('-', '');
  };
  const week = { weekday: stamp(1), friday: stamp(4), saturday: stamp(5), sunday: stamp(6) };
  const running = new Map(); // service id → the kinds of day it runs on
  const calendar = table('calendar.txt');
  const flags = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const c of calendar) {
    for (const kind of KINDS) {
      if (week[kind] >= c.start_date && week[kind] <= c.end_date && c[flags[day(week[kind]).getUTCDay()]] === '1') (running.get(c.service_id) ?? running.set(c.service_id, new Set()).get(c.service_id)).add(kind);
    }
  }
  for (const d of dates) {
    for (const kind of KINDS) {
      if (d.date !== week[kind]) continue;
      const set = running.get(d.service_id) ?? running.set(d.service_id, new Set()).get(d.service_id);
      if (d.exception_type === '1') set.add(kind);
      else set.delete(kind);
    }
  }

  const trips = new Map(); // trip id → { line, kinds, headsign, direction, stops }
  for (const t of table('trips.txt')) {
    const route = routes.get(t.route_id);
    const kinds = running.get(t.service_id);
    if (route && kinds?.size) trips.set(t.trip_id, { line: route.route_short_name, kinds: [...kinds], headsign: plainName(t.trip_headsign), direction: t.direction_id, stops: [] });
  }

  // stop_times.txt is some 450 MB: read it a line at a time.
  const lines = createInterface({ input: createReadStream(join(dir, 'stop_times.txt')) });
  let keys = null;
  for await (const line of lines) {
    if (!keys) {
      keys = Object.fromEntries(fields(line).map((k, i) => [k.replace(/^﻿/, ''), i]));
      continue;
    }
    const comma = line.indexOf(',');
    const trip = trips.get(line.slice(0, comma));
    if (!trip) continue;
    const row = fields(line);
    trip.stops.push([Number(row[keys.stop_sequence]), row[keys.stop_id], row[keys.departure_time] || row[keys.arrival_time]]);
  }

  const stationOf = (stopId) => stops.get(stopId)?.parent_station || stopId;
  const code = (stationId) => stationId.replace(/^de:\d+:900/, '').replace(/:.*$/, ''); // "de:11000:900100003" → "100003"
  const gleis = (stopId) => (stops.get(stopId)?.platform_code ?? '').match(/^\d+/)?.[0] ?? '';

  const services = new Map(); // 'U5/100003/2' → destination → kind → trains per band
  const hours = new Map(); // the same key → kind → [first, last] in minutes
  const patterns = new Map(); // line → stations in order → how many trips run so
  for (const trip of trips.values()) {
    trip.stops.sort((a, b) => a[0] - b[0]);
    if (trip.stops.length < 2) continue;
    for (const [, stopId, time] of trip.stops.slice(0, -1)) { // nobody waits for a train where it ends
      const track = gleis(stopId);
      if (!track) continue;
      const key = `${trip.line}/${code(stationOf(stopId))}/${track}`;
      const [h, m] = time.split(':').map(Number);
      const band = Math.floor(h / BAND_HOURS);
      if (band >= BANDS) continue;
      const at = services.get(key) ?? services.set(key, new Map()).get(key);
      const counts = at.get(trip.headsign) ?? at.set(trip.headsign, Object.fromEntries(KINDS.map((kind) => [kind, new Array(BANDS).fill(0)]))).get(trip.headsign);
      const open = hours.get(key) ?? hours.set(key, Object.fromEntries(KINDS.map((kind) => [kind, [Infinity, -Infinity]]))).get(key);
      for (const kind of trip.kinds) {
        counts[kind][band]++;
        open[kind][0] = Math.min(open[kind][0], h * 60 + m);
        open[kind][1] = Math.max(open[kind][1], h * 60 + m);
      }
    }
    if (trip.direction === '0' && trip.kinds.includes('weekday')) {
      const pattern = trip.stops.map(([, stopId]) => stationOf(stopId)).join(' ');
      const seen = patterns.get(trip.line) ?? patterns.set(trip.line, new Map()).get(trip.line);
      seen.set(pattern, (seen.get(pattern) ?? 0) + 1);
    }
  }

  const destinations = [];
  const destinationIndex = (name) => {
    if (!destinations.includes(name)) destinations.push(name);
    return destinations.indexOf(name);
  };
  const schedule = {};
  for (const key of [...services.keys()].sort()) {
    // A destination with a few trains a day is left out: the sign would show it far too often.
    const kept = [...services.get(key)].filter(([, counts]) => KINDS.some((kind) => counts[kind].reduce((a, b) => a + b, 0) >= 8));
    if (!kept.length) continue;
    const total = (counts) => KINDS.reduce((sum, kind) => sum + counts[kind].reduce((a, b) => a + b, 0), 0);
    kept.sort((a, b) => total(b[1]) - total(a[1]));
    const open = hours.get(key);
    schedule[key] = [
      KINDS.map((kind) => (Number.isFinite(open[kind][0]) ? `${open[kind][0]}-${open[kind][1]}` : '-')).join(' '),
      ...kept.map(([destination, counts]) => {
        const [weekday, friday, saturday, sunday] = KINDS.map((kind) => counts[kind].map(headwayChar).join(''));
        return [destinationIndex(destination), weekday, friday === weekday ? '' : friday, saturday, sunday];
      }),
    ];
  }

  // Each line's stations in order, as its longest usual train calls at them, and each station's
  // platforms for that line with where their trains mostly go.
  const lineList = [...new Set([...routes.values()].map((r) => r.route_short_name))].sort().map((id) => {
    const route = [...routes.values()].find((r) => r.route_short_name === id);
    const [pattern] = [...patterns.get(id)].sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[1] - a[1])[0];
    const stations = pattern.split(' ').map((stationId) => {
      const short = code(stationId);
      const platforms = Object.keys(schedule)
        .filter((key) => key.startsWith(`${id}/${short}/`))
        .map((key) => [key.split('/')[2], destinations[schedule[key][1][0]]])
        .sort((a, b) => Number(a[0]) - Number(b[0]));
      return [short, plainName(stops.get(stationId).stop_name), platforms];
    }).filter((station) => station[2].length);
    return { id, color: `#${route.route_color}`, stations };
  });

  const banner = "// Generated by tools/build-berlin.mjs from VBB's timetable (GTFS; VBB Verkehrsverbund Berlin-Brandenburg, CC BY 4.0). Do not edit by hand.\n";
  const out = (name, text) => writeFileSync(fileURLToPath(new URL(`../src/signs/berlin-ubahn/${name}`, import.meta.url)), text);
  out('stations.js', `${banner}
// The nine U-Bahn lines with their stations in order along the line. A station is
// [code, name, platforms]: the code is its number in VBB's data without the leading 900, and
// each platform is [track number, where most of its trains go].
export const LINES = [
${lineList.map((l) => `  { id: ${JSON.stringify(l.id)}, color: ${JSON.stringify(l.color.toUpperCase())}, stations: [\n${l.stations.map((s) => `    ${JSON.stringify(s)},`).join('\n')}\n  ] },`).join('\n')}
];
`);
  out('schedule.js', `${banner}
// For each line, station and track ('U5/100003/2': the U5 from track 2 at Alexanderplatz):
//   [hours, [destination, weekday, Friday, Saturday, Sunday], …]
// hours: the first and last train of each of those four kinds of day, in minutes from midnight
// (1500: 1:00 the next morning); '-' where none run. weekday is Monday to Thursday.
// Each service has a character per ${BAND_HOURS}-hour band from midnight to 30:00, which is the place in
// HEADWAYS (as a base-36 digit) of the minutes between its trains; 0: none run. An empty
// Friday is the same as the weekday. The week taken: ${week.weekday.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')} (a Tuesday) to ${week.sunday.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')}.
export const BAND_HOURS = ${BAND_HOURS};
export const HEADWAYS = ${JSON.stringify(HEADWAYS)};
export const DESTINATIONS = ${JSON.stringify(destinations)};
export const SCHEDULE = {
${Object.entries(schedule).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join('\n')}
};
`);
  console.log(`${lineList.map((l) => `${l.id}: ${l.stations.length} stations`).join(', ')}; ${Object.keys(schedule).length} platforms; ${destinations.length} destinations; week of ${week.weekday}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
