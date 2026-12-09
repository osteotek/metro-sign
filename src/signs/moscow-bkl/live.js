// Live car loads: asks the local proxy (server.mjs) how full the cars were on the train the
// metro's feed last heard from on its way to this platform.
//
// The feed has no arrival times (README, "What the real feed gives"), so the countdown stays
// simulated; when the proxy or the metro API is unavailable the car loads are simulated too.

import { CIRCULAR } from './service.js';
import { LINES } from './stations.js';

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
   * onCars(cars) is called after every successful poll: how full each car of that train was
   * ('low' | 'medium' | 'mediumHigh' | 'high', first to last), or null when the feed has no train.
   */
  constructor({ target, onCars, endpoint = '/api/train', interval = 10_000, staleAfter = 30_000 }) {
    this.target = target;
    this.onCars = onCars;
    this.endpoint = endpoint;
    this.interval = interval;
    this.staleAfter = staleAfter;
    this.lastSuccess = 0;
    this.error = 'connecting';
    this.note = null; // why the last answer named no train, if it did not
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
      const cars = Array.isArray(body.cars) && body.cars.length ? body.cars : null;
      this.note = cars ? null : (body.note ?? 'no train reported');
      this.onCars(cars);
    } catch (error) {
      if (this.stopped) return;
      this.error = error.name === 'TimeoutError' ? 'no answer from the proxy' : error.message;
    }
    if (!this.stopped) this.timer = setTimeout(() => this.poll(), this.interval);
  }
}

/**
 * Starts the live car loads for a sign made by this folder's index.js; onChange is called when
 * they change. Returns what the page works with: { stop(), status, text() }.
 */
export function startLive(instance, onChange) {
  const target = platformFor(LINES, instance.station.line, instance.station.names.ru, instance.platform);
  if (!target) {
    return { stop() {}, status: 'simulation', text: () => 'Симуляция · Simulated (this station is not in the list for its line)' };
  }
  const feed = new LiveFeed({
    target,
    onCars: (cars) => {
      instance.setCars(cars);
      onChange();
    },
  });
  feed.start();
  const where = `${target.station} → ${target.towards}`;
  return {
    stop() {
      feed.stop();
      instance.setCars(null);
    },
    get status() {
      return feed.status;
    },
    text() {
      if (feed.status === 'live' && feed.note) return `Симуляция: в данных метро нет поезда · Simulating: ${feed.note} (${where})`;
      if (feed.status === 'live') return `Загруженность вагонов из данных метро, время — симуляция · Car loads from the metro, times simulated (${where})`;
      return `Нет данных метро, идёт симуляция · No metro data, simulating (${where}: ${feed.error ?? 'no recent answer'})`;
    },
  };
}
