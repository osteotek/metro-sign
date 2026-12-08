import { Framebuffer } from './framebuffer.js';
import { LedRenderer } from './led-renderer.js';
import { ledPitch } from './layout.js';
import { badgeIconURL } from './favicon.js';
import { brightnessFrom, describe, drawScreen, palette, PANEL, STRINGS } from './screens.js';
import { hoursFor } from './service.js';
import { TrainSim } from './sim.js';
import { LINES } from './stations.js';
import { fixedState, viewAt } from './view.js';

const TINTS = {
  white: '#f2f6ff',
  camera: '#d6b4ff', // the lilac cast phone cameras give the sign
};

const STORAGE_KEY = 'metro-sign.station';
const SETTINGS_KEY = 'metro-sign.settings';

function stored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null; // storage blocked or corrupted: start from the defaults
  }
}

/** The station chosen last time, for launches without it in the address (a home-screen icon). */
function storedStation() {
  const saved = stored(STORAGE_KEY);
  return saved && typeof saved.name === 'string' && typeof saved.line === 'string' ? saved : null;
}

/** 'auto', a number of seconds, or null for anything else. */
function headwayFrom(value) {
  if (value === 'auto') return 'auto';
  return Number(value) > 0 ? Number(value) : null;
}

function readConfig() {
  const q = new URLSearchParams(location.search);
  // A station in the address wins; otherwise the remembered one; otherwise Народное Ополчение.
  const saved = q.has('name') ? null : storedStation();
  // Settings made in the chooser: the address wins, then what was saved, then the defaults.
  const settings = stored(SETTINGS_KEY) ?? {};
  const num = (key, fallback) => {
    const v = Number(q.get(key));
    return q.has(key) && Number.isFinite(v) ? v : fallback;
  };
  const languages = (q.get('lang') ?? settings.lang ?? 'ru,en').split(',').map((s) => s.trim()).filter((s) => s in STRINGS);
  const color = (q.get('color') ?? saved?.color ?? '2FB5D2').replace(/^#/, '');
  return {
    names: {
      ru: q.get('name') ?? saved?.name ?? 'Народное Ополчение',
      en: q.get('name_en') ?? q.get('name') ?? saved?.nameEn ?? saved?.name ?? 'Narodnoye Opolcheniye',
    },
    line: q.get('line') ?? saved?.line ?? '11',
    lineColor: /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : '#2FB5D2',
    // Seconds between trains, or 'auto' for the usual figure at each time of day.
    headway: headwayFrom(q.get('headway')) ?? headwayFrom(settings.headway) ?? 'auto',
    // Follow the metro's first and last trains for this platform; off, trains run round the clock.
    hours: q.has('hours') ? q.get('hours') !== '0' : settings.hours !== false,
    brightness: brightnessFrom(q.get('brightness') ?? settings.brightness), // of the lit LEDs, 0–1
    dwell: num('dwell', 8),
    languages: languages.length ? languages : ['ru', 'en'],
    period: Math.max(1, num('period', 6)),
    timeZone: q.get('tz') ?? 'Europe/Moscow',
    tint: TINTS[q.get('tint')] ?? TINTS.white,
    seams: q.get('seams') === '1',
    arrival: (q.get('arrival') ?? settings.arrival) === 'blank' ? 'blank' : 'message',
    // The car-load row under the countdown, as on the sign's newer firmware.
    // Live mode is car loads from the metro, so it shows the row unless told not to.
    cars: q.has('cars') ? q.get('cars') !== '0' : settings.cars === true || q.get('live') === '1',
    // Live arrivals through server.mjs; `platform` names the station the sign hangs at.
    live: q.get('live') === '1',
    awake: q.get('awake') !== '0', // keep the screen from dimming while the sign is showing
    // Turn the sign a quarter turn to fill an upright phone: '1' always, '0' never, otherwise automatic.
    rotate: q.get('rotate') === '1' ? true : q.get('rotate') === '0' ? false : null,
    platform: q.get('platform'),
    // Testing aids: ?fixed=01:34, ?fixed=none or ?fixed=closed freezes the sign's state, ?at=2023-03-04T17:06 the clock.
    fixed: q.get('fixed'),
    at: q.get('at'),
  };
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const config = readConfig();

function signPalette() {
  return palette(config.tint, config.lineColor, config.brightness);
}

/** The platform's first and last trains, or null when the sign is not to follow them. */
function serviceHours() {
  return config.hours ? hoursFor(LINES, config.line, config.names.ru, config.platform) : null;
}
const sign = document.getElementById('sign');
const scene = document.querySelector('.scene');
const uprightTouchScreen = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
const fb = new Framebuffer(PANEL.width, PANEL.height);
const renderer = new LedRenderer(document.getElementById('leds'), document.getElementById('bloom'), {
  cols: PANEL.width,
  rows: PANEL.height,
  palette: signPalette(),
  seams: config.seams,
});
const sim = new TrainSim({ headway: config.headway, dwell: config.dwell, hours: serviceHours() });
const frozenAt = config.at ? Date.parse(config.at) : NaN;
const pickerDialog = document.getElementById('picker');
const feedStatus = document.getElementById('feed-status');

// Live car loads. The feed only replaces the simulated loads of the coming train, so losing it is harmless.
let feed = null;
let feedCars = null; // how full the cars were on the train the metro's feed last reported for this platform
let feedTarget = null;
let feedProblem = null;

async function startFeed() {
  feed?.stop();
  feed = null;
  feedTarget = null;
  feedProblem = null;
  feedCars = null;
  if (!config.live || config.fixed) return;
  const [{ LINES }, { LiveFeed, platformFor }] = await Promise.all([import('./stations.js'), import('./live.js')]);
  feedTarget = platformFor(LINES, config.line, config.names.ru, config.platform);
  if (!feedTarget) {
    feedProblem = 'this station is not in the list for its line';
    return;
  }
  feed = new LiveFeed({
    target: feedTarget,
    onCars: (cars) => {
      feedCars = cars;
      tick();
    },
  });
  feed.start();
}

function feedStatusText() {
  if (!config.live) return 'Симуляция · Simulated (open with ?live=1 for car loads from the metro)';
  if (config.fixed) return 'Симуляция · Simulated arrivals (the countdown is frozen)';
  if (!feed) return `Симуляция · Simulated (${feedProblem ?? 'starting'})`;
  const where = `${feedTarget.station} → ${feedTarget.towards}`;
  if (feed.status === 'live' && feed.note) return `Симуляция: в данных метро нет поезда · Simulating: ${feed.note} (${where})`;
  if (feed.status === 'live') return `Загруженность вагонов из данных метро, время — симуляция · Car loads from the metro, times simulated (${where})`;
  return `Нет данных метро, идёт симуляция · No metro data, simulating (${where}: ${feed.error ?? 'no recent answer'})`;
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
  const rotated = config.rotate ?? uprightTouchScreen.matches;
  const pitch = ledPitch(width, height, dpr, rotated);
  sign.style.setProperty('--u', `${pitch / dpr}px`);
  sign.classList.toggle('sign--rotated', rotated);
  sign.classList.toggle('sign--small', pitch / dpr < 4); // styles.css strengthens the glow there
  renderer.resize(pitch);
  render();
}

/** Draws the current screen; returns true while the train strip is mid-slide. */
function render() {
  const now = Number.isNaN(frozenAt) ? Date.now() : frozenAt;
  const state = config.fixed ? fixedState(config.fixed) : sim.state(now);
  if (feedCars && state.remaining != null) state.cars = feedCars; // real loads, when the metro's feed has them
  const { view, sliding } = viewAt(now, config, state, reducedMotion.matches);
  drawScreen(fb, view);
  renderer.draw(fb);
  document.documentElement.lang = view.lang;
  document.documentElement.dataset.feed = feed ? feed.status : 'simulation';
  sign.setAttribute('aria-label', describe(view));
  if (pickerDialog.open) feedStatus.textContent = feedStatusText();
  return sliding;
}

let timer = 0;

function tick() {
  clearTimeout(timer);
  const sliding = render();
  // Normally wake just after the next whole second, so ticks and the language cut land on
  // second boundaries; while the train strip is moving, redraw at about 30 frames a second.
  timer = setTimeout(tick, sliding ? 33 : 1000 - (Date.now() % 1000) + 4);
}

window.addEventListener('resize', layout);
window.visualViewport?.addEventListener('resize', layout);
uprightTouchScreen.addEventListener('change', layout);

// Keep the display on while the sign is visible. Browsers drop the lock whenever the page is
// hidden, and some only grant it after a tap, so it is asked for again on both occasions.
let wakeLock = null;

async function stayAwake() {
  if (!config.awake || !navigator.wakeLock || document.hidden || (wakeLock && !wakeLock.released)) return;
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

sign.addEventListener('click', () => {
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

// The hidden button over the pictograms opens the station chooser (loaded on first use).
let picker = null;

/**
 * The tab shows the station, in the sign's first language so it does not flip with the screen,
 * and its icon is the line badge as the sign draws it.
 */
function updateTitle() {
  document.title = config.names[config.languages[0]] ?? config.names.ru;
  document.getElementById('favicon').href = badgeIconURL(config.line, config.lineColor);
}

function applyStation({ name, nameEn, line, color }) {
  config.names = { ru: name, en: nameEn };
  config.line = line;
  config.lineColor = color;
  config.platform = null; // it named a neighbour of the previous station
  updateTitle();
  renderer.setPalette(signPalette());
  sim.setHours(serviceHours());
  render();
  startFeed();
  // Keep the choice in the address so a reload or a bookmark comes back to it.
  const url = new URL(location.href);
  url.searchParams.set('name', name);
  url.searchParams.set('name_en', nameEn);
  url.searchParams.set('line', line);
  url.searchParams.set('color', color.slice(1));
  url.searchParams.delete('platform');
  history.replaceState(null, '', url);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ name, nameEn, line, color }));
  } catch {
    // storage unavailable: the address still carries the choice
  }
}

// Settings in the chooser: applied at once, and kept in the address and the browser like the station.
const settingControls = {
  headway: document.getElementById('set-headway'),
  lang: document.getElementById('set-lang'),
  arrival: document.getElementById('set-arrival'),
  cars: document.getElementById('set-cars'),
  hours: document.getElementById('set-hours'),
  brightness: document.getElementById('set-brightness'),
};

function showSettings() {
  const { headway, lang, arrival, cars, hours, brightness } = settingControls;
  // A value set in the address that is not in a list is added to it.
  const offer = (select, value, label) => {
    if (![...select.options].some((o) => o.value === value)) select.add(new Option(label, value));
    select.value = value;
  };
  offer(headway, String(config.headway), `${config.headway} с`);
  offer(brightness, String(Math.round(config.brightness * 100)), `${Math.round(config.brightness * 100)}%`);
  hours.checked = config.hours;
  lang.value = config.languages.join(',');
  if (lang.selectedIndex < 0) lang.value = 'ru,en';
  arrival.checked = config.arrival === 'message';
  cars.checked = config.cars;
}

function applySettings() {
  const { headway, lang, arrival, cars, hours, brightness } = settingControls;
  config.headway = headwayFrom(headway.value) ?? 'auto';
  config.languages = lang.value.split(',');
  config.arrival = arrival.checked ? 'message' : 'blank';
  config.cars = cars.checked;
  if (config.hours !== hours.checked) {
    config.hours = hours.checked;
    sim.setHours(serviceHours());
  }
  if (brightnessFrom(brightness.value) !== config.brightness) {
    config.brightness = brightnessFrom(brightness.value);
    renderer.setPalette(signPalette());
  }
  sim.setHeadway(config.headway, Date.now());
  updateTitle(); // the title follows the first language
  tick();
  const saved = { headway: config.headway, lang: lang.value, arrival: config.arrival, cars: config.cars, hours: config.hours, brightness: Math.round(config.brightness * 100) };
  const url = new URL(location.href);
  url.searchParams.set('headway', String(saved.headway));
  url.searchParams.set('lang', saved.lang);
  url.searchParams.set('arrival', saved.arrival);
  url.searchParams.set('cars', saved.cars ? '1' : '0');
  url.searchParams.set('hours', saved.hours ? '1' : '0');
  url.searchParams.set('brightness', String(saved.brightness));
  history.replaceState(null, '', url);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved));
  } catch {
    // storage unavailable: the address still carries the settings
  }
}

for (const control of Object.values(settingControls)) control.addEventListener('change', applySettings);

document.getElementById('station-button').addEventListener('click', async (event) => {
  event.stopPropagation(); // not a click on the sign: leave full screen as it is
  if (!picker) {
    const { createPicker } = await import('./picker.js');
    picker = createPicker(pickerDialog, applyStation);
  }
  feedStatus.textContent = feedStatusText();
  showSettings();
  picker.open({ name: config.names.ru, line: config.line });
});

// Offline support: sw.js keeps a copy of the page's files (browsers only allow it on https and localhost).
navigator.serviceWorker?.register('sw.js').catch(() => {});

updateTitle();
layout();
tick();
startFeed();
stayAwake();
