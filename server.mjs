#!/usr/bin/env node
// Serves the signs, proxies the Moscow Metro app's car-load feed, and relays the MTA's
// real-time subway feed for the New York sign.
//
//   node server.mjs            → http://127.0.0.1:8137/?live=1            (Moscow, car loads)
//                                http://127.0.0.1:8137/?sign=nyc&live=1   (New York, real arrivals)
//
// Environment:
//   PORT, HOST   where to listen (default 8137 on 127.0.0.1)
//   METRO_API    upstream base URL (default https://prodapp.mosmetro.ru/api)
//   METRO_UA     User-Agent sent upstream (default identifies this project)
//   MTA_FEED     the MTA's real-time feed for the numbered lines (default below)
// If the upstream certificate is not trusted on this machine, point Node's own
// NODE_EXTRA_CA_CERTS at the missing CA file; certificate checks are never switched off here.
//
// The upstream API is undocumented. Read from a server in Russia on 2026-12-08:
//   GET {api}/schema/v1.0            { data: { stations: [{ id, name: { ru }, lineId }], lines: [{ id, name: { ru } }],
//                                              connections: [{ stationFromId, stationToId }] } }
//   GET {api}/stations/v2/{n}/wagons { data: { <from>: [{ id, way, prevStation, nextStation, arrivalTime, wagons: { 1: 'low', … } }] } }
// What the second one turned out to be (README, "What the real feed gives"):
//   - {n}, prevStation and nextStation are not the schema's station ids. The feed numbers stations
//     its own way; feed-numbers.json is that numbering as far as it has been worked out.
//   - Each entry is the last train the feed heard from on the stretch prevStation → nextStation,
//     with how full its cars were. It can be minutes or an hour old, and nothing says which.
//   - The API's servers hold different trains for one stretch and answer in turn; settle()
//     keeps the proxy's answer from flipping between them.
//   - arrivalTime is not a time to arrival: it is one number per prevStation, the same for both
//     directions, and it does not count down. It is ignored here.
// So the proxy passes on car loads only. Everything that depends on the upstream shape is in
// resolveStations(), feedNumbers() and pickTrain(). The API describes itself at {api}/v3/api-docs
// (40 methods on 2026-12-08, none with arrival times; GET {api}/stations/v1/wagons is the same
// feed for the whole network in one answer).

import { arrivalsAt, parseFeed } from './src/signs/nyc-irt/feed.js';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCHEMA_TTL_MS = 6 * 60 * 60 * 1000;
const ARRIVALS_TTL_MS = 5000;
// The MTA's terms for its feeds do not allow an app to hand the data to its users straight from
// the MTA's servers: it has to be fetched to another server, which the app then asks. That is
// this one. The MTA rebuilds its feed about every 15 seconds; one copy is kept that long and
// shared by everyone asking, so its servers see one request however many signs are open.
const MTA_TTL_MS = 15_000;
const MTA_FEED = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs';
const REMEMBER_MS = 30 * 60 * 1000; // how long a train counts as already seen on a stretch
const KEEP_MS = 5 * 60 * 1000; // how long a train stays on show after the feed last named it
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

/** The feed's own station numbers: "<line>|<station>" (as nameKey spells them) → number. */
const FEED = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, 'feed-numbers.json'), 'utf8'))).map(([number, [line, station]]) => [
    `${nameKey(line)}|${nameKey(station)}`,
    Number(number),
  ]),
);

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
 * The feed's numbers for a station found by resolveStations(): its own, and those of the
 * stations a train bound for `towards` can arrive from (its other neighbours on the line).
 * Returns { station, from } where station is null if the feed's number for it is not known.
 */
export function feedNumbers(schema, { station, towards, neighbours }, table = FEED) {
  const byId = new Map((schema.stations ?? []).map((s) => [s.id, s]));
  const lineName = (schema.lines ?? []).find((l) => l.id === station.lineId)?.name?.ru;
  const numberOf = (id) => table.get(`${nameKey(lineName)}|${nameKey(byId.get(id)?.name?.ru)}`) ?? null;
  return {
    station: numberOf(station.id),
    from: neighbours.filter((id) => id !== towards.id).map(numberOf).filter((n) => n !== null),
  };
}

/**
 * Picks, out of a wagons response for feed station `station`, the train last heard from on its
 * way there from one of the feed stations in `from`. Returns { id, cars } or null; cars is how
 * full each car was, first to last.
 */
export function pickTrain(wagons, station, from) {
  for (const group of Object.values(wagons?.data ?? {})) {
    if (!Array.isArray(group)) continue;
    for (const train of group) {
      if (train?.nextStation !== station || !from.includes(train.prevStation)) continue;
      const cars = Object.entries(train.wagons ?? {})
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, load]) => String(load));
      if (cars.length) return { id: String(train.id ?? ''), cars };
    }
  }
  return null;
}

/** Builds the request handler. Options exist so tests can point it at a mock upstream. */
export function createApp({
  api = process.env.METRO_API ?? 'https://prodapp.mosmetro.ru/api',
  userAgent = process.env.METRO_UA ?? 'metro-sign/1.0 (personal countdown display)',
  mta = process.env.MTA_FEED ?? MTA_FEED,
  root = ROOT,
  now = () => Date.now(),
} = {}) {
  let schema = null; // { at, value }
  const wagons = new Map(); // feed station number → { at, value }
  const shown = new Map(); // stretch → the train on show for it, and the trains named for it lately (see settle)
  let subway = null; // { at, feed }: the MTA's feed as last read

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
    const cached = wagons.get(id);
    if (cached && now() - cached.at <= ARRIVALS_TTL_MS) return cached;
    const entry = { at: now(), value: await upstream(`/stations/v2/${id}/wagons`) };
    wagons.set(id, entry);
    return entry;
  }

  /**
   * The train to show for a stretch, given the one the feed named just now (or null). The API's
   * servers answer in turn and name different trains for the same stretch, so the answer would
   * flip between them on every request. A train replaces the one on show only if it has not
   * been named for this stretch in the last half hour; a train the feed stops naming is kept
   * for a few minutes, since one server may simply not have it.
   */
  function settle(key, train) {
    const t = now();
    const state = shown.get(key) ?? shown.set(key, { train: null, at: 0, seen: new Map() }).get(key);
    for (const [id, at] of state.seen) if (t - at > REMEMBER_MS) state.seen.delete(id);
    if (state.train && t - state.at > KEEP_MS) state.train = null;
    if (train) {
      const isNew = !state.seen.has(train.id);
      state.seen.set(train.id, t);
      if (isNew || !state.train || state.train.id === train.id) {
        state.train = train;
        state.at = t;
      }
    }
    return state.train;
  }

  async function handleTrain(query) {
    const stationName = query.get('station');
    const towardsName = query.get('towards');
    if (!stationName || !towardsName) return [400, { error: 'station and towards are required' }];
    const schemaNow = await getSchema();
    const found = resolveStations(schemaNow, stationName, towardsName, query.get('line') ?? '');
    if (!found) return [404, { error: `no line has both "${stationName}" and "${towardsName}"` }];
    const body = {
      station: { id: found.station.id, name: found.station.name.ru },
      towards: { id: found.towards.id, name: found.towards.name.ru },
      train: null, // the feed's name for the train last heard from on its way to this platform
      cars: [], // how full its cars were
      age: 0, // milliseconds since this was read from the metro API
    };
    // Say why there is nothing, so the page can show it.
    const numbers = feedNumbers(schemaNow, found);
    if (found.neighbours.every((id) => id === found.towards.id)) return [200, { ...body, note: 'trains for this platform start here, so the feed has none on their way to it' }];
    if (numbers.station === null || !numbers.from.length) return [200, { ...body, note: "the metro feed's number for this station is not known" }];
    const { at, value } = await getWagons(numbers.station);
    const train = settle(`${numbers.station}|${numbers.from}`, pickTrain(value, numbers.station, numbers.from));
    body.age = now() - at;
    if (!train) return [200, { ...body, note: 'the metro feed has no train for this platform' }];
    return [200, { ...body, train: train.id, cars: train.cars }];
  }

  /** The MTA's feed for the numbered lines, read at most once every MTA_TTL_MS. */
  async function getSubway() {
    if (subway && now() - subway.at <= MTA_TTL_MS) return subway;
    let response;
    try {
      response = await fetch(mta, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    } catch (error) {
      throw new UpstreamError(`MTA feed unreachable (${error.cause?.code ?? error.cause?.message ?? error.name})`);
    }
    if (!response.ok) throw new UpstreamError(`MTA feed answered ${response.status}`);
    let feed;
    try {
      feed = parseFeed(new Uint8Array(await response.arrayBuffer()));
    } catch {
      throw new UpstreamError('MTA feed could not be read');
    }
    if (!feed.timestamp) throw new UpstreamError('MTA feed could not be read');
    subway = { at: now(), feed };
    return subway;
  }

  /**
   * /api/nyc/arrivals?stops=635N,635S → the trains due at those platforms, soonest first:
   * { trains: [{ route, destination, direction, due }], age } — destination a stop id, due in
   * epoch seconds, age the seconds since the MTA made the feed these come from.
   */
  async function handleArrivals(query) {
    const stops = (query.get('stops') ?? '').split(',').filter((stop) => /^[A-Z0-9]{3}[NS]$/.test(stop));
    if (!stops.length || stops.length > 4) return [400, { error: 'stops must be one to four platform ids such as 635N' }];
    const { feed } = await getSubway();
    const seconds = Math.floor(now() / 1000);
    return [200, { trains: arrivalsAt(feed, stops, seconds).slice(0, 12), age: Math.max(0, seconds - feed.timestamp) }];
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
    const handler = { '/api/train': handleTrain, '/api/nyc/arrivals': handleArrivals }[url.pathname];
    if (handler) {
      try {
        const [status, body] = await handler(url.searchParams);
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
    console.log(`Metro sign: http://${host}:${port}/   with car loads from the metro: http://${host}:${port}/?live=1   New York with real arrivals: http://${host}:${port}/?sign=nyc&live=1`);
  });
}
