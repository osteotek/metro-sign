// The screen savers' side of the signs: everything a native host asks the shared code for.
// Bundled into one script by tools/bundle.mjs and run in an embedded JavaScript engine
// (JavaScriptCore on macOS, Jint on Windows), so no browser APIs.
//
// A host keeps its settings as names and text values and hands them over as they are; which
// names mean what is decided here, so that both hosts agree:
//
//   sign                       which sign (see src/signs/index.js); absent: the Moscow one
//   line, station              the station, for every display
//   line.2, station.2          a station of its own for the second display, and so on
//   headway, brightness, …     the sign's options, by key
//   live                       '1' for live data, where the sign has it for screen savers
//
// The Moscow sign's names stand as they are (they are what earlier versions stored); another
// sign's carry its id in front: nyc.line, nyc.station, nyc.direction, …

import { bytesFromBase64 } from '../src/core/base64.js';
import { Framebuffer } from '../src/core/framebuffer.js';
import { optionsForDialog } from '../src/core/options.js';
import { SIGNS, signById } from '../src/signs/index.js';

const MAX_DISPLAYS = 8;
const prefix = (sign) => (sign === SIGNS[0] ? '' : `${sign.id}.`);
// Live data in a screen saver: only for a sign that says its host can fetch it, and only if asked for.
const offersLive = (sign) => Boolean(sign.live && sign.live.savers);
const wantsLive = (sign, stored) => offersLive(sign) && String(stored[`${prefix(sign)}live`]) === '1';

let instance = null;
let fb = null;

/** The signs on offer: [{ id, name }]. */
export function signs() {
  return SIGNS.map((sign) => ({ id: sign.id, name: sign.name }));
}

/**
 * Every name a host may have values stored under, so that it can fetch them without knowing
 * what they mean.
 */
export function storedNames() {
  const names = ['sign'];
  for (const sign of SIGNS) {
    const p = prefix(sign);
    names.push(`${p}line`, `${p}station`, ...sign.options.map((option) => p + option.key));
    if (offersLive(sign)) names.push(`${p}live`);
    for (let display = 1; display <= MAX_DISPLAYS; display++) names.push(`${p}line.${display}`, `${p}station.${display}`);
  }
  return names;
}

/** What a sign's create() is given for a display (1, 2, …; 0: the shared station) out of the stored values. */
function rawFor(sign, stored, display) {
  const p = prefix(sign);
  const raw = {};
  for (const option of sign.options) {
    if (stored[p + option.key] !== undefined) raw[option.key] = stored[p + option.key];
  }
  const own = display > 0 && stored[`${p}line.${display}`] !== undefined && stored[`${p}station.${display}`] !== undefined;
  const line = own ? stored[`${p}line.${display}`] : stored[`${p}line`];
  const station = own ? stored[`${p}station.${display}`] : stored[`${p}station`];
  if (line !== undefined) raw.line = line;
  if (station !== undefined) raw.station = station;
  return raw;
}

/**
 * Chooses what the sign shows on a display, from the host's stored values. Anything unknown
 * falls back to the sign's default. fixed freezes the sign for testing: 'MM:SS', 'none' for a
 * train at the platform, or 'closed' for the hours with no trains.
 * Returns {
 *   sign, line, station: what was chosen,
 *   width, height: the LED matrix,
 *   housing: the box around it, in LED pitches (see a sign's index.js),
 *   palette: the colour of every palette index in the frames ('' for index 0, off),
 *   live: null, or { urls, interval } when live data is asked for: the host fetches every
 *         address every `interval` seconds and hands what it got to feed()
 * }
 */
export function configure(stored = {}, display = 1, fixed = '') {
  const sign = signById(stored.sign);
  const raw = rawFor(sign, stored, display);
  if (fixed) raw.fixed = fixed;
  instance = sign.create(raw);
  fb = new Framebuffer(instance.panel.width, instance.panel.height);
  return {
    sign: sign.id,
    line: instance.place.group,
    station: instance.place.station,
    width: instance.panel.width,
    height: instance.panel.height,
    housing: instance.housing,
    palette: instance.palette.map((color) => color ?? ''),
    live: wantsLive(sign, stored) && !fixed ? { urls: instance.liveFeeds, interval: instance.liveInterval } : null,
  };
}

/**
 * Live data as the host fetched it: one base64 text per address of configure()'s live.urls, in
 * that order, fetched at nowMs. Returns '' if the sign took it, or why not; a sign that cannot
 * use what it is given goes on showing simulated trains.
 */
export function feed(bodies, nowMs) {
  if (!instance || !instance.takeFeeds) return 'this sign has no live data';
  try {
    instance.takeFeeds(bodies.map(bytesFromBase64), nowMs);
    return '';
  } catch (error) {
    return String(error.message ?? error);
  }
}

/**
 * The LED matrix at time nowMs (epoch milliseconds).
 * Returns { data, sliding, clock }: data is a Uint8Array of width × height palette indices (0
 * off; the rest as in configure()'s palette); sliding says something on the sign is moving, so
 * ask again soon rather than next second; clock is null, or for a housing with a clock
 * { key, hands }: the two hands as polygons in LED pitches, and a key that changes when they move.
 */
export function frame(nowMs) {
  if (!instance) configure();
  const { sliding, clock } = instance.frame(fb, nowMs);
  return { data: fb.data, sliding, clock: clock ?? null };
}

/**
 * What a settings dialog shows for a sign (the stored one unless signId names another), given
 * the stored values and how many displays there are:
 * {
 *   signs: [{ id, name }], sign: the one shown,
 *   groupLabel: what its groups of stations are ('Line'),
 *   groups: [{ id, title, stations: [name, …] }],
 *   places: [{ group, station }, …]: the shared station first, then each display's own or null,
 *   options: [{ key, kind: 'choice' | 'check' | 'text', label, value, on, off, max, choices: [{ value, label }] }],
 *   worded: whether the choices depend on the shared station (see wording()),
 *   credit: a line to show with the sign's settings (whose data it uses), or ''
 * }
 */
export function dialog(stored = {}, displays = 1, signId = stored.sign) {
  const sign = signById(signId);
  const p = prefix(sign);
  const shared = sign.create(rawFor(sign, stored, 0));
  const places = [shared.place];
  for (let display = 1; display <= displays; display++) {
    const line = stored[`${p}line.${display}`];
    const station = stored[`${p}station.${display}`];
    places.push(line !== undefined && station !== undefined ? { group: line, station } : null);
  }
  return {
    signs: signs(),
    sign: sign.id,
    groupLabel: sign.groupLabel,
    // A group is listed by what is written on its badge and its name; by its name alone where nothing is.
    groups: sign.places().map((group) => ({ id: group.id, title: (group.badge ?? group.id) === '' ? group.name : `${group.badge ?? group.id} · ${group.name}`, stations: group.stations.map((s) => s.name) })),
    places,
    options: [...liveOption(sign, stored), ...optionsForDialog(optionsOf(sign, shared.place.group, shared.place.station), shared.values)],
    // Whether the options' choices follow the shared station: the dialog then asks wording()
    // for them again whenever that station or its group changes.
    worded: Boolean(sign.optionsFor),
    // A line the sign's data asks to be shown with it, or ''.
    credit: sign.credit ?? '',
  };
}

/** A sign's options as they read for one of its groups (a line) and stations. */
const optionsOf = (sign, group, station) => (sign.optionsFor ? sign.optionsFor(group, station) : sign.options);

/**
 * A sign's choices as they are for a station, for a dialog to put in the lists it already
 * shows: { optionKey: [{ value, label }, …] }. Only where dialog()'s `worded` is true do they
 * differ from station to station: other words (London's directions) or other choices
 * (Berlin's platforms).
 */
export function wording(signId, group, station) {
  const lists = {};
  for (const option of optionsOf(signById(signId), group, station)) {
    if (option.kind === 'choice') lists[option.key] = option.choices.map(([value, label]) => ({ value, label }));
  }
  return lists;
}

/** The simulated-or-live choice as a dialog option, for a sign whose live data a screen saver can show. */
function liveOption(sign, stored) {
  if (!offersLive(sign)) return [];
  const { label, simulated, live } = sign.live;
  return [{ key: 'live', kind: 'choice', label, value: wantsLive(sign, stored) ? '1' : '0', on: '1', off: '0', choices: [{ value: '0', label: simulated }, { value: '1', label: live }] }];
}

/**
 * What to keep after a dialog is accepted. places: as in dialog(), the shared station first;
 * values: each option's value by key. Returns { set: { name: text }, remove: [name, …] }: a
 * display keeps a station of its own only if it differs from the shared one.
 */
export function storing(signId, places, values) {
  const sign = signById(signId);
  const p = prefix(sign);
  const set = { sign: sign.id, [`${p}line`]: places[0].group, [`${p}station`]: places[0].station };
  for (const option of sign.options) {
    if (values[option.key] !== undefined) set[p + option.key] = String(values[option.key]);
  }
  if (offersLive(sign) && values.live !== undefined) set[`${p}live`] = String(values.live) === '1' ? '1' : '0';
  const remove = [];
  for (let display = 1; display <= MAX_DISPLAYS; display++) {
    const own = places[display];
    if (own && (own.group !== places[0].group || own.station !== places[0].station)) {
      set[`${p}line.${display}`] = own.group;
      set[`${p}station.${display}`] = own.station;
    } else remove.push(`${p}line.${display}`, `${p}station.${display}`);
  }
  return { set, remove };
}
