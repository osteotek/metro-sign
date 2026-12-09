// Transport for London's arrival predictions for the London sign, on the page: the browser
// asks TfL's Unified API itself (no key is needed, and it answers a page from anywhere) for
// the chosen line's arrivals at the chosen station, every 30 seconds — about 5 to 40 KB each
// time. Between answers the sign counts the same trains down by itself.
//
// TfL's terms for this data (its Transport Data Service terms, read as archived on 24 May
// 2024) ask that "Powered by TfL Open Data" be shown where the data is used — the status line
// does — and allow up to 500 requests a minute; this makes two.

import { arrivalsFrom, feedFor } from './feed.js';

const INTERVAL = 30_000;

/**
 * Starts the live arrivals for a sign made by this folder's index.js; onChange is called when
 * they change. Returns what the page works with: { stop(), status, text() }.
 * `get` fetches a URL (for tests); it resolves to a Response.
 */
export function startLive(instance, onChange, get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })) {
  let timer = 0;
  let stopped = false;
  let error = 'connecting';
  const { line, code, direction, place } = instance;
  const url = feedFor(line.id, code);
  const where = `${line.name} line, ${place.station}, ${line.directions[direction].name.toLowerCase()}`;

  async function poll() {
    clearTimeout(timer);
    try {
      const response = await get(url);
      if (!response.ok) throw new Error(`TfL answered ${response.status}`);
      const predictions = await response.json();
      if (stopped) return;
      const now = Math.floor(Date.now() / 1000);
      const trains = arrivalsFrom(predictions, line, direction, now, code);
      instance.setTrains(trains, now);
      error = trains.length ? null : 'TfL lists no trains for this platform';
      onChange();
    } catch (problem) {
      if (stopped) return;
      error = problem.name === 'TimeoutError' ? 'no answer from TfL' : problem.message;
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
      if (instance.isLive(Date.now())) return `Live arrivals · Powered by TfL Open Data (${where})`;
      return `No TfL data, simulating (${where}: ${error ?? 'no recent answer'})`;
    },
  };
}
