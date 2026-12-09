// The Moscow Metro countdown board of the Bolshaya Koltsevaya Line, as a sign module.
//
// A sign module is what the page and both screen savers work with; none of them knows anything
// else about a sign. See src/signs/index.js for the shape every module has.

import { BRIGHTNESS_OPTION, brightnessFrom } from '../../core/color.js';
import { isOn, optionValues } from '../../core/options.js';
import { badgeCells } from './badge.js';
import { ledColor } from './line-colors.js';
import { describe, drawScreen, palette, PANEL, STRINGS } from './screens.js';
import { hoursFor } from './service.js';
import { TrainSim } from './sim.js';
import { LINES } from './stations.js';
import { fixedState, viewAt } from './view.js';

const DEFAULT_LINE = '11';
const DEFAULT_STATION = ['Народное Ополчение', 'Narodnoye Opolcheniye'];
const DEFAULT_COLOR = '#2FB5D2';

export const TEXT_COLOR = '#F2F6FF';
const TINTS = { white: TEXT_COLOR, camera: '#D6B4FF' }; // camera: the lilac cast phone cameras give the sign

// Sizes in LED pitches. The front is the black glass; the steel box shows under its lower edge.
const HOUSING = {
  width: 284,
  height: 134,
  panel: { x: 14, y: 13 },
  front: { x: 0, y: 0, width: 284, height: 124, radius: 21 },
  box: { x: 9, y: 30, width: 266, height: 104, radius: 5 },
  mount: { kind: 'arm', y: 52, height: 13 }, // a bracket arm running off to the wall on the left
  marks: 'pins', // the two pictograms under the screen, with the light sensor between them
  // What the glass reflects, in pitches from the front's corner: the bright ceiling with its
  // panel joints, and a glint.
  reflection: {
    ceiling: [[0, 0], [284, 0], [284, 40], [206, 58], [120, 50], [0, 66]],
    seams: [[92, 0, 78, 53], [176, 0, 163, 54], [246, 0, 240, 49]],
    glint: [[150, 0], [172, 0], [128, 124], [106, 124]],
  },
  led: { gap: 0.2, corner: 0.28, unlit: '#111216', unlitAlpha: 0.35, back: '#040405', module: [64, 32] },
};

const OPTIONS = [
  {
    key: 'headway',
    kind: 'choice',
    label: 'Train every',
    labelRu: 'Интервал поездов',
    default: 'auto',
    choices: [
      ['auto', 'By time of day', 'По времени суток'],
      ['90', '1.5 minutes', '1,5 мин'],
      ['120', '2 minutes', '2 мин'],
      ['180', '3 minutes', '3 мин'],
      ['240', '4 minutes', '4 мин'],
      ['300', '5 minutes', '5 мин'],
      ['480', '8 minutes', '8 мин'],
    ],
    // Any number of seconds; 0, as older savers stored it, is "by time of day".
    parse: (text) => (Number(text) > 0 ? String(Number(text)) : text === '0' ? 'auto' : null),
  },
  {
    key: 'languages',
    param: 'lang',
    kind: 'choice',
    label: 'Languages',
    labelRu: 'Язык табло',
    default: 'ru,en',
    choices: [['ru,en', 'Russian and English', 'Русский + English'], ['ru', 'Russian', 'Русский'], ['en', 'English', 'English']],
    parse: (text) => {
      const list = text.split(',').map((s) => s.trim()).filter((s) => s in STRINGS);
      return list.length ? list.join(',') : null;
    },
  },
  {
    ...BRIGHTNESS_OPTION,
    parse: (text) => (Number(text) > 0 ? String(Math.round(brightnessFrom(text) * 100)) : null),
  },
  { key: 'hours', kind: 'check', label: 'Follow the metro’s first and last trains', labelRu: 'Первый и последний поезд', default: '1' },
  { key: 'arrival', kind: 'check', label: 'Show “Train arrived” while a train is at the platform', labelRu: 'Сообщение «Поезд прибыл»', default: 'message', on: 'message', off: 'blank' },
  { key: 'cars', kind: 'check', label: 'Show how full the cars are', labelRu: 'Загруженность вагонов', default: '0' },
];
const option = (key) => OPTIONS.find((o) => o.key === key);

/** Lines and their stations, for the choosers. */
function places() {
  return LINES.map((line) => ({
    id: line.id,
    name: line.name,
    alt: line.nameEn,
    color: line.color,
    stations: line.stations.map(([ru, en]) => ({ name: ru, alt: en })),
  }));
}

/** What choosing a station puts in the address (and what the page remembers). */
function pick(groupId, stationName) {
  const line = LINES.find((l) => l.id === groupId);
  const station = line?.stations.find(([ru]) => ru === stationName);
  if (!station) return null;
  return { name: station[0], name_en: station[1], line: line.id, color: ledColor(line).slice(1), platform: null };
}

/**
 * The station out of what was given. A screen saver stores { line, station }, and an unknown
 * pair falls back to the default. A page address carries the names themselves, so any text and
 * any badge can be shown: { name, name_en, line, color }.
 */
function stationFrom(raw) {
  if (raw.station !== undefined || raw.name === undefined) {
    let line = LINES.find((l) => l.id === raw.line);
    let station = line?.stations.find(([ru]) => ru === raw.station);
    if (!station && raw.station === undefined && raw.name === undefined && raw.line !== undefined) {
      // A page address with only a line: the default name under that line's number.
      return { names: { ru: DEFAULT_STATION[0], en: DEFAULT_STATION[1] }, line: String(raw.line), color: colorFrom(raw.color) };
    }
    if (!station) {
      line = LINES.find((l) => l.id === DEFAULT_LINE);
      station = DEFAULT_STATION;
    }
    return { names: { ru: station[0], en: station[1] }, line: line.id, color: raw.color ? colorFrom(raw.color) : ledColor(line) };
  }
  return { names: { ru: raw.name, en: raw.name_en ?? raw.name }, line: String(raw.line ?? DEFAULT_LINE), color: colorFrom(raw.color) };
}

function colorFrom(text) {
  const hex = String(text ?? '').replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}` : DEFAULT_COLOR;
}

const positive = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== undefined && value !== '' ? Number(value) : fallback);

/**
 * A sign showing what `raw` asks for: a station (see stationFrom), the options above by key or
 * by address name, and for the page and for testing:
 *   dwell: seconds a train stays at the platform (8); period: seconds per language (6);
 *   tz: a time zone name for the clock; tint: 'camera' for the lilac cast phone cameras give;
 *   platform: the station the sign hangs at, if not the one before the destination;
 *   live: '1' on the page turns the car row on unless the address says otherwise;
 *   fixed: 'MM:SS', 'none' (a train at the platform) or 'closed' freezes the sign.
 * explicit: the names the page's address gave itself, as opposed to remembered settings.
 */
function create(raw = {}, explicit = new Set()) {
  let config = null;
  let values = null;
  let station = null;
  let fixed = null;
  let colors = [];
  let feedCars = null; // real car loads from the metro's feed, when the page has them
  const sim = new TrainSim({});

  const hours = () => (isOn(option('hours'), values.hours) ? hoursFor(LINES, station.line, station.names.ru, raw.platform || undefined) : null);

  function apply(next) {
    raw = next;
    const before = { values, station };
    values = optionValues(OPTIONS, raw);
    if (raw.live === '1' && !explicit.has('cars')) values.cars = '1';
    station = stationFrom(raw);
    config = {
      names: station.names,
      line: station.line,
      languages: values.languages.split(','),
      period: Math.max(1, positive(raw.period, 6)),
      timeZone: raw.tz || 'Europe/Moscow',
      arrival: values.arrival,
      cars: values.cars === '1',
    };
    fixed = typeof raw.fixed === 'string' && (raw.fixed === 'none' || raw.fixed === 'closed' || raw.fixed.includes(':')) ? fixedState(raw.fixed) : null;
    colors = palette(TINTS[raw.tint] ?? TINTS.white, station.color, brightnessFrom(values.brightness));
    const dwell = positive(raw.dwell, 8);
    const moved = !before.station || before.station.line !== station.line || before.station.names.ru !== station.names.ru;
    if (sim.dwell !== dwell) sim.dwell = dwell;
    if (moved || before.values.hours !== values.hours || !before.values) sim.setHours(hours());
    sim.setHeadway(values.headway === 'auto' ? 'auto' : Number(values.headway), Date.now());
    if (moved) feedCars = null;
  }
  apply(raw);

  return {
    panel: PANEL,
    housing: HOUSING,
    apply,
    get values() {
      return values;
    },
    get place() {
      return { group: station.line, station: station.names.ru };
    },
    /** The station in the sign's first language, so a title does not flip with the screen. */
    get title() {
      return station.names[config.languages[0]] ?? station.names.ru;
    },
    get badge() {
      return { cells: badgeCells(station.line), color: station.color };
    },
    /** The colour of every palette index ('#RRGGBB'; null for index 0, off). */
    get palette() {
      return colors;
    },
    get station() {
      return station;
    },
    get platform() {
      return raw.platform || null;
    },
    get frozen() {
      return fixed !== null;
    },
    /** How full the coming train's cars are, from the metro's feed; null goes back to made-up ones. */
    setCars(cars) {
      feedCars = cars;
    },
    /**
     * Draws the screen for the moment nowMs into fb. still: keep the train strip at rest.
     * Returns { sliding, text, lang }: whether to ask again soon rather than next second, the
     * screen in words, and its language.
     */
    frame(fb, nowMs, still = false) {
      const state = fixed ?? sim.state(nowMs);
      if (feedCars && state.remaining != null) state.cars = feedCars;
      const { view, sliding } = viewAt(nowMs, config, state, still);
      drawScreen(fb, view);
      return { sliding, text: describe(view), lang: view.lang };
    },
  };
}

export const moscow = {
  id: 'moscow',
  name: 'Moscow Metro: Big Circle Line',
  nameRu: 'Москва · БКЛ',
  groupLabel: 'Line',
  // What the page's live setting is called here: made-up car loads unless it is switched on.
  live: { label: 'Car loads', labelRu: 'Загруженность', simulated: 'Simulated', simulatedRu: 'Симуляция', live: 'From the metro (needs server.mjs)', liveRu: 'Из данных метро (нужен server.mjs)' },
  // In the page's address the station is these names; `name` says one is there at all.
  placeParams: ['name', 'name_en', 'line', 'color', 'platform'],
  placeAnchor: 'name',
  defaultPlace: { group: DEFAULT_LINE, station: DEFAULT_STATION[0] },
  options: OPTIONS,
  places,
  pick,
  create,
};
