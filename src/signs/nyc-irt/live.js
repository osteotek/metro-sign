// Real arrivals for the New York sign, on the page: asks server.mjs, which reads the MTA's
// real-time feed and answers with just the trains for the sign's platforms.
//
// Between answers the sign counts the same trains down by itself; if the answers stop, it goes
// back to simulated trains after two minutes (see index.js).

const INTERVAL = 30_000;

/**
 * Starts the live arrivals for a sign made by this folder's index.js; onChange is called when
 * they change. Returns what the page works with: { stop(), status, text() }.
 */
export function startLive(instance, onChange, endpoint = '/api/nyc/arrivals') {
  let timer = 0;
  let stopped = false;
  let error = 'connecting';
  let feedAge = null; // seconds between the MTA making its feed and the server reading it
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
      instance.setTrains(body.trains ?? [], Math.floor(Date.now() / 1000));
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
      if (instance.isLive(Date.now())) {
        // The MTA asks that data more than a minute old be marked as such.
        const old = feedAge !== null && feedAge > 60 ? `, ${Math.round(feedAge / 60)} min old` : '';
        return `Real arrivals from the MTA (${platforms}${old})`;
      }
      return `No MTA data, simulating (${platforms}: ${error ?? 'no recent answer'})`;
    },
  };
}
