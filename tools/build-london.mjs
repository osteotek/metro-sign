// Builds the London sign's stations and timetable figures from Transport for London's
// Unified API (api.tfl.gov.uk; no key needed; "Powered by TfL Open Data").
//
//   node tools/build-london.mjs CACHE_FOLDER [--fetch-only | --offline]
//
// --fetch-only fills the cache and writes nothing; --offline asks for nothing and builds from
// what the cache has.
//
// It asks for every Underground line's stations in order and for each station's timetable in
// both directions: about 800 requests, made one at a time and a second apart (TfL allows 500 a
// minute), each answer kept in CACHE_FOLDER so that a second run asks only for what is missing.
// Then it writes src/signs/london-tube/stations.js and schedule.js.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stationName } from '../src/signs/london-tube/names.js';

const [cache, flag] = process.argv.slice(2);
if (!cache) {
  console.error('usage: node tools/build-london.mjs CACHE_FOLDER [--fetch-only | --offline]');
  process.exit(2);
}
mkdirSync(cache, { recursive: true });

const API = 'https://api.tfl.gov.uk';
const PAUSE = 1100; // milliseconds between requests
const DIRECTIONS = ['outbound', 'inbound'];
const code = (id) => id.replace(/^940GZZLU/, ''); // a station's id, shortened
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let asked = 0;

/** The API's answer for a path, from the cache folder if it is there. null: the API has nothing (404 or 400). */
async function get(path) {
  const file = join(cache, `${path.replace(/[^A-Za-z0-9]+/g, '_')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (flag === '--offline') return null;
  for (let attempt = 1; ; attempt++) {
    if (asked++) await sleep(PAUSE);
    let response;
    try {
      response = await fetch(API + path, { headers: { 'User-Agent': 'metro-sign-build/1.0' }, signal: AbortSignal.timeout(60_000) });
    } catch (error) {
      if (attempt >= 4) throw error;
      await sleep(5000 * attempt);
      continue;
    }
    if (response.status === 404 || response.status === 400) {
      writeFileSync(file, 'null');
      return null;
    }
    if (response.status === 429 || response.status >= 500) {
      if (attempt >= 6) throw new Error(`${path}: answered ${response.status}`);
      await sleep(Number(response.headers.get('retry-after') ?? 10 * attempt) * 1000);
      continue;
    }
    if (!response.ok) throw new Error(`${path}: answered ${response.status}`);
    const text = await response.text();
    JSON.parse(text); // an answer that is not JSON is not kept
    writeFileSync(file, text);
    return JSON.parse(text);
  }
}

// The lines' colours, from TfL's colour standard, and what the platforms call each of the two
// directions TfL's data has ("Eastbound - Platform 2" in the arrivals feed; checked against it
// on 9 December 2026). The first word is the one the settings show.
const LINES = {
  bakerloo: { color: '#B36305', outbound: ['Northbound'], inbound: ['Southbound'] },
  central: { color: '#E32017', outbound: ['Eastbound'], inbound: ['Westbound'] },
  circle: { color: '#FFD300', outbound: ['Clockwise'], inbound: ['Anticlockwise'] }, // its platforms are east- or westbound by turns
  district: { color: '#00782A', outbound: ['Eastbound'], inbound: ['Westbound'] },
  'hammersmith-city': { color: '#F3A9BB', outbound: ['Eastbound'], inbound: ['Westbound'] },
  jubilee: { color: '#A0A5A9', outbound: ['Eastbound', 'Southbound'], inbound: ['Westbound', 'Northbound'] },
  metropolitan: { color: '#9B0056', outbound: ['Southbound', 'Eastbound'], inbound: ['Northbound', 'Westbound'] },
  northern: { color: '#000000', outbound: ['Northbound'], inbound: ['Southbound'] },
  piccadilly: { color: '#003688', outbound: ['Eastbound'], inbound: ['Westbound'] },
  victoria: { color: '#0098D4', outbound: ['Northbound'], inbound: ['Southbound'] },
  'waterloo-city': { color: '#95CDBA', outbound: ['Eastbound'], inbound: ['Westbound'] },
};

// Where a line has two ways to the same place, the indicators say which: [a station on the
// way, the destination it applies to (null: any), what is added].
const VIA = {
  central: [['NBP', 'Hainault', 'via Newbury Park'], ['WOF', 'Hainault', 'via Woodford']],
  northern: [['BNK', null, 'via Bank'], ['CHX', null, 'via CX']],
};

// Destinations as TfL's arrivals word them, where the station's own name is longer.
const SHORTER = {
  'Heathrow Terminal 4': 'Heathrow T4',
  'Heathrow Terminal 5': 'Heathrow T5',
  'Heathrow Terminals 2 & 3': 'Heathrow T2&3',
  'Battersea Power Station': 'Battersea',
};

/** The stations of a line in order along it: the longest route first, the branches worked in after the stations they leave from. */
function inOrder(routes) {
  const sorted = [...routes].sort((a, b) => b.length - a.length);
  const order = [...sorted[0]];
  for (const route of sorted.slice(1)) {
    route.forEach((id, i) => {
      if (order.includes(id)) return;
      const before = route.slice(0, i).reverse().find((other) => order.includes(other));
      const after = route.slice(i + 1).find((other) => order.includes(other));
      if (before) {
        // After the stations of this branch already placed behind `before`.
        let at = order.indexOf(before) + 1;
        while (at < order.length && route.includes(order[at]) && route.indexOf(order[at]) < i) at++;
        order.splice(at, 0, id);
      } else if (after) order.splice(order.indexOf(after), 0, id);
      else order.push(id);
    });
  }
  return order;
}

// The kinds of day the sign's figures come in, and the names TfL's timetables go by, most
// wanted first: "Monday - Thursday" and "Friday" on the lines with a Night Tube, "Monday -
// Friday" on others, and on the Piccadilly line a timetable for every day of the week.
const KINDS = ['weekday', 'friday', 'saturday', 'sunday']; // weekday: Monday to Thursday
const KIND_NAMES = {
  weekday: [/monday\s*-\s*(thursday|friday)/, /^(tuesday|wednesday|thursday|monday)s?\b/],
  friday: [/^fridays?\b/, /monday\s*-\s*friday/],
  saturday: [/^saturdays?\b/],
  sunday: [/^sundays?\b/],
};
const plain = (name) => name.toLowerCase().replace(/\(.*?\)/g, '').trim(); // "Saturday (also Good Friday)" is Saturday's

// TfL's data has the Piccadilly line's timetables for Tuesdays, Wednesdays and Thursdays only
// (asked on 9 December 2026), so its Fridays and weekends are given the weekday's trains. The
// Waterloo & City line really has none at the weekend.
const BORROWED = { piccadilly: { friday: 'weekday', saturday: 'weekday', sunday: 'weekday' } };

/** The one of a route's timetables that stands for a kind of day on a line, or undefined. */
function timetableFor(timetables, kind, line) {
  for (const pattern of KIND_NAMES[kind]) {
    const found = timetables.find((timetable) => pattern.test(plain(timetable.name)));
    if (found) return found;
  }
  const other = BORROWED[line]?.[kind];
  return other ? timetableFor(timetables, other, line) : undefined;
}

export const BAND_HOURS = 3;
const BANDS = 10; // a timetable's day runs from midnight to 30:00, for the trains after midnight
// What each character of a service's figures stands for: minutes between its trains.
export const HEADWAYS = [0, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 60, 90, 180];

/** The character for `count` trains in a band. */
function headwayChar(count) {
  if (!count) return '0';
  const minutes = (BAND_HOURS * 60) / count;
  let best = 1;
  for (let i = 1; i < HEADWAYS.length; i++) if (Math.abs(HEADWAYS[i] - minutes) < Math.abs(HEADWAYS[best] - minutes)) best = i;
  return best.toString(36);
}

async function main() {
  const lines = (await get('/Line/Mode/tube')).filter((line) => LINES[line.id]);
  const out = []; // { id, name, color, directions, stations: [[code, name]] }
  const schedule = {}; // 'line/code/o' → [hours, …services]
  const destinations = [];
  const unknownNames = new Set();
  const destinationIndex = (name) => {
    if (!destinations.includes(name)) destinations.push(name);
    return destinations.indexOf(name);
  };

  for (const line of lines) {
    const names = new Map();
    const routes = [];
    for (const direction of DIRECTIONS) {
      const sequence = await get(`/Line/${line.id}/Route/Sequence/${direction}?serviceTypes=Regular`);
      // A station that is part of a bigger one is listed under its own id only among the stops in order.
      for (const station of [...(sequence?.stations ?? []), ...(sequence?.stopPointSequences ?? []).flatMap((part) => part.stopPoint)]) names.set(station.stationId ?? station.id, stationName(station.name));
      // Each direction lists its routes from their first station; the inbound ones are turned
      // round so that all of them run the same way along the line.
      for (const route of sequence?.orderedLineRoutes ?? []) routes.push(direction === 'outbound' ? route.naptanIds : [...route.naptanIds].reverse());
    }
    if (!routes.length) continue; // nothing known of this line (building from a cache that lacks it)
    const order = inOrder(routes);
    const stations = [];
    for (const id of order) {
      let any = false;
      for (const direction of DIRECTIONS) {
        const answer = await get(`/Line/${line.id}/Timetable/${id}?direction=${direction}`);
        const routesHere = answer?.timetable?.routes ?? [];
        const stopNames = new Map([...(answer?.stops ?? []), ...(answer?.stations ?? [])].map((stop) => [stop.id, stationName(stop.name)]));
        // Per destination and kind of day: the trains in each band; and the platform's first and last train.
        const services = new Map();
        const hours = Object.fromEntries(KINDS.map((kind) => [kind, [Infinity, -Infinity]]));
        for (const route of routesHere) {
          // Where each pattern of stops ends, with the way it goes where the line has two.
          const ends = new Map(
            route.stationIntervals.map((si) => {
              const end = si.intervals.at(-1)?.stopId;
              if (!end) return [String(si.id), null];
              const name = stopNames.get(end) ?? names.get(end) ?? end;
              const passes = new Set(si.intervals.slice(0, -1).map((stop) => code(stop.stopId)));
              const via = (VIA[line.id] ?? []).find(([on, to]) => passes.has(on) && (to === null || to === name));
              return [String(si.id), `${SHORTER[name] ?? name}${via ? ` ${via[2]}` : ''}`];
            }),
          );
          for (const timetable of route.schedules) {
            if (!Object.values(KIND_NAMES).flat().some((pattern) => pattern.test(plain(timetable.name)))) unknownNames.add(timetable.name);
          }
          for (const kind of KINDS) {
            for (const journey of timetableFor(route.schedules, kind, line.id)?.knownJourneys ?? []) {
              const destination = ends.get(String(journey.intervalId));
              if (!destination) continue;
              const minute = Number(journey.hour) * 60 + Number(journey.minute);
              const band = Math.floor(Number(journey.hour) / BAND_HOURS);
              if (band >= BANDS) continue;
              if (!services.has(destination)) services.set(destination, Object.fromEntries(KINDS.map((each) => [each, new Array(BANDS).fill(0)])));
              services.get(destination)[kind][band]++;
              hours[kind][0] = Math.min(hours[kind][0], minute);
              hours[kind][1] = Math.max(hours[kind][1], minute);
            }
          }
        }
        // A destination with a few trains a day is left out: the sign would show it far too often.
        const kept = [...services].filter(([, counts]) => KINDS.some((kind) => counts[kind].reduce((a, b) => a + b, 0) >= 8));
        if (!kept.length) continue;
        any = true;
        const total = (counts) => KINDS.reduce((sum, kind) => sum + counts[kind].reduce((a, b) => a + b, 0), 0);
        kept.sort((a, b) => total(b[1]) - total(a[1]));
        schedule[`${line.id}/${code(id)}/${direction[0]}`] = [
          KINDS.map((kind) => (Number.isFinite(hours[kind][0]) ? `${hours[kind][0]}-${hours[kind][1]}` : '-')).join(' '),
          ...kept.map(([destination, counts]) => {
            const [weekday, friday, saturday, sunday] = KINDS.map((kind) => counts[kind].map(headwayChar).join(''));
            // A Friday like the other weekdays is not written out again.
            return [destinationIndex(destination), weekday, friday === weekday ? '' : friday, saturday, sunday];
          }),
        ];
      }
      if (any) stations.push([code(id), names.get(id) ?? id]);
      else console.error(`no timetable: ${line.id} ${id} ${names.get(id)}`);
    }
    // Where each direction's trains end up: the two places most of the line's trains that way go to.
    const directions = {};
    for (const direction of DIRECTIONS) {
      const tally = new Map();
      for (const [station] of stations) {
        for (const [destination, weekday] of (schedule[`${line.id}/${station}/${direction[0]}`] ?? []).slice(1)) {
          const name = destinations[destination].replace(/ via .*$/, '');
          const trains = [...weekday].reduce((sum, ch) => sum + (ch === '0' ? 0 : (BAND_HOURS * 60) / HEADWAYS[parseInt(ch, 36)]), 0);
          tally.set(name, (tally.get(name) ?? 0) + trains);
        }
      }
      const most = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
      directions[direction] = { name: LINES[line.id][direction][0], towards: most.join(' and '), words: LINES[line.id][direction] };
    }
    out.push({ id: line.id, name: line.name, color: LINES[line.id].color, directions, stations });
    console.error(`${line.name}: ${stations.length} stations`);
  }
  if (unknownNames.size) console.error(`timetable names not understood: ${[...unknownNames].join(' | ')}`);
  if (flag === '--fetch-only') return;

  const header = "// Generated by tools/build-london.mjs from Transport for London's Unified API (Powered by TfL Open Data). Do not edit by hand.\n\n";
  const stationsJs =
    header +
    "// Every Underground line with its stations in order along it: [code, name], the code being the\n// station's id in TfL's data without its '940GZZLU'. directions: TfL's data calls the two ways\n// along a line outbound and inbound; name is what the platforms call each, towards where most\n// of its trains go, and words every name its platforms have for it in the arrivals feed.\n" +
    `export const LINES = [\n${out
      .map(
        (line) =>
          `  { id: ${JSON.stringify(line.id)}, name: ${JSON.stringify(line.name)}, color: ${JSON.stringify(line.color)}, directions: ${JSON.stringify(line.directions)}, stations: [\n${line.stations
            .map((station) => `    ${JSON.stringify(station)},`)
            .join('\n')}\n  ] },`,
      )
      .join('\n')}\n];\n`;
  const scheduleJs =
    header +
    `// For each line, station and direction ('central/MED/o': outbound from Mile End):\n//   [hours, [destination, weekday, Friday, Saturday, Sunday], …]\n// hours: the first and last train of each of those four kinds of day, in minutes from midnight\n// (1500: 1:00 the next morning); '-' where none run. weekday is Monday to Thursday.\n// Each service has a character per ${BAND_HOURS}-hour band from midnight to 30:00, which is the place in\n// HEADWAYS (as a base-36 digit) of the minutes between its trains; 0: none run. An empty\n// Friday is the same as the weekday.\nexport const BAND_HOURS = ${BAND_HOURS};\nexport const HEADWAYS = ${JSON.stringify(HEADWAYS)};\nexport const DESTINATIONS = ${JSON.stringify(destinations)};\nexport const SCHEDULE = {\n${Object.entries(schedule)
      .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`)
      .join('\n')}\n};\n`;
  mkdirSync('src/signs/london-tube', { recursive: true });
  writeFileSync('src/signs/london-tube/stations.js', stationsJs);
  writeFileSync('src/signs/london-tube/schedule.js', scheduleJs);
  console.error(`${out.reduce((n, line) => n + line.stations.length, 0)} stations on ${out.length} lines, ${Object.keys(schedule).length} platforms, ${destinations.length} destinations; ${asked} requests made`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
