// The MTA's arrival times for the New York sign, on the page: asks server.mjs, which reads the
// MTA's real-time feed and answers with just the trains for the sign's platforms.
//
// The MTA's terms for its feeds (read 9 December 2026; updated 13 March 2024) shape this:
//   - an app may not hand the data to its users straight from the MTA's servers, so the page
//     asks the server it came from, never the MTA;
//   - data more than a minute behind has to be marked as such, so the sign shows the MTA's
//     trains only while they are fresher than that (index.js), and simulated ones otherwise;
//   - nothing may suggest the data is accurate or timely, or that the MTA is serving it.
// Between answers the sign counts the same trains down by itself.

const INTERVAL = 15_000; // the server keeps the feed for as long, and the feed is rebuilt as often

/**
 * Starts the live arrivals for a sign made by this folder's index.js; onChange is called when
 * they change. Returns what the page works with: { stop(), status, text() }.
 */
export function startLive(instance, onChange, endpoint = '/api/nyc/arrivals') {
  let timer = 0;
  let stopped = false;
  let error = 'connecting';
  let feedAge = null; // how old the MTA's feed was when the server answered, in seconds
  const platforms = instance.platforms.join(',');

  async function poll() {
    clearTimeout(timer);
    try {
      const response = await fetch(`${endpoint}?stops=${platforms}`, { signal: AbortSignal.timeout(12_000), cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? `the server answered ${response.status}`);
      if (stopped) return;
      error = null;
      feedAge = body.age ?? null;
      instance.setTrains(body.trains ?? [], Math.floor(Date.now() / 1000) - (feedAge ?? 0));
      onChange();
    } catch (problem) {
      if (stopped) return;
      error = problem.name === 'TimeoutError' ? 'no answer from the server' : problem.message;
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
      if (instance.isLive(Date.now())) return `Arrival times obtained from the MTA's feed by this server; they may not be accurate (${platforms})`;
      if (!error && feedAge !== null && feedAge > 60) return `Simulating: the MTA's feed is ${Math.round(feedAge / 60)} min behind (${platforms})`;
      return `No MTA data, simulating (${platforms}: ${error ?? 'no recent answer'})`;
    },
  };
}
