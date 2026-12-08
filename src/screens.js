// Lays the sign's content out on the LED matrix.
//
// Positions were measured on a frontal photo of the real sign: the lit content spans
// 242 × 85 LEDs, here inset 7 columns and 5 rows on a 256 × 96 panel.

import { small } from './fonts/small.js';
import { bold } from './fonts/bold.js';
import { name as nameFont, nameLarge, badge } from './fonts/name.js';
import { digits, DIGIT_HEIGHT } from './fonts/digits.js';

export const PANEL = { width: 256, height: 96 };
// Palette indices in the framebuffer. 3–6 are the car-load colours.
export const COLOR = { off: 0, text: 1, line: 2, low: 3, medium: 4, mediumHigh: 5, high: 6 };

/** How full a car is, as the metro's feed words it, to a palette index. */
const LOAD_INDEX = { low: COLOR.low, medium: COLOR.medium, mediumhigh: COLOR.mediumHigh, high: COLOR.high };
export const loadColor = (level) => LOAD_INDEX[String(level).toLowerCase()] ?? COLOR.low;

/** A '#RRGGBB' colour at a fraction of its brightness. */
function dim(color, brightness) {
  if (brightness >= 1) return color;
  const channel = (i) => Math.round(parseInt(color.slice(i, i + 2), 16) * brightness).toString(16).padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The sign's brightness settings, in percent, and the fraction for whatever was asked for. */
export const BRIGHTNESS_LEVELS = [100, 75, 50, 30];
export function brightnessFrom(percent) {
  const value = Number(percent);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(10, value)) / 100 : 1;
}

/**
 * The CSS colour ('#RRGGBB') of every palette index, given the text and line colours (index 0
 * is off). brightness, 0–1, dims the lit LEDs, and with them their glow.
 */
export function palette(text, line, brightness = 1) {
  return [null, ...[text, line, '#22D07A', '#FFD21E', '#FF8A1E', '#FF4136'].map((color) => dim(color, brightness))];
}
export const BADGE_SIZE = 21; // the line badge is a disc this many LEDs across

const X = 7; // content origin on the panel
const Y = 5;
const CONTENT_WIDTH = 242;

const LAYOUT = {
  label: { x: 0, y: 0 },
  clock: { right: CONTENT_WIDTH, y: 0 },
  badge: { x: 0, y: 9 },
  name: { x: 24, y: 13 },
  arrives: { x: 0, y: 33 },
  digits: { y: 43 },
  minutes: { x: 0, unit: 70 },
  seconds: { x: 106, unit: 174 },
  unitBaseline: 83, // last lit row of the unit words, one above the digits' last row
  // Arrival screen (not on the real sign, which just blanks the lower half).
  arrived: { x: 0, y: 36 },
  train: { y: 78, height: 7, cars: 8, gap: 3 },
  // Car-load row under the digits, as on the sign's newer firmware.
  cars: { y: 86, height: 4, gap: 3 },
};

export const STRINGS = {
  ru: { label: 'Направление', arrives: 'Поезд прибывает через', min: 'мин', sec: 'сек', arrived: 'Поезд прибыл', first: 'Первый поезд в', hour: 'ч' },
  en: { label: 'Destination', arrives: 'Train arrives in', min: 'min', sec: 'sec', arrived: 'Train arrived', first: 'First train at', hour: 'h' },
};

/** How far off screen the train strip starts and ends its slide, in LED columns. */
export const TRAIN_TRAVEL = CONTENT_WIDTH + 4;

const pad2 = (n) => String(n).padStart(2, '0');

// Words shortened, one at a time and only as far as needed, when a station name is too wide.
const ABBREVIATIONS = [
  ['Университет', 'Ун-т'], ['Universitet', 'Univ.'],
  ['Бульвар', 'Б-р'], ['Bulvar', 'Blvd'],
  ['Площадь', 'Пл.'], ['площадь', 'пл.'], ['Ploshchad', 'Pl.'],
  ['Проспект', 'Пр-т'], ['проспект', 'пр-т'], ['Prospekt', 'Pr.'],
  ['Улица', 'Ул.'], ['Ulitsa', 'Ul.'],
  ['имени', 'им.'], ['Imeni', 'im.'],
  ['Генерала', 'Ген.'], ['Generala', 'Gen.'],
  ['Академика', 'Ак.'], ['Akademika', 'Akad.'],
  ['Адмирала', 'Адм.'], ['Admirala', 'Adm.'],
];

/** The name as it fits in maxWidth LEDs: unchanged if it does, otherwise with words abbreviated. */
export function fitName(text, font, maxWidth) {
  let fitted = text;
  for (const [word, short] of ABBREVIATIONS) {
    if (font.measure(fitted) <= maxWidth) break;
    fitted = fitted.replace(word, short);
  }
  return fitted;
}

function drawClipped(fb, font, text, x, y, color, maxRight) {
  let cx = x;
  for (const ch of text) {
    const g = font.glyph(ch);
    if (cx + g.width > maxRight) break;
    fb.blit(g, cx, y - font.ascent, color);
    cx += g.width + font.spacing;
  }
}

/**
 * The line badge with its top-left at (x, y): a disc in the line colour with the line's number
 * cut out of it as dark LEDs.
 */
export function drawBadge(fb, x, y, line) {
  fb.fillDisc(x, y, BADGE_SIZE, COLOR.line);
  const font = [...line].every((ch) => badge.has(ch)) ? badge : bold;
  const left = x + Math.round((BADGE_SIZE - font.measure(line)) / 2);
  const top = y + Math.floor((BADGE_SIZE - font.capHeight) / 2);
  fb.drawText(font, line, left, top, COLOR.off);
}

/**
 * A train seen from the side as a strip of cars with a slanted nose, the shape the sign's
 * newer firmware uses for its car-load row. `where` is its row and height, `colors` one
 * palette index per car, `offset` shifts it right (positive) or left of rest.
 */
function drawTrain(fb, { y, height, gap }, colors, offset = 0) {
  // Eight cars are 27 LEDs each; fewer cars are longer, so the train spans the same width.
  const carWidth = Math.floor((8 * 27 + 8 * gap) / colors.length) - gap;
  colors.forEach((color, car) => {
    for (let j = 0; j < height; j++) {
      const nose = car === 0 ? height - 1 - j : 0;
      for (let i = nose; i < carWidth; i++) {
        const x = offset + car * (carWidth + gap) + i;
        if (x >= 0 && x < CONTENT_WIDTH) fb.set(X + x, Y + y + j, color);
      }
    }
  });
}

/**
 * view = {
 *   lang: 'ru' | 'en',
 *   name: station name in that language,
 *   line: text inside the line badge, e.g. '11',
 *   date: 'dd.MM.yyyy', time: 'HH:mm',
 *   remaining: whole seconds until the train arrives, or null while it is at the platform,
 *   closed: 'HH:MM' of the day's first train while none are running (remaining is null too),
 *   arrival: what to show at the platform: 'message' (default) or 'blank' as on the real sign,
 *   trainOffset: columns the train strip is away from its resting place (default 0),
 *   cars: how full each car of the coming train is ('low' | 'medium' | 'mediumHigh' | 'high'),
 *         drawn as a coloured row under the countdown; omit for no row
 * }
 */
export function drawScreen(fb, view) {
  const s = STRINGS[view.lang] ?? STRINGS.ru;
  const L = LAYOUT;
  fb.clear();

  fb.drawText(small, s.label, X + L.label.x, Y + L.label.y, COLOR.text);
  fb.drawText(small, `${view.date} ${view.time}`, X + L.clock.right, Y + L.clock.y, COLOR.text, 'right');

  drawBadge(fb, X + L.badge.x, Y + L.badge.y, view.line);

  const name = fitName(view.name, nameFont, CONTENT_WIDTH - L.name.x);
  drawClipped(fb, nameFont, name, X + L.name.x, Y + L.name.y, COLOR.text, X + CONTENT_WIDTH);

  const unitY = Y + L.unitBaseline - (nameFont.capHeight - 1);
  if (view.closed) {
    // No trains at this hour (not on the real sign, as far as is known): when the first one is
    // due, laid out like the countdown, with hours and minutes where minutes and seconds go.
    const [hours, minutes] = view.closed.split(':');
    fb.drawText(bold, s.first, X + L.arrives.x, Y + L.arrives.y, COLOR.text);
    fb.drawText(digits, hours, X + L.minutes.x, Y + L.digits.y, COLOR.text);
    fb.drawText(nameFont, s.hour, X + L.minutes.unit, unitY, COLOR.text);
    fb.drawText(digits, minutes, X + L.seconds.x, Y + L.digits.y, COLOR.text);
    fb.drawText(nameFont, s.min, X + L.seconds.unit, unitY, COLOR.text);
    return;
  }

  if (view.remaining == null && view.arrival !== 'blank') {
    fb.drawText(nameLarge, s.arrived, X + L.arrived.x, Y + L.arrived.y, COLOR.text);
    drawTrain(fb, L.train, new Array(L.train.cars).fill(COLOR.line), view.trainOffset ?? 0);
    return;
  }

  fb.drawText(bold, s.arrives, X + L.arrives.x, Y + L.arrives.y, COLOR.text);

  if (view.remaining == null) return;

  const total = Math.min(Math.max(0, view.remaining), 99 * 60 + 59);
  fb.drawText(digits, pad2(Math.floor(total / 60)), X + L.minutes.x, Y + L.digits.y, COLOR.text);
  fb.drawText(nameFont, s.min, X + L.minutes.unit, unitY, COLOR.text);
  fb.drawText(digits, pad2(total % 60), X + L.seconds.x, Y + L.digits.y, COLOR.text);
  fb.drawText(nameFont, s.sec, X + L.seconds.unit, unitY, COLOR.text);
  if (view.cars?.length) drawTrain(fb, L.cars, view.cars.map(loadColor));
}

export const CONTENT_BOTTOM = Y + LAYOUT.digits.y + DIGIT_HEIGHT;

/** The screen in words, for screen readers: "Направление ЦСКА. Поезд прибывает через 1 мин 34 сек". */
export function describe(view) {
  const s = STRINGS[view.lang] ?? STRINGS.ru;
  const head = `${s.label} ${view.name}.`;
  if (view.closed) return `${head} ${s.first} ${view.closed}`;
  if (view.remaining == null) return view.arrival === 'blank' ? head : `${head} ${s.arrived}`;
  const total = Math.max(0, view.remaining);
  return `${head} ${s.arrives} ${Math.floor(total / 60)} ${s.min} ${total % 60} ${s.sec}`;
}
