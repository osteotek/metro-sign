#!/usr/bin/env node
// Serves the sign and proxies live train arrivals from the Moscow Metro app's API.
//
//   node server.mjs            → http://127.0.0.1:8137/?live=1
//
// Environment:
//   PORT, HOST   where to listen (default 8137 on 127.0.0.1)
//   METRO_API    upstream base URL (default https://prodapp.mosmetro.ru/api)
//   METRO_UA     User-Agent sent upstream (default identifies this project)
// If the upstream certificate is not trusted on this machine, point Node's own
// NODE_EXTRA_CA_CERTS at the missing CA file; certificate checks are never switched off here.
//
// The upstream API is undocumented. Read from a server in Russia on 2026-12-08 it answered:
//   GET {api}/schema/v1.0             { data: { stations: [{ id, name: { ru }, lineId }], lines: [{ id, name: { ru } }],
//                                               connections: [{ stationFromId, stationToId }] } }
//   GET {api}/stations/v2/{id}/wagons { data: { <key>: [{ way, prevStation, nextStation, arrivalTime, wagons: { 1: 'low', … } }] } }
// One train per track: nextStation is the station asked about, prevStation the one the train is
// coming from, arrivalTime is in seconds. Two things make the feed hard to trust:
//   - Many lines return nothing, the Big Circle Line among them.
//   - On about half the stations prevStation is not a neighbour of the station asked about
//     (often a station on another line), so those trains cannot be tied to a platform, and may
//     not belong to that station at all. pickTrain() drops them.
// Everything that depends on the upstream shape is in resolveStations() and pickTrain().

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCHEMA_TTL_MS = 6 * 60 * 60 * 1000;
const ARRIVALS_TTL_MS = 5000;
const UPSTREAM_TIMEOUT_MS = 8000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};

// The metro's own spelling where it differs from the chooser's (after nameKey's folding).
const ALIASES = new Map([['московское центральное кольцо', 'мцк']]);

/**
 * Names compare case-insensitively, with ё as е, "имени" as "им." (the metro writes
 * "Библиотека им. Ленина") and "линия" dropped from line names.
 */
export function nameKey(text) {
  const key = String(text ?? '')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/(^|\s)имени(?=\s|$)/g, '$1им.')
    .replace(/\s+линия$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return ALIASES.get(key) ?? key;
}

class UpstreamError extends Error {}

/**
 * Finds the upstream ids of the station the sign hangs at and of the station it points towards.
 * Both must be on one line; lineName picks between lines that share both names (e.g. Киевская and
 * Смоленская exist on lines 3 and 4). Returns { station, towards, neighbours } or null, where
 * neighbours are the ids of the stations next to `station` on its line.
 */
export function resolveStations(schema, stationName, towardsName, lineName = '') {
  const stations = schema?.stations ?? [];
  const here = stations.filter((s) => nameKey(s.name?.ru) === nameKey(stationName));
  const there = stations.filter((s) => nameKey(s.name?.ru) === nameKey(towardsName));
  const pairs = [];
  for (const a of here) for (const b of there) if (a.lineId === b.lineId && a.id !== b.id) pairs.push([a, b]);
  if (!pairs.length) return null;
  const wanted = nameKey(lineName);
  const onWantedLine = ([a]) => {
    const key = nameKey((schema.lines ?? []).find((l) => l.id === a.lineId)?.name?.ru);
    return key !== '' && wanted !== '' && (key.includes(wanted) || wanted.includes(key));
  };
  const [station, towards] = pairs.find(onWantedLine) ?? pairs[0];
  const lineOf = new Map(stations.map((s) => [s.id, s.lineId]));
  const neighbours = [];
  for (const c of schema.connections ?? []) {
    const other = c.stationFromId === station.id ? c.stationToId : c.stationToId === station.id ? c.stationFromId : null;
    if (other !== null && lineOf.get(other) === station.lineId && !neighbours.includes(other)) neighbours.push(other);
  }
  return { station, towards, neighbours };
}

/**
 * Picks the next train heading from station `stationId` towards `towardsId` out of a wagons
 * response. A train is used only if the feed says it is arriving at this station from one of
 * its neighbours on the line; of those, the one bound for `towardsId` is the one coming from
 * the other side. The feed gives one train per track, so at most one qualifies.
 * Returns { arrivesIn, cars }, or null with `rejected` counting trains that failed the check.
 */
export function pickTrain(wagons, stationId, towardsId, neighbours) {
  let best = null;
  let rejected = 0;
  for (const group of Object.values(wagons?.data ?? {})) {
    if (!Array.isArray(group)) continue;
    for (const train of group) {
      if (!Number.isFinite(train?.arrivalTime)) continue;
      if (train.nextStation !== stationId || !neighbours.includes(train.prevStation)) {
        rejected++;
        continue;
      }
      if (train.prevStation === towardsId) continue; // the opposite platform's train
      if (!best || train.arrivalTime < best.arrivalTime) best = train;
    }
  }
  if (!best) return { train: null, rejected };
  const cars = Object.entries(best.wagons ?? {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, load]) => String(load));
  return { train: { arrivesIn: Math.max(0, Math.round(best.arrivalTime)), cars }, rejected };
}

/** Builds the request handler. Options exist so tests can point it at a mock upstream. */
export function createApp({
  api = process.env.METRO_API ?? 'https://prodapp.mosmetro.ru/api',
  userAgent = process.env.METRO_UA ?? 'metro-sign/1.0 (personal countdown display)',
  root = ROOT,
  now = () => Date.now(),
} = {}) {
  let schema = null; // { at, value }
  const arrivals = new Map(); // station id → { at, value }

  async function upstream(path) {
    let response;
    try {
      response = await fetch(`${api}${path}`, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (error) {
      const cause = error.cause?.code ?? error.cause?.message ?? error.name;
      throw new UpstreamError(`metro API unreachable (${cause})`);
    }
    if (!response.ok) throw new UpstreamError(`metro API answered ${response.status}`);
    try {
      return await response.json();
    } catch {
      throw new UpstreamError('metro API sent something that is not JSON');
    }
  }

  async function getSchema() {
    if (!schema || now() - schema.at > SCHEMA_TTL_MS) {
      const body = await upstream('/schema/v1.0');
      if (!Array.isArray(body?.data?.stations)) throw new UpstreamError('metro API schema has no station list');
      schema = { at: now(), value: body.data };
    }
    return schema.value;
  }

  async function getWagons(id) {
    const cached = arrivals.get(id);
    if (cached && now() - cached.at <= ARRIVALS_TTL_MS) return cached;
    const entry = { at: now(), value: await upstream(`/stations/v2/${id}/wagons`) };
    arrivals.set(id, entry);
    return entry;
  }

  async function handleArrivals(query) {
    const stationName = query.get('station');
    const towardsName = query.get('towards');
    if (!stationName || !towardsName) return [400, { error: 'station and towards are required' }];
    const found = resolveStations(await getSchema(), stationName, towardsName, query.get('line') ?? '');
    if (!found) return [404, { error: `no line has both "${stationName}" and "${towardsName}"` }];
    const { at, value } = await getWagons(found.station.id);
    const { train, rejected } = pickTrain(value, found.station.id, found.towards.id, found.neighbours);
    const body = {
      station: { id: found.station.id, name: found.station.name.ru },
      towards: { id: found.towards.id, name: found.towards.name.ru },
      arrivesIn: train ? train.arrivesIn : null,
      cars: train ? train.cars : [],
      age: now() - at, // milliseconds since this was read from the metro API
    };
    // Say why there is no time, so the page can show it.
    if (!train) body.note = rejected ? 'the metro feed has trains here it cannot place on this line' : 'the metro feed has no train for this platform';
    return [200, body];
  }

  async function serveFile(pathname, res, headOnly) {
    let relative;
    try {
      relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    } catch {
      return send(res, 400, { error: 'bad path' });
    }
    if (relative.split(/[/\\]/).some((part) => part.startsWith('.'))) return send(res, 404, { error: 'not found' });
    let file = join(root, relative);
    if (file !== root && !file.startsWith(root + sep)) return send(res, 404, { error: 'not found' });
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
      });
      res.end(headOnly ? undefined : body);
    } catch {
      send(res, 404, { error: 'not found' });
    }
  }

  function send(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(text),
      'Cache-Control': 'no-store',
    });
    res.end(text);
  }

  return async function app(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'GET only' });
    if (url.pathname === '/api/arrivals') {
      try {
        const [status, body] = await handleArrivals(url.searchParams);
        send(res, status, body);
      } catch (error) {
        if (!(error instanceof UpstreamError)) console.error(error);
        send(res, 502, { error: error instanceof UpstreamError ? error.message : 'proxy failed' });
      }
      return;
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    await serveFile(url.pathname, res, req.method === 'HEAD');
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8137);
  const host = process.env.HOST ?? '127.0.0.1';
  createServer(createApp()).listen(port, host, () => {
    console.log(`Metro sign: http://${host}:${port}/   live arrivals: http://${host}:${port}/?live=1`);
  });
}
