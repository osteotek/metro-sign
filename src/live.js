// Live arrivals: asks the local proxy (server.mjs) when the next train is due.
//
// The feed never drives the screen directly. It only corrects the simulated schedule's next
// arrival, so when the proxy or the metro API is unavailable the simulation simply carries on.

/** Lines that close on themselves, so the first and last stations in the list are neighbours. */
const CIRCULAR = new Set(['5', '11', '14']);

/**
 * Where a sign pointing towards `towards` hangs: the neighbouring station on the same line.
 * By default that is the station before it in line order (after it for the first station);
 * `platform` names the other neighbour, or any station, explicitly.
 * Returns { line, station, towards } with Russian names, or null if the line has no such station.
 */
export function platformFor(lines, lineId, towards, platform) {
  const line = lines.find((l) => l.id === lineId);
  if (!line) return null;
  const names = line.stations.map(([ru]) => ru);
  const at = names.indexOf(towards);
  if (at < 0) return null;
  if (platform) return names.includes(platform) && platform !== towards ? { line: line.name, station: platform, towards } : null;
  let before = at - 1;
  if (before < 0) before = CIRCULAR.has(line.id) ? names.length - 1 : at + 1;
  return names[before] ? { line: line.name, station: names[before], towards } : null;
}

export class LiveFeed {
  /**
   * target: { line, station, towards } from platformFor().
   * onArrival(arrivalMs, cars) is called after every successful poll that names a train; cars
   * is how full each of its cars is, when the feed says.
   */
  constructor({ target, onArrival, endpoint = '/api/arrivals', interval = 10_000, staleAfter = 30_000 }) {
    this.target = target;
    this.onArrival = onArrival;
    this.endpoint = endpoint;
    this.interval = interval;
    this.staleAfter = staleAfter;
    this.lastSuccess = 0;
    this.error = 'connecting';
    this.note = null; // why the last answer carried no arrival time, if it did not
    this.timer = 0;
    this.stopped = true;
  }

  /** 'live' while a poll has succeeded recently, otherwise 'offline'. */
  get status() {
    return Date.now() - this.lastSuccess <= this.staleAfter ? 'live' : 'offline';
  }

  start() {
    this.stopped = false;
    this.poll();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  async poll() {
    clearTimeout(this.timer);
    try {
      const query = new URLSearchParams(this.target);
      const response = await fetch(`${this.endpoint}?${query}`, { signal: AbortSignal.timeout(9000), cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? `proxy answered ${response.status}`);
      if (this.stopped) return;
      this.lastSuccess = Date.now();
      this.error = null;
      this.note = Number.isFinite(body.arrivesIn) ? null : (body.note ?? 'no train reported');
      if (this.note === null) this.onArrival(Date.now() - (body.age ?? 0) + body.arrivesIn * 1000, Array.isArray(body.cars) ? body.cars : []);
    } catch (error) {
      if (this.stopped) return;
      this.error = error.name === 'TimeoutError' ? 'no answer from the proxy' : error.message;
    }
    if (!this.stopped) this.timer = setTimeout(() => this.poll(), this.interval);
  }
}
