// The MTA's arrival times for the New York sign, on the page: the browser reads the MTA's
// real-time feed itself (it needs no key and may be read from any page) and picks out the
// trains for the sign's platforms.
//
// The feed is about 190 KB for the numbered lines and is fetched every 30 seconds, some 22 MB
// an hour. Between fetches the sign counts the same trains down by itself.
//
// The MTA's terms for its feeds (updated 13 March 2024, read 9 December 2026) bear on this:
//   - they ask that an app serve the data from a server of its own rather than straight from
//     the MTA's. This page does not do that: by the owner's decision each browser asks the
//     MTA directly, which is what lets live arrivals work on a page with no server behind it;
//   - data more than a minute behind has to be marked as such, so the sign shows the MTA's
//     trains only while their feed is fresher than that (index.js), and simulated ones otherwise;
//   - nothing may suggest the data is accurate or timely: the status line says so.

import { arrivalsAt, parseFeed } from './feed.js';

const INTERVAL = 30_000;
const FEEDS = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F';

/** The feed a platform's trains are in: the L has one of its own, the numbered lines share one. */
export const feedFor = (platform) => `${FEEDS}${platform.startsWith('L') ? 'gtfs-l' : 'gtfs'}`;

/**
 * Starts the live arrivals for a sign made by this folder's index.js; onChange is called when
 * they change. Returns what the page works with: { stop(), status, text() }.
 * `get` fetches a URL (for tests); it resolves to a Response.
 */
export function startLive(instance, onChange, get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })) {
  let timer = 0;
  let stopped = false;
  let error = 'connecting';
  let feedAge = null; // how old the MTA's feed was when it was read, in seconds
  const platforms = instance.platforms;
  const urls = [...new Set(platforms.map(feedFor))];

  async function poll() {
    clearTimeout(timer);
    try {
      const feeds = await Promise.all(
        urls.map(async (url) => {
          const response = await get(url);
          if (!response.ok) throw new Error(`the MTA's feed answered ${response.status}`);
          return parseFeed(new Uint8Array(await response.arrayBuffer()));
        }),
      );
      if (stopped) return;
      const now = Math.floor(Date.now() / 1000);
      const made = Math.min(...feeds.map((feed) => feed.timestamp));
      if (!made) throw new Error("the MTA's feed could not be read");
      error = null;
      feedAge = Math.max(0, now - made);
      const trains = feeds.flatMap((feed) => arrivalsAt(feed, platforms, now)).sort((a, b) => a.due - b.due);
      instance.setTrains(trains, made);
      onChange();
    } catch (problem) {
      if (stopped) return;
      error = problem.name === 'TimeoutError' ? "no answer from the MTA's feed" : problem.message;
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
      const where = platforms.join(', ');
      if (instance.isLive(Date.now())) return `Arrival times from the MTA's feed; they may not be accurate (${where})`;
      if (!error && feedAge !== null && feedAge > 60) return `Simulating: the MTA's feed is ${Math.round(feedAge / 60)} min behind (${where})`;
      return `No MTA data, simulating (${where}: ${error ?? 'no recent answer'})`;
    },
  };
}
