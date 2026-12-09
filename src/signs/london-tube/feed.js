// Live arrivals from Transport for London's Unified API (Powered by TfL Open Data): what to
// ask for, and how to read the answer. No key is needed, and a page may ask from anywhere.

import { stationName } from './names.js';

const API = 'https://api.tfl.gov.uk';

/** A station's id in TfL's data from the short code stations.js keeps. */
export const naptan = (code) => (/^\d/.test(code) ? code : `940GZZLU${code}`);

/** The address of a line's arrivals at a station: every platform, both directions. */
export const feedFor = (line, code) => `${API}/Line/${line}/Arrivals/${naptan(code)}`;

/** Text from UTF-8 bytes; the screen savers' JavaScript engines have no TextDecoder. */
export function textFromBytes(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let code = b;
    let more = 0;
    if (b >= 0xf0) [code, more] = [b & 0x07, 3];
    else if (b >= 0xe0) [code, more] = [b & 0x0f, 2];
    else if (b >= 0xc0) [code, more] = [b & 0x1f, 1];
    while (more-- > 0 && i < bytes.length) code = (code << 6) | (bytes[i++] & 0x3f);
    text += String.fromCodePoint(code);
  }
  return text;
}

/**
 * The trains for one direction of a line out of TfL's answer, soonest first:
 * [{ destination, due }] with due in epoch seconds.
 * predictions: the answer, parsed; line: the line's entry in stations.js; direction:
 * 'outbound' or 'inbound'; now: epoch seconds, for a prediction without a time of its own;
 * code: the station's, so that trains ending their journey there are left out (they are not
 * trains to anywhere: at a terminus TfL lists only those, and nothing of what leaves).
 * TfL leaves the direction off some predictions; those are told by their platform's name
 * ("Eastbound - Platform 2"). Throws if the answer is not a list.
 */
export function arrivalsFrom(predictions, line, direction, now, code = '') {
  if (!Array.isArray(predictions)) throw new Error("TfL's answer is not a list of arrivals");
  const words = line.directions[direction].words.map((word) => word.toLowerCase());
  const byTrain = new Map();
  for (const p of predictions) {
    if (!p || p.lineId !== line.id) continue;
    if (code && p.destinationNaptanId === naptan(code)) continue;
    const platform = String(p.platformName ?? '').toLowerCase();
    if (p.direction ? p.direction !== direction : !words.some((word) => platform.startsWith(word))) continue;
    const at = Date.parse(p.expectedArrival);
    const due = Number.isFinite(at) ? Math.floor(at / 1000) : Number.isFinite(p.timeToStation) ? now + p.timeToStation : NaN;
    if (!Number.isFinite(due)) continue;
    const destination = p.towards || stationName(p.destinationName ?? '') || 'Check Front Of Train';
    // A train can be listed once for each platform it might use: its soonest time is kept.
    const key = p.vehicleId ? `${p.vehicleId}/${destination}` : `${byTrain.size}`;
    if (!byTrain.has(key) || byTrain.get(key).due > due) byTrain.set(key, { destination, due });
  }
  return [...byTrain.values()].sort((a, b) => a.due - b.due);
}
