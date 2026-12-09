// Live departures for the Berlin sign, on the page: the browser asks v6.bvg.transport.rest
// itself, every 30 seconds, for the station's U-Bahn departures (about 20 KB), and the sign
// counts the trains down in between. The service is unofficial (see feed.js); the status line
// says so.

import { departuresFrom, feedFor } from './feed.js';

const INTERVAL = 30_000;

/**
 * Starts the live departures for a sign made by this folder's index.js; onChange is called
 * when they change. Returns what the page works with: { stop(), status, text() }.
 * `get` fetches a URL (for tests); it resolves to a Response.
 */
export function startLive(instance, onChange, get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })) {
  let timer = 0;
  let stopped = false;
  let error = 'connecting';
  const { line, code, track, place } = instance;
  const url = feedFor(code);
  const where = `${line}, ${place.station}, Gleis ${track}`;

  async function poll() {
    clearTimeout(timer);
    try {
      const response = await get(url);
      if (!response.ok) throw new Error(`the service answered ${response.status}`);
      const trains = departuresFrom(await response.json(), line, track);
      if (stopped) return;
      instance.setTrains(trains, Math.floor(Date.now() / 1000));
      error = trains.length ? null : 'no departures listed for this platform';
      onChange();
    } catch (problem) {
      if (stopped) return;
      error = problem.name === 'TimeoutError' ? 'no answer from the service' : problem.message;
    }
    if (!stopped) timer = setTimeout(poll, INTERVAL);
  }
  poll();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      instance.setTrains(null);
    },
    get status() {
      return instance.isLive(Date.now()) ? 'live' : 'offline';
    },
    text() {
      if (instance.isLive(Date.now())) return `Live departures from transport.rest, an unofficial service (${where})`;
      return `No live departures, simulating (${where}: ${error ?? 'no recent answer'})`;
    },
  };
}
