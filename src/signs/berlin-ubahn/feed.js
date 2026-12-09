// Live departures for the Berlin sign, from v6.bvg.transport.rest: what to ask for, and how to
// read the answer.
//
// That service is not BVG's or VBB's: it is run by a volunteer and wraps the API of BVG's own
// app. It needs no key, answers a page from anywhere, and allows 100 requests a minute; it
// states no terms and makes no promise to stay. VBB's official departures API needs a key
// given on request, and its open realtime feed was empty when tried (10 December 2026), so
// this is the only source that works without a key.

import { plainName } from './names.js';

const API = 'https://v6.bvg.transport.rest';

/** The address of a station's U-Bahn departures for the next half hour. code: the station's, as stations.js keeps it. */
export const feedFor = (code) =>
  `${API}/stops/900${code}/departures?duration=30&subway=true&suburban=false&tram=false&bus=false&ferry=false&express=false&regional=false&remarks=false&pretty=false`;

/**
 * The trains of one line from one track out of the service's answer, soonest first:
 * [{ line, destination, due }] with due in epoch seconds.
 * answer: the answer, parsed: { departures: [{ when, line: { name }, direction, platform }] };
 * a train that is cancelled has no `when` and is left out. Throws if it has no list.
 */
export function departuresFrom(answer, line, track) {
  const list = Array.isArray(answer) ? answer : answer?.departures;
  if (!Array.isArray(list)) throw new Error('the answer has no list of departures');
  const trains = [];
  for (const d of list) {
    if (!d || d.cancelled || d.line?.name !== line) continue;
    if (String(d.platform ?? d.plannedPlatform ?? '').match(/^\d+/)?.[0] !== track) continue;
    const at = Date.parse(d.when ?? '');
    if (!Number.isFinite(at)) continue;
    trains.push({ line, destination: plainName(d.direction ?? d.destination?.name ?? ''), due: Math.floor(at / 1000) });
  }
  return trains.sort((a, b) => a.due - b.due);
}
