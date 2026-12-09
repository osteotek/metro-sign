#!/usr/bin/env node
// Regenerates the New York sign's data from the MTA's static subway schedule:
//
//   src/signs/nyc-irt/stations.js   the numbered lines with their stations, and every station's name
//   src/signs/nyc-irt/schedule.js   for each platform, the services that call there and how far
//                                   apart their trains are at each time of day
//
//   curl -o gtfs_subway.zip https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip && unzip -d GTFS gtfs_subway.zip
//   node tools/build-nyc.mjs GTFS
//
// GTFS is the folder with routes.txt, stops.txt, trips.txt and stop_times.txt.

import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node tools/build-nyc.mjs GTFS_FOLDER');
  process.exit(2);
}

// The lines the LED countdown clocks hang on: the numbered ones bar the 7, and the L, which had
// a sign of its own. 6X is the <6> express; it shares the 6's stations.
const ROUTES = ['1', '2', '3', '4', '5', '6', '6X', 'L'];
const LINE_IDS = ['1', '2', '3', '4', '5', '6', 'L'];
export const BAND_HOURS = 3; // the day is cut into bands this long
const DAYS = ['Weekday', 'Saturday', 'Sunday'];

/** One line of CSV into fields; the MTA's files quote fields that contain commas. */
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

const routes = new Map(table('routes.txt').map((r) => [r.route_id, r]));
const stopNames = new Map(table('stops.txt').filter((s) => s.location_type === '1').map((s) => [s.stop_id, s.stop_name]));
const trips = new Map(); // trip id → { route, day }
for (const t of table('trips.txt')) {
  if (ROUTES.includes(t.route_id) && DAYS.includes(t.service_id)) trips.set(t.trip_id, { route: t.route_id, day: DAYS.indexOf(t.service_id), direction: t.direction_id, stops: [] });
}

// stop_times.txt is some 36 MB: read it a line at a time.
const lines = createInterface({ input: createReadStream(join(dir, 'stop_times.txt')) });
let keys = null;
for await (const line of lines) {
  const row = fields(line);
  if (!keys) {
    keys = Object.fromEntries(row.map((k, i) => [k.replace(/^﻿/, ''), i]));
    continue;
  }
  const trip = trips.get(row[keys.trip_id]);
  if (trip) trip.stops.push([Number(row[keys.stop_sequence]), row[keys.stop_id], row[keys.departure_time] || row[keys.arrival_time]]);
}

const bands = 24 / BAND_HOURS;
const services = new Map(); // platform → "route|destination" → counts[day][band]
const patterns = new Map(); // route → stop pattern → how many weekday trips run it
for (const trip of trips.values()) {
  trip.stops.sort((a, b) => a[0] - b[0]);
  if (trip.stops.length < 2) continue;
  const destination = trip.stops.at(-1)[1].slice(0, -1);
  for (const [, platform, time] of trip.stops.slice(0, -1)) { // nobody waits for a train where it ends
    const band = Math.floor((Number(time.split(':')[0]) % 24) / BAND_HOURS);
    const at = services.get(platform) ?? services.set(platform, new Map()).get(platform);
    const key = `${trip.route}|${destination}`;
    const counts = at.get(key) ?? at.set(key, DAYS.map(() => new Array(bands).fill(0))).get(key);
    counts[trip.day][band]++;
  }
  if (trip.day === 0 && trip.direction === '1') {
    const pattern = trip.stops.map(([, stop]) => stop.slice(0, -1)).join(' ');
    const seen = patterns.get(trip.route) ?? patterns.set(trip.route, new Map()).get(trip.route);
    seen.set(pattern, (seen.get(pattern) ?? 0) + 1);
  }
}

// Each line's stations, north to south, as its most usual weekday train calls at them.
const lineList = LINE_IDS.map((id) => {
  const [pattern] = [...patterns.get(id)].sort((a, b) => b[1] - a[1])[0];
  const route = routes.get(id);
  return { id, name: route.route_long_name.replace(' - ', '–'), color: `#${route.route_color}`, stations: pattern.split(' ').map((stop) => [stop, stopNames.get(stop)]) };
});

// Minutes between trains in each band; 0 where the service does not run. Services with fewer
// than one train in three hours at their best are left out: they are stray runs to and from depots.
const schedule = {};
for (const platform of [...services.keys()].sort()) {
  const list = [];
  for (const [key, counts] of services.get(platform)) {
    const [route, destination] = key.split('|');
    const minutes = counts.map((day) => day.map((n) => (n ? Math.max(1, Math.round((BAND_HOURS * 60) / n)) : 0)));
    if (Math.max(...counts.flat()) < 2) continue;
    list.push([route, destination, ...minutes.map((day) => day.join(' '))]);
  }
  list.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  if (list.length) schedule[platform] = list;
}

const banner = '// Generated by tools/build-nyc.mjs from the MTA\'s static subway schedule (GTFS). Do not edit by hand.\n';
const out = (name, text) => writeFileSync(fileURLToPath(new URL(`../src/signs/nyc-irt/${name}`, import.meta.url)), text);

out('stations.js', `${banner}
// The lines the LED countdown clocks hang on. Stations run north to south (the L: west to east), each as
// [GTFS stop id, name]; a platform is the id plus N (uptown) or S (downtown).
export const LINES = [
${lineList.map((l) => `  { id: ${JSON.stringify(l.id)}, name: ${JSON.stringify(l.name)}, color: ${JSON.stringify(l.color)}, stations: [\n${l.stations.map((s) => `    ${JSON.stringify(s)},`).join('\n')}\n  ] },`).join('\n')}
];

// Every subway station's name by stop id, for trains that end outside these lines.
export const STOPS = {
${[...stopNames].map(([id, name]) => `  ${JSON.stringify(id)}: ${JSON.stringify(name)},`).join('\n')}
};
`);

out('schedule.js', `${banner}
// For each platform: [route, last stop's id, weekday, Saturday, Sunday], the three being the
// minutes between that service's trains in each ${BAND_HOURS}-hour band from midnight (0: none run).
export const BAND_HOURS = ${BAND_HOURS};
export const SCHEDULE = {
${Object.entries(schedule).map(([platform, list]) => `  ${JSON.stringify(platform)}: ${JSON.stringify(list)},`).join('\n')}
};
`);
console.log(`${lineList.map((l) => `${l.id}: ${l.stations.length} stations`).join(', ')}; ${Object.keys(schedule).length} platforms; ${stopNames.size} station names`);
