// Lays the New York countdown clock's content out on its LED matrix.
//
// Measured on a frontal photo of a platform sign (3.44 photo px per LED): text rows repeat every
// 16 LEDs; the panel is 32 rows by about 176 columns; a bullet is 14 LEDs across with two dark
// rows under it; capitals are 11 LEDs tall and start two rows below the bullet's top; the time
// ends at the last column. The four-row board at fare control has the same rows; its unlit LEDs
// span 268.5 columns (± 3) on a frontal photo, with 263 columns of content starting about 3 in,
// so it is taken as 272: seventeen 16-LED modules.

import { dim } from '../../core/color.js';
import { bigFigure, figure, tag, text } from './fonts/text.js';

export const ROW = 16; // LED rows per line of text
export const PLATFORM = { width: 176, height: 2 * ROW };
export const BOARD = { width: 272, height: 4 * ROW };
export const BULLET = 14;

// Palette indices: the sign's LEDs have a red and a green die each.
export const COLOR = { off: 0, green: 1, red: 2, amber: 3 };

/** The colour of every palette index ('#RRGGBB'; null for off), dimmed by brightness (0–1). */
export function palette(brightness = 1) {
  return [null, ...['#A8F03C', '#FF3B30', '#FFB020'].map((color) => dim(color, brightness))];
}

/**
 * The colour a route's bullet lights in: the 1, 2 and 3 are red, the 4, 5 and 6 green. The L's
 * grey is beyond a red-and-green LED; its own sign writes the letter in amber.
 */
export const bulletColor = (route) => (route === 'L' ? COLOR.amber : '123'.includes(route[0]) ? COLOR.red : COLOR.green);
const EXPRESS = new Set(['2', '3', '4', '5']); // express in Manhattan; the <6> is local there

// Destinations as the signs shorten them, tried in turn until the name fits.
const SHORTER = [
  ['Brooklyn Bridge-City Hall', 'Brooklyn Bridge'],
  ['Brooklyn College', 'Bklyn Col'],
  ['Van Cortlandt Park', 'Van Cortlandt Pk'],
  ['Penn Station', 'Penn Sta'],
  ['Bedford Park Blvd-Lehman College', 'Bedford Pk Blvd'],
  ['Brooklyn', 'Bklyn'],
  ['Heights', 'Hts'],
  ['Center', 'Ctr'],
  [' Park', ' Pk'],
  [/-.*$/, ''], // only the first of two names
  [' Av', ''],
  [' St', ''],
];

/** The name as it fits in maxWidth LEDs: unchanged if it does, otherwise shortened step by step. */
export function fitName(name, maxWidth) {
  let fitted = name;
  for (const [long, short] of SHORTER) {
    if (text.measure(fitted) <= maxWidth) break;
    fitted = fitted.replace(long, short);
  }
  return fitted;
}

function drawClipped(fb, string, x, y, color, maxRight) {
  let cx = x;
  for (const ch of string) {
    const g = text.glyph(ch);
    if (cx + g.width > maxRight) break;
    fb.blit(g, cx, y, color);
    cx += g.width + text.spacing;
  }
}

/**
 * A route bullet with its top-left at (x, y): a disc, or a diamond for an express such as the
 * <6>, with the route's figure left dark inside it. route: '4', '6X', …
 */
export function drawBullet(fb, x, y, route, color = bulletColor(route)) {
  const express = route.endsWith('X');
  if (express) {
    const half = BULLET / 2;
    for (let j = 0; j < BULLET; j++) {
      for (let i = 0; i < BULLET; i++) {
        if (Math.abs(i + 0.5 - half) + Math.abs(j + 0.5 - half) <= half) fb.set(x + i, y + j, color);
      }
    }
  } else fb.fillDisc(x, y, BULLET, color);
  const font = express ? figure : bigFigure;
  const glyph = font.glyph(route[0]);
  fb.blit(glyph, x + Math.round((BULLET - glyph.width) / 2), y + (BULLET - font.capHeight) / 2, COLOR.off);
}

const ARROWS = {
  left: ['...#.....', '..##.....', '.########', '#########', '.########', '..##.....', '...#.....'],
  right: ['.....#...', '.....##..', '########.', '#########', '########.', '.....##..', '.....#...'],
  down: ['..###..', '..###..', '..###..', '..###..', '..###..', '#######', '.#####.', '..###..', '...#...'],
};

function drawArrow(fb, x, y, kind, color) {
  const art = ARROWS[kind];
  const glyph = { width: art[0].length, rows: art };
  fb.blit(glyph, x + Math.floor((9 - glyph.width) / 2), y + Math.floor((BULLET - art.length) / 2), color);
}

/** A boxed three-letter tag, 21 × 14 LEDs, with its top-left at (x, y). */
function drawTag(fb, x, y, letters, color) {
  const width = 21;
  for (let i = 0; i < width; i++) {
    fb.set(x + i, y, color);
    fb.set(x + i, y + BULLET - 1, color);
  }
  for (let j = 0; j < BULLET; j++) {
    fb.set(x, y + j, color);
    fb.set(x + width - 1, y + j, color);
  }
  fb.drawText(tag, letters, x + Math.round((width - tag.measure(letters)) / 2), y + 2, color);
}

/** '2min' for a train due in that many seconds; never below zero. */
export const minutes = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}min`;

/**
 * One train's row with its top at y0. train: { route, destination, seconds } (seconds until it
 * arrives), ordinal: its place in the queue, or 0 for none.
 * where: { x, right, arrow?, tags? } — the content's first and one-past-last columns, and for
 * the board the arrow and the two tags (uptown or downtown, express or local).
 */
function drawRow(fb, y0, train, ordinal, where) {
  // An arriving train's row turns red, all but its bullet (seen at Nevins Street), and stays
  // steadily red, without flashing, until the train has left (timed on the 14 St video).
  const color = train.seconds < 60 ? COLOR.red : COLOR.green;
  let x = where.x;
  if (where.board) {
    drawArrow(fb, x, y0, EXPRESS.has(train.route) ? 'down' : 'left', color);
    x += 10;
  } else if (ordinal) {
    fb.drawText(text, `${ordinal}.`, x, y0 + 2, color);
    x += 12;
  }
  drawBullet(fb, x, y0, train.route);
  x += BULLET + (where.board ? 6 : 4);
  if (where.board) {
    drawTag(fb, x, y0, train.direction === 'S' ? 'DWN' : 'UPT', color);
    drawTag(fb, x + 24, y0, EXPRESS.has(train.route) ? 'EXP' : 'LCL', color);
    x += 47;
  }
  const time = minutes(train.seconds);
  const timeLeft = where.right - text.measure(time);
  fb.drawText(text, time, timeLeft, y0 + 2, color);
  drawClipped(fb, fitName(train.destination, timeLeft - 3 - x), x, y0 + 2, color, timeLeft - 2);
}

/**
 * A row of the L line's own sign, the simpler one the MTA built itself (photographed at
 * Lorimer St): the letter in amber, the borough the train is bound for in green capitals, and
 * the time in amber as '5 Min'. No number, no bullet, and nothing turns red.
 */
function drawCanarsieRow(fb, y0, train) {
  fb.drawText(text, 'L', 0, y0 + 2, COLOR.amber);
  fb.drawText(text, train.direction === 'S' ? 'BROOKLYN' : 'MANHATTAN', 24, y0 + 2, COLOR.green);
  fb.drawText(text, `${Math.floor(Math.max(0, train.seconds) / 60)} Min`, fb.width, y0 + 2, COLOR.amber, 'right');
}

/**
 * The message some signs show instead of a countdown as a train comes in (photographed at
 * Parsons Blvd: "179 St - bound / train arriving"): two centred lines in red.
 */
function drawArriving(fb, train) {
  const bound = `${fitName(train.destination, fb.width - text.measure('-bound'))}-bound`;
  [bound, 'train arriving'].forEach((line, i) => {
    fb.drawText(text, line, Math.round((fb.width - text.measure(line)) / 2), i * ROW + 2, COLOR.red);
  });
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The two lines of the idle screen for a local time (see core/clock.js): date, then time. */
export function idleLines(t) {
  const hour = t.hour % 12 === 0 ? 12 : t.hour % 12;
  return [`${WEEKDAYS[t.weekday]}, ${MONTHS[t.month - 1]} ${t.day}`, `${hour}:${String(t.minute).padStart(2, '0')} ${t.hour < 12 ? 'a.m.' : 'p.m.'}`];
}

/**
 * view = {
 *   layout: 'platform' (two rows, the second taking turns), 'board' (four rows at once) or
 *           'canarsie' (the L line's sign: the next two trains),
 *   trains: the coming trains in order, each { route, destination, seconds, direction },
 *   turn: which of the following trains the platform sign's second row shows (0, 1, 2 …),
 *   clock: local time fields, shown as date and time when there are no trains,
 *   message: show "…-bound / train arriving" in place of the rows while the next train comes in
 * }
 */
export function drawScreen(fb, view) {
  fb.clear();
  const board = view.layout === 'board';
  const rows = board ? 4 : 2;
  if (!view.trains.length) {
    // The idle screen: the date in red over the time in green, centred, in the middle two rows.
    const top = ((rows - 2) / 2) * ROW;
    idleLines(view.clock).forEach((line, i) => {
      fb.drawText(text, line, Math.round((fb.width - text.measure(line)) / 2), top + i * ROW + 2, i === 0 ? COLOR.red : COLOR.green);
    });
    return;
  }
  if (board) {
    view.trains.slice(0, 4).forEach((train, i) => drawRow(fb, i * ROW, train, 0, { x: 4, right: fb.width - 4, board: true }));
    return;
  }
  if (view.layout === 'canarsie') {
    view.trains.slice(0, 2).forEach((train, i) => drawCanarsieRow(fb, i * ROW, train));
    return;
  }
  if (view.message && view.trains[0].seconds < 60) {
    drawArriving(fb, view.trains[0]);
    return;
  }
  drawRow(fb, 0, view.trains[0], 1, { x: 0, right: fb.width });
  const following = view.trains.length - 1;
  if (following > 0) {
    const index = 1 + (view.turn % Math.min(following, FOLLOWING));
    drawRow(fb, ROW, view.trains[index], index + 1, { x: 0, right: fb.width });
  }
}

/**
 * How many of the trains after the next one the second row takes turns showing: two, the
 * second and the third. Timed on a video of the sign at 14 St–Union Sq (June 2025; see
 * reference/new-york/SOURCES.md): the row changed every four seconds, between 2. and 3. only.
 */
export const FOLLOWING = 2;

/** The screen in words, for screen readers: "6 to Pelham Bay Park, 2 min. 4 to Woodlawn, 5 min." */
export function describe(view) {
  if (!view.trains.length) return idleLines(view.clock).join(', ');
  const shown = view.layout === 'board' ? view.trains.slice(0, 4) : view.trains.slice(0, view.layout === 'canarsie' ? 2 : 1 + FOLLOWING);
  return shown.map((t) => `${t.route.replace('X', ' express')} to ${t.destination}, ${Math.floor(Math.max(0, t.seconds) / 60)} min`).join('. ');
}
