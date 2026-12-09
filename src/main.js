// The page: one sign from src/signs, drawn on a canvas inside a housing built from the sign's
// own description, with a chooser for its stations and a panel for its settings.

import { Framebuffer } from './core/framebuffer.js';
import { LedRenderer } from './core/led-renderer.js';
import { ledPitch } from './core/layout.js';
import { pictureBits } from './core/picture.js';
import { badgeIconURL } from './favicon.js';
import { SIGNS, signById } from './signs/index.js';

// Live data is each sign's own business, and the page's alone: loaded only when asked for.
const LIVE = {
  moscow: () => import('./signs/moscow-bkl/live.js'),
  nyc: () => import('./signs/nyc-irt/live.js'),
  london: () => import('./signs/london-tube/live.js'),
  berlin: () => import('./signs/berlin-ubahn/live.js'),
};

const SIGN_KEY = 'metro-sign.sign';

function stored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null; // storage blocked or corrupted: start from the defaults
  }
}

function keep(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: the address still carries the choice
  }
}

const q = new URLSearchParams(location.search);
// The sign in the address wins; otherwise the one chosen last time; otherwise the Moscow one.
const sign = signById(q.get('sign') ?? stored(SIGN_KEY) ?? undefined);
// What the browser remembers is kept per sign; the Moscow sign's names are the ones it always had.
const storageKey = (what) => (sign === SIGNS[0] ? `metro-sign.${what}` : `metro-sign.${sign.id}.${what}`);

/** The station chosen last time, as address names and values. Older versions kept it differently. */
function storedPlace() {
  const saved = stored(storageKey('station'));
  if (!saved || typeof saved !== 'object') return {};
  if ('nameEn' in saved) return { name: saved.name, name_en: saved.nameEn, line: saved.line, color: String(saved.color ?? '').replace(/^#/, '') };
  return saved;
}

/**
 * Everything the sign is asked for, by address name: remembered settings, then the remembered
 * station (unless the address names one), then the address itself.
 */
function readRaw() {
  const raw = { ...(stored(storageKey('settings')) ?? {}) };
  if (!q.has(sign.placeAnchor)) Object.assign(raw, storedPlace());
  for (const [name, value] of q) raw[name] = value;
  return raw;
}

const raw = readRaw();
// The page's own switches, which no sign needs to know about.
const page = {
  seams: q.get('seams') === '1',
  // Live data instead of simulated: a setting like the others (address, then what was remembered), off unless asked for.
  live: raw.live === '1' || raw.live === true,
  awake: q.get('awake') !== '0', // keep the screen from dimming while the sign is showing
  // Turn the sign a quarter turn to fill an upright phone: '1' always, '0' never, otherwise automatic.
  rotate: q.get('rotate') === '1' ? true : q.get('rotate') === '0' ? false : null,
  // Testing aid: ?at=2023-03-04T17:06 freezes the clock (a sign's ?fixed= freezes its trains).
  at: q.get('at'),
};

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const instance = sign.create(raw, new Set(q.keys()));
const signEl = document.getElementById('sign');
const scene = document.querySelector('.scene');
const uprightTouchScreen = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
const fb = new Framebuffer(instance.panel.width, instance.panel.height);
const renderer = new LedRenderer(document.getElementById('leds'), document.getElementById('bloom'), {
  cols: instance.panel.width,
  rows: instance.panel.height,
  palette: instance.palette,
  led: instance.housing.led,
  windows: instance.housing.windows,
  seams: page.seams,
});
const frozenAt = page.at ? Date.parse(page.at) : NaN;
const pickerDialog = document.getElementById('picker');
const feedStatus = document.getElementById('feed-status');

let housingShown = null;
let clockKey = ''; // the time the clock's hands were last drawn for

/** Sizes the housing and builds its mount and reflections from the sign's description. */
function buildHousing() {
  const h = instance.housing;
  housingShown = h;
  const set = (name, value) => signEl.style.setProperty(name, String(value));
  set('--hw', h.width);
  set('--hh', h.height);
  set('--turn', (h.width - h.height) / 2);
  set('--front-x', h.front.x);
  set('--front-y', h.front.y);
  set('--front-w', h.front.width);
  set('--front-h', h.front.height);
  set('--front-r', h.front.radius);
  set('--panel-x', h.panel.x - h.front.x);
  set('--panel-y', h.panel.y - h.front.y);
  set('--cols', instance.panel.width);
  set('--rows', instance.panel.height);
  // A painted metal face rather than black glass, where the sign says so.
  const glass = document.querySelector('.sign__glass');
  glass.classList.toggle('sign__glass--painted', Boolean(h.front.color));
  if (h.front.color) set('--front-color', h.front.color);
  // Where only parts of the matrix have LEDs, each part is a dark window in that face.
  const windows = document.getElementById('windows');
  windows.replaceChildren();
  for (const w of h.windows ?? []) {
    const part = document.createElement('div');
    part.className = 'sign__window';
    for (const [name, value] of Object.entries({ x: w.x, y: w.y, w: w.width, h: w.height })) part.style.setProperty(`--${name}`, String(value));
    part.style.background = h.led.back;
    windows.append(part);
  }

  // Words printed on the box: each a small picture, stretched into its place on the front.
  const labels = document.getElementById('labels');
  labels.replaceChildren();
  for (const l of h.labels ?? []) {
    const picture = document.createElement('canvas');
    picture.width = l.picture.width;
    picture.height = l.picture.height;
    const g = picture.getContext('2d');
    const image = g.createImageData(picture.width, picture.height);
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16));
    pictureBits(l.picture).forEach((bit, i) => {
      if (bit) image.data.set([red, green, blue, 255], i * 4);
    });
    g.putImageData(image, 0, 0);
    picture.className = 'sign__label';
    for (const [name, value] of Object.entries({ x: l.x - h.front.x, y: l.y - h.front.y, w: l.width, h: l.height })) picture.style.setProperty(`--${name}`, String(value));
    labels.append(picture);
  }

  // An analogue clock in a box of its own beside the display: the dial and its marks are drawn
  // here once, the hands whenever a frame says they have moved.
  const clockBox = document.getElementById('clock');
  clockBox.hidden = !h.clock;
  clockKey = '';
  if (h.clock) {
    const c = h.clock;
    for (const [name, value] of Object.entries({ x: c.box.x, y: c.box.y, w: c.box.width, h: c.box.height })) clockBox.style.setProperty(`--${name}`, String(value));
    clockBox.style.setProperty('--front-color', h.front.color ?? '#1B1C1F');
    const polygon = (points) => `<polygon points="${points.map(([x, y]) => `${x - c.box.x},${y - c.box.y}`).join(' ')}" />`;
    clockBox.innerHTML = `<svg viewBox="0 0 ${c.box.width} ${c.box.height}" aria-hidden="true">
        <circle cx="${c.cx - c.box.x}" cy="${c.cy - c.box.y}" r="${c.radius}" fill="${c.dial}" />
        <g fill="${c.ink}">${c.marks.map(polygon).join('')}</g>
        <g fill="${c.ink}" id="hands"></g>
      </svg>`;
  }

  const back = document.getElementById('back');
  back.hidden = !h.box;
  if (h.box) for (const [name, value] of Object.entries({ x: h.box.x, y: h.box.y, w: h.box.width, h: h.box.height, r: h.box.radius })) set(`--box-${name}`, value);

  const mounts = document.getElementById('mounts');
  mounts.replaceChildren();
  const mount = (kind, at, size) => {
    const part = document.createElement('div');
    part.className = `sign__mount--${kind}`;
    part.style.setProperty('--at', String(at));
    part.style.setProperty('--size', String(size));
    mounts.append(part);
  };
  if (h.mount?.kind === 'arm') mount('arm', h.mount.y, h.mount.height);
  if (h.mount?.kind === 'poles') for (const x of h.mount.x) mount('pole', x, h.mount.width);

  document.getElementById('marks').hidden = h.marks !== 'pins';

  const points = (list) => list.map(([x, y]) => `${x},${y}`).join(' ');
  const r = h.reflection;
  const svg = document.getElementById('reflection');
  svg.setAttribute('viewBox', `0 0 ${h.front.width} ${h.front.height}`);
  svg.innerHTML = r
    ? `<defs>
        <linearGradient id="ceiling" x1="0" y1="0" x2="0.25" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.11" /><stop offset="0.7" stop-color="#fff" stop-opacity="0.04" /><stop offset="1" stop-color="#fff" stop-opacity="0.015" />
        </linearGradient>
        <linearGradient id="glint" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset="0.5" stop-color="#fff" stop-opacity="0.16" /><stop offset="1" stop-color="#fff" stop-opacity="0" />
        </linearGradient>
      </defs>
      <polygon points="${points(r.ceiling)}" fill="url(#ceiling)" />
      <path d="${r.seams.map(([x0, y0, x1, y1]) => `M${x0} ${y0} ${x1} ${y1}`).join(' ')}" stroke="#000" stroke-opacity="0.55" stroke-width="0.6" fill="none" />
      <polygon points="${points(r.glint)}" fill="url(#glint)" opacity="0.35" />`
    : '';
}

// Live data. It only ever replaces part of what is simulated, so losing it is harmless.
let live = null;
let liveFor = ''; // what the running live data is for, so that an unrelated setting does not restart it

async function startLive() {
  const wanted = page.live && !instance.frozen && LIVE[sign.id] ? JSON.stringify([instance.place, instance.platforms ?? null, raw.platform ?? null]) : '';
  if (wanted === liveFor) return;
  liveFor = wanted;
  live?.stop();
  live = null;
  if (!wanted) return;
  const { startLive: start } = await LIVE[sign.id]();
  if (liveFor !== wanted) return; // changed again while the code was loading
  live = start(instance, tick);
}

function statusText() {
  if (!page.live) return 'Симуляция · Simulated';
  if (instance.frozen) return 'Симуляция · Simulated (the sign is frozen)';
  return live ? live.text() : 'Симуляция · Simulated (starting)';
}

function layout() {
  const dpr = window.devicePixelRatio || 1;
  // The room inside the scene's safe-area padding. The sign has no size of its own until this
  // runs, so the measurement is of the real viewport, not of the sign.
  const style = getComputedStyle(scene);
  const width = scene.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = scene.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  // Held upright, a touch screen is the wrong shape for the sign: lay the sign on its side so it
  // fills the screen, and the reader turns the device instead.
  const rotated = page.rotate ?? uprightTouchScreen.matches;
  const pitch = ledPitch(width, height, dpr, rotated, instance.housing);
  signEl.style.setProperty('--u', `${pitch / dpr}px`);
  signEl.classList.toggle('sign--rotated', rotated);
  signEl.classList.toggle('sign--small', pitch / dpr < 4); // styles.css strengthens the glow there
  renderer.resize(pitch);
  render();
}

/** Draws the current screen; returns true while something on it is moving. */
function render() {
  const now = Number.isNaN(frozenAt) ? Date.now() : frozenAt;
  const { sliding, text, lang, clock } = instance.frame(fb, now, reducedMotion.matches);
  renderer.draw(fb);
  if (clock && clock.key !== clockKey && housingShown?.clock) {
    clockKey = clock.key;
    const { x, y } = housingShown.clock.box;
    document.getElementById('hands').innerHTML = clock.hands.map((hand) => `<polygon points="${hand.map(([hx, hy]) => `${hx - x},${hy - y}`).join(' ')}" />`).join('');
  }
  document.documentElement.lang = lang;
  document.documentElement.dataset.sign = sign.id;
  document.documentElement.dataset.feed = live ? live.status : 'simulation';
  signEl.setAttribute('aria-label', text);
  if (pickerDialog.open) feedStatus.textContent = statusText();
  return sliding;
}

let timer = 0;

function tick() {
  clearTimeout(timer);
  const sliding = render();
  // Normally wake just after the next whole second, so ticks land on second boundaries; while
  // something is moving, redraw at about 30 frames a second.
  timer = setTimeout(tick, sliding ? 33 : 1000 - (Date.now() % 1000) + 4);
}

window.addEventListener('resize', layout);
window.visualViewport?.addEventListener('resize', layout);
uprightTouchScreen.addEventListener('change', layout);

// Keep the display on while the sign is visible. Browsers drop the lock whenever the page is
// hidden, and some only grant it after a tap, so it is asked for again on both occasions.
let wakeLock = null;

async function stayAwake() {
  if (!page.awake || !navigator.wakeLock || document.hidden || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    wakeLock = null; // refused (battery saver, no permission): the sign still works, the screen may dim
  }
  document.documentElement.dataset.awake = wakeLock ? 'yes' : 'no';
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  tick();
  stayAwake();
});
document.addEventListener('pointerdown', stayAwake);
// A tap on the sign toggles full screen. Safari on iPhone has no way for a page to do that
// (only for video), so there the tap explains the route that does work: the home-screen app.
const hint = document.getElementById('hint');
let hintTimer = 0;

const installed = () =>
  navigator.standalone === true || window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;

function showHint(text) {
  clearTimeout(hintTimer);
  hint.textContent = text;
  hint.hidden = false;
  hintTimer = setTimeout(() => (hint.hidden = true), 8000);
}

signEl.addEventListener('click', () => {
  if (!hint.hidden) {
    clearTimeout(hintTimer);
    hint.hidden = true;
    return;
  }
  // Older Safari only has the webkit-prefixed names; on iPhone neither set is usable.
  if (document.fullscreenElement ?? document.webkitFullscreenElement) {
    (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
    return;
  }
  const root = document.documentElement;
  const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
  if (request && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled)) {
    // The browser may still refuse (an embedded frame, a kiosk policy); that is not an error here.
    try {
      Promise.resolve(request.call(root)).catch(() => {});
    } catch {
      // refused outright
    }
  } else if (!installed()) {
    showHint(
      /iPhone|iPod/.test(navigator.userAgent)
        ? 'Полный экран на iPhone: «Поделиться» → «На экран „Домой“», затем откройте с иконки · Full screen on iPhone: Share → Add to Home Screen, then open it from the icon'
        : 'Полный экран недоступен в этом браузере · Full screen is not available in this browser',
    );
  }
});

// The hidden button at the sign's lower edge opens the station chooser (loaded on first use).
let picker = null;

/** The tab shows the station, and its icon is the sign's own badge for it. */
function updateTitle() {
  document.title = instance.title;
  const { cells, color } = instance.badge;
  document.getElementById('favicon').href = badgeIconURL(cells, color);
}

/** Writes names and values into the address; a null value takes the name out. */
function toAddress(entries) {
  const url = new URL(location.href);
  for (const [name, value] of Object.entries(entries)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  history.replaceState(null, '', url);
  return url;
}

/**
 * A change that alters the sign's size cannot be made in place: load the page again with it.
 * One that only alters its housing (London's kinds of indicator) is made here.
 */
function reloadIfResized(url) {
  if (instance.panel.width !== fb.width || instance.panel.height !== fb.height) {
    location.replace(url);
    return true;
  }
  if (instance.housing !== housingShown) {
    buildHousing();
    renderer.setLook(instance.housing.led, instance.housing.windows);
  }
  return false;
}

function applyStation({ group, station }) {
  const chosen = sign.pick(group, station);
  if (!chosen) return;
  for (const [name, value] of Object.entries(chosen)) {
    if (value === null) delete raw[name];
    else raw[name] = value;
  }
  instance.apply(raw);
  // Keep the choice in the address, so a reload or a bookmark comes back to it, and in the browser.
  const url = toAddress(chosen);
  keep(storageKey('station'), Object.fromEntries(Object.entries(chosen).filter(([, value]) => value !== null)));
  if (reloadIfResized(url)) return;
  updateTitle();
  renderer.setPalette(instance.palette);
  render();
  startLive();
  if (pickerDialog.open) showSettings();
}

// Settings in the chooser, built from the sign's own list: applied at once, and kept in the
// address and the browser like the station.
const optionsEl = document.getElementById('options');
const controls = new Map(); // option → its <select> or checkbox
let liveControl = null; // simulated or live, for a sign that has live data
const nameOf = (option) => option.param ?? option.key;

function buildSettings() {
  const credit = document.getElementById('credit');
  credit.textContent = sign.credit ?? '';
  credit.hidden = !sign.credit;
  const signSelect = document.getElementById('set-sign');
  for (const each of SIGNS) signSelect.add(new Option(each.nameRu ? `${each.nameRu} · ${each.name}` : each.name, each.id));
  signSelect.value = sign.id;
  signSelect.addEventListener('change', () => {
    // Another sign is another page: its own station, settings and size.
    keep(SIGN_KEY, signSelect.value);
    location.assign(`?sign=${signSelect.value}`);
  });
  if (sign.live && LIVE[sign.id]) {
    // Simulated, or live: the page's own setting, named by the sign.
    const { label: text, labelRu, simulated, simulatedRu, live: liveText, liveRu } = sign.live;
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = labelRu ? `${labelRu} · ${text}` : text;
    liveControl = document.createElement('select');
    liveControl.id = 'set-live';
    liveControl.add(new Option(simulatedRu ? `${simulatedRu} · ${simulated}` : simulated, '0'));
    liveControl.add(new Option(liveRu ? `${liveRu} · ${liveText}` : liveText, '1'));
    liveControl.addEventListener('change', applySettings);
    label.append(caption, liveControl);
    optionsEl.append(label);
  }
  for (const option of sign.options) {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = option.labelRu ? `${option.labelRu} · ${option.label}` : option.label;
    let control;
    if (option.kind === 'check') {
      label.className = 'picker__check';
      control = document.createElement('input');
      control.type = 'checkbox';
      label.append(control, caption);
    } else if (option.kind === 'text') {
      label.className = 'picker__text';
      control = document.createElement('input');
      control.type = 'text';
      control.maxLength = option.max ?? 200;
      control.spellcheck = false;
      label.append(caption, control);
    } else {
      control = document.createElement('select');
      for (const [value, text, textRu] of option.choices) control.add(new Option(textRu ?? text, value));
      label.append(caption, control);
    }
    control.id = `set-${nameOf(option)}`;
    control.addEventListener('change', applySettings);
    controls.set(option, control);
    optionsEl.append(label);
  }
}

/**
 * A sign's settings can read differently from line to line (London's directions) or have other
 * choices from station to station (Berlin's platforms): their lists are made again for the
 * station on show.
 */
function wordSettings() {
  const worded = sign.optionsFor?.(instance.place.group, instance.place.station);
  if (!worded) return;
  for (const [option, control] of controls) {
    const choices = worded.find((each) => each.key === option.key)?.choices;
    if (option.kind !== 'choice' || !choices) continue;
    const same = control.options.length === choices.length && choices.every(([value, text, textRu], i) => control.options[i].value === value && control.options[i].textContent === (textRu ?? text));
    if (same) continue;
    control.replaceChildren(...choices.map(([value, text, textRu]) => new Option(textRu ?? text, value)));
  }
}

function showSettings() {
  wordSettings();
  if (liveControl) liveControl.value = page.live ? '1' : '0';
  for (const [option, control] of controls) {
    const value = instance.values[option.key];
    if (option.kind === 'check') control.checked = value === (option.on ?? '1');
    else if (option.kind === 'text') control.value = value;
    else {
      // A value set in the address that is not in the list is added to it.
      if (![...control.options].some((o) => o.value === value)) control.add(new Option(value, value));
      control.value = value;
    }
  }
}

function applySettings() {
  const saved = {};
  for (const [option, control] of controls) {
    const value = option.kind === 'check' ? (control.checked ? (option.on ?? '1') : (option.off ?? '0')) : control.value;
    raw[nameOf(option)] = value;
    if (option.param) delete raw[option.key];
    saved[nameOf(option)] = value;
  }
  if (liveControl) {
    page.live = liveControl.value === '1';
    raw.live = liveControl.value;
    saved.live = liveControl.value;
  }
  instance.apply(raw);
  const url = toAddress(saved);
  keep(storageKey('settings'), saved);
  if (reloadIfResized(url)) return;
  renderer.setPalette(instance.palette);
  updateTitle(); // the title can follow a setting (the Moscow sign's first language)
  tick();
  startLive(); // a setting can change which platform the sign is for
}

document.getElementById('station-button').addEventListener('click', async (event) => {
  event.stopPropagation(); // not a click on the sign: leave full screen as it is
  if (!picker) {
    const { createPicker } = await import('./picker.js');
    picker = createPicker(pickerDialog, sign.places(), applyStation);
  }
  feedStatus.textContent = statusText();
  showSettings();
  picker.open(instance.place);
});

// Offline support: sw.js keeps a copy of the page's files (browsers only allow it on https and localhost).
navigator.serviceWorker?.register('sw.js').catch(() => {});

buildHousing();
buildSettings();
updateTitle();
layout();
tick();
startLive();
stayAwake();
