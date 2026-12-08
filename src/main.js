import { Framebuffer } from './framebuffer.js';
import { LedRenderer } from './led-renderer.js';
import { ledPitch } from './layout.js';
import { describe, drawScreen, PANEL, STRINGS, TRAIN_TRAVEL } from './screens.js';
import { TrainSim, languageAt, clockAt } from './sim.js';

const TINTS = {
  white: '#f2f6ff',
  camera: '#d6b4ff', // the lilac cast phone cameras give the sign
};

const STORAGE_KEY = 'metro-sign.station';

/** The station chosen last time, for launches without it in the address (a home-screen icon). */
function storedStation() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return saved && typeof saved.name === 'string' && typeof saved.line === 'string' ? saved : null;
  } catch {
    return null; // storage blocked or corrupted: start from the default
  }
}

function readConfig() {
  const q = new URLSearchParams(location.search);
  // A station in the address wins; otherwise the remembered one; otherwise Народное Ополчение.
  const saved = q.has('name') ? null : storedStation();
  const num = (key, fallback) => {
    const v = Number(q.get(key));
    return q.has(key) && Number.isFinite(v) ? v : fallback;
  };
  const languages = (q.get('lang') ?? 'ru,en').split(',').map((s) => s.trim()).filter((s) => s in STRINGS);
  const color = (q.get('color') ?? saved?.color ?? '2FB5D2').replace(/^#/, '');
  return {
    names: {
      ru: q.get('name') ?? saved?.name ?? 'Народное Ополчение',
      en: q.get('name_en') ?? q.get('name') ?? saved?.nameEn ?? saved?.name ?? 'Narodnoye Opolcheniye',
    },
    line: q.get('line') ?? saved?.line ?? '11',
    lineColor: /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : '#2FB5D2',
    headway: num('headway', 180),
    dwell: num('dwell', 8),
    languages: languages.length ? languages : ['ru', 'en'],
    period: Math.max(1, num('period', 6)),
    timeZone: q.get('tz') ?? 'Europe/Moscow',
    tint: TINTS[q.get('tint')] ?? TINTS.white,
    seams: q.get('seams') === '1',
    arrival: q.get('arrival') === 'blank' ? 'blank' : 'message',
    // Live arrivals through server.mjs; `platform` names the station the sign hangs at.
    live: q.get('live') === '1',
    awake: q.get('awake') !== '0', // keep the screen from dimming while the sign is showing
    // Turn the sign a quarter turn to fill an upright phone: '1' always, '0' never, otherwise automatic.
    rotate: q.get('rotate') === '1' ? true : q.get('rotate') === '0' ? false : null,
    platform: q.get('platform'),
    // Testing aids: ?fixed=01:34 or ?fixed=none freezes the countdown, ?at=2023-03-04T17:06 the clock.
    fixed: q.get('fixed'),
    at: q.get('at'),
  };
}

function fixedState(fixed) {
  if (fixed === 'none') return { remaining: null };
  const [m, s] = fixed.split(':').map(Number);
  return { remaining: (m || 0) * 60 + (s || 0) };
}

// The train strip on the arrival screen brakes in from the right and pulls away to the left.
const SLIDE_IN_MS = 1600;
const SLIDE_OUT_MS = 1300;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function trainOffset(state) {
  if (state.sinceArrival === undefined || reducedMotion.matches) return 0;
  if (state.sinceArrival < SLIDE_IN_MS) {
    const t = 1 - state.sinceArrival / SLIDE_IN_MS;
    return Math.round(TRAIN_TRAVEL * t * t * t);
  }
  if (state.untilDeparture < SLIDE_OUT_MS) {
    const t = 1 - state.untilDeparture / SLIDE_OUT_MS;
    return -Math.round(TRAIN_TRAVEL * t * t);
  }
  return 0;
}

const config = readConfig();
const sign = document.getElementById('sign');
const scene = document.querySelector('.scene');
const uprightTouchScreen = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
const fb = new Framebuffer(PANEL.width, PANEL.height);
const renderer = new LedRenderer(document.getElementById('leds'), document.getElementById('bloom'), {
  cols: PANEL.width,
  rows: PANEL.height,
  palette: [null, config.tint, config.lineColor],
  seams: config.seams,
});
const sim = new TrainSim({ headway: config.headway, dwell: config.dwell });
const frozenAt = config.at ? Date.parse(config.at) : NaN;
const pickerDialog = document.getElementById('picker');
const feedStatus = document.getElementById('feed-status');

// Live arrivals. The feed only moves the simulation's next arrival, so losing it is harmless.
let feed = null;
let feedTarget = null;
let feedProblem = null;

async function startFeed() {
  feed?.stop();
  feed = null;
  feedTarget = null;
  feedProblem = null;
  if (!config.live || config.fixed) return;
  const [{ LINES }, { LiveFeed, platformFor }] = await Promise.all([import('./stations.js'), import('./live.js')]);
  feedTarget = platformFor(LINES, config.line, config.names.ru, config.platform);
  if (!feedTarget) {
    feedProblem = 'this station is not in the list for its line';
    return;
  }
  feed = new LiveFeed({ target: feedTarget, onArrival: (ms) => sim.correct(ms / 1000, Date.now()) && tick() });
  feed.start();
}

function feedStatusText() {
  if (!config.live) return 'Симуляция · Simulated arrivals (open with ?live=1 for live data)';
  if (config.fixed) return 'Симуляция · Simulated arrivals (the countdown is frozen)';
  if (!feed) return `Симуляция · Simulated arrivals (${feedProblem ?? 'starting'})`;
  const where = `${feedTarget.station} → ${feedTarget.towards}`;
  if (feed.status === 'live' && feed.note) return `Симуляция: в данных метро нет поезда · Simulating: ${feed.note} (${where})`;
  if (feed.status === 'live') return `Данные метро · Live from the metro (${where})`;
  return `Нет живых данных, идёт симуляция · No live data, simulating (${where}: ${feed.error ?? 'no recent answer'})`;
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
  const lang = languageAt(now, config.languages, config.period);
  const clock = clockAt(now, config.timeZone);
  const state = config.fixed ? fixedState(config.fixed) : sim.state(now);
  const offset = config.arrival === 'message' ? trainOffset(state) : 0;
  const view = {
    lang,
    name: config.names[lang] ?? config.names.ru,
    line: config.line,
    date: clock.date,
    time: clock.time,
    remaining: state.remaining,
    arrival: config.arrival,
    trainOffset: offset,
  };
  drawScreen(fb, view);
  renderer.draw(fb);
  document.documentElement.lang = lang;
  document.documentElement.dataset.feed = feed ? feed.status : 'simulation';
  sign.setAttribute('aria-label', describe(view));
  if (pickerDialog.open) feedStatus.textContent = feedStatusText();
  const sliding =
    state.sinceArrival !== undefined &&
    config.arrival === 'message' &&
    !reducedMotion.matches &&
    (state.sinceArrival < SLIDE_IN_MS || state.untilDeparture < SLIDE_OUT_MS + 1000);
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

/** The tab shows the station, in the sign's first language so it does not flip with the screen. */
function updateTitle() {
  document.title = config.names[config.languages[0]] ?? config.names.ru;
}

function applyStation({ name, nameEn, line, color }) {
  config.names = { ru: name, en: nameEn };
  config.line = line;
  config.lineColor = color;
  config.platform = null; // it named a neighbour of the previous station
  updateTitle();
  renderer.setPalette([null, config.tint, config.lineColor]);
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

document.getElementById('station-button').addEventListener('click', async (event) => {
  event.stopPropagation(); // not a click on the sign: leave full screen as it is
  if (!picker) {
    const { createPicker } = await import('./picker.js');
    picker = createPicker(pickerDialog, applyStation);
  }
  feedStatus.textContent = feedStatusText();
  picker.open({ name: config.names.ru, line: config.line });
});

updateTitle();
layout();
tick();
startFeed();
stayAwake();
