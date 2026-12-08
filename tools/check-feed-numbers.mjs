#!/usr/bin/env node
// Checks feed-numbers.json (the metro car-load feed's own station numbers) against what the
// feed itself says: every pair of numbers the feed joins as "previous station → next station"
// must be two neighbouring stations on one line, and on each line a track must always run the
// same way. Also lists numbers the feed answers for that the table does not have.
//
//   node tools/check-feed-numbers.mjs SCHEMA.json PASS.tsv [PASS.tsv …]
//
// The metro API only answers inside Russia, so the inputs are collected there and checked here:
//   SCHEMA.json   the body of  GET https://prodapp.mosmetro.ru/api/schema/v1.0
//   PASS.tsv      one line per feed number, "<number><TAB><body of GET …/api/stations/v2/<number>/wagons>",
//                 e.g.  for i in $(seq 1 310); do printf '%s\t' $i; curl -s …/stations/v2/$i/wagons; echo; sleep 0.25; done
// Several passes some minutes apart see more of the feed than one.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nameKey } from '../server.mjs';

const [schemaFile, ...passFiles] = process.argv.slice(2);
if (!schemaFile || !passFiles.length) {
  console.error('usage: node tools/check-feed-numbers.mjs SCHEMA.json PASS.tsv [PASS.tsv …]');
  process.exit(2);
}
const schema = JSON.parse(readFileSync(schemaFile, 'utf8')).data;
const table = JSON.parse(readFileSync(fileURLToPath(new URL('../feed-numbers.json', import.meta.url)), 'utf8'));

// Feed number → the schema's station, by line and station name.
const lineName = new Map(schema.lines.map((l) => [l.id, l.name.ru]));
const byName = new Map(schema.stations.map((s) => [`${nameKey(lineName.get(s.lineId))}|${nameKey(s.name.ru)}`, s]));
const station = new Map();
let problems = 0;
for (const [number, [line, name]] of Object.entries(table)) {
  const found = byName.get(`${nameKey(line)}|${nameKey(name)}`);
  if (found) station.set(Number(number), found);
  else problems += console.log(`${number}: the schema has no "${name}" on "${line}"`) ?? 1;
}
const connected = new Set(schema.connections.flatMap((c) => [`${c.stationFromId}>${c.stationToId}`, `${c.stationToId}>${c.stationFromId}`]));

// Every stretch the feed has shown: "from>to" → track.
const stretches = new Map();
const answered = new Set();
for (const file of passFiles) {
  for (const row of readFileSync(file, 'utf8').split('\n')) {
    const [number, body] = row.split('\t');
    let data;
    try {
      data = JSON.parse(body).data ?? {};
    } catch {
      continue;
    }
    for (const group of Object.values(data)) {
      for (const train of Array.isArray(group) ? group : []) {
        answered.add(Number(number));
        stretches.set(`${train.prevStation}>${train.nextStation}`, train.way);
      }
    }
  }
}

let checked = 0;
const ways = new Map(); // line → track → set of directions ('up' | 'down' along the schema's ordering)
for (const [stretch, way] of stretches) {
  const [from, to] = stretch.split('>').map(Number);
  const a = station.get(from);
  const b = station.get(to);
  if (!a || !b) continue;
  checked++;
  if (a.lineId !== b.lineId || !connected.has(`${a.id}>${b.id}`)) {
    problems += console.log(`${from} → ${to}: ${a.name.ru} and ${b.name.ru} are not neighbours on one line`) ?? 1;
    continue;
  }
  if (Math.abs(a.ordering - b.ordering) !== 1) continue; // where a ring closes or a branch leaves: no "up" or "down"
  const tracks = ways.get(a.lineId) ?? ways.set(a.lineId, new Map()).get(a.lineId);
  (tracks.get(way) ?? tracks.set(way, new Set()).get(way)).add(b.ordering > a.ordering ? 'up' : 'down');
}
for (const [line, tracks] of ways) {
  for (const [way, directions] of tracks) {
    // Known exception: at Парк Победы the feed puts trains from Деловой центр on the same track as trains from Минская.
    if (directions.size > 1 && nameKey(lineName.get(line)) !== nameKey('Солнцевская')) problems += console.log(`${lineName.get(line)}: track ${way} runs both ways`) ?? 1;
  }
}
const unknown = [...answered].filter((n) => !station.has(n)).sort((a, b) => a - b);
console.log(`${station.size} numbers in the table; ${checked} stretches between them checked; ${problems} problem${problems === 1 ? '' : 's'}`);
if (unknown.length) console.log(`the feed also answers for numbers the table lacks: ${unknown.join(', ')}`);
process.exit(problems ? 1 : 0);
