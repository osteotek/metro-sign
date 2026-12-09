// Lays the London indicator's content out on its LED matrix.
//
// Measured on a frontal photo of the indicator at Mile End (reference/london): the matrix is
// 256 LEDs wide and 32 tall, three rows of text 11 LEDs apart (9 for a capital, 1 more for a
// descender, and a dark row). A row has the train's place in the queue in the first six
// columns, its destination from column 9, and the time in a field of its own on the right:
// the minutes ending at column 228 and "min" or "mins" from column 235, the last letter in
// the last column. The clock is a strip of 60 columns and 8 rows right under the matrix, in
// the middle, and in the same grid — so the sign is drawn as one matrix of 256 × 40 of which
// only the windows (see WINDOWS) have LEDs.
//
// Other indicators of the same make lay the same matrix out differently, and those are here
// as KINDS: smaller letters in rows 8 apart (Northwood), two rows 12 apart (Camden Town, on
// the Northern line), and the Central line's own, in orange with the line's name in green.

import { central, clock as clockFont, small, tall } from './fonts/text.js';

export const PANEL = { width: 256, height: 40 };
const CLOCK = { x: 98, y: 32 }; // where the clock's first figure starts
/** Where the matrix has LEDs: the rows of text, and the clock's strip under their middle. */
export const WINDOWS = [
  { x: 0, y: 0, width: 256, height: 32 },
  { x: 96, y: 32, width: 64, height: 8 },
];

// Palette indices, and each one's colour at full brightness.
export const COLOR = { off: 0, amber: 1, orange: 2, green: 3 };
export const COLORS = ['#FFA81E', '#FF6A1C', '#8CF03C'];

/**
 * The kinds of indicator. For each: its letters; the top row of each line of text; the
 * destination's first column; how the time is set (`field`: minutes ending at one fixed
 * column and the unit starting at another, as at Mile End; `edge`: against the right-hand
 * edge); whether the clock has its colons lit (Mile End's were dark when photographed); and
 * for the Central line's, its colour, its capital M, and the row of its green line.
 */
export const KINDS = {
  three: { font: tall, rows: [0, 11, 22], destination: 9, time: 'field', colons: false, color: COLOR.amber },
  small: { font: small, rows: [4, 12, 20], destination: 10, time: 'edge', colons: true, color: COLOR.amber },
  two: { font: tall, rows: [5, 17], destination: 14, time: 'field', colons: true, color: COLOR.amber },
  central: { font: central, rows: [0, 10], destination: 9, time: 'edge', capital: true, color: COLOR.orange, lineRow: 21 },
};

const MINUTES_END = 229; // one past the last column of the minutes, where they have a field
const UNIT = 235; // the first column of "min" there

/** Minutes on show for a train `seconds` away: 0 once it is less than half a minute off. */
const minutesOf = (seconds) => Math.round(Math.max(0, seconds) / 60);

/**
 * What the time column says for a train `seconds` away: '4 mins', '1 min', or nothing once it
 * is less than half a minute off — an indicator photographed at Camden Town had a blank there
 * for its first train, with '1 min' for the second.
 */
export function timeText(seconds, capital = false) {
  const minutes = minutesOf(seconds);
  const unit = capital ? 'Min' : 'min';
  return minutes < 1 ? '' : `${minutes} ${unit}${minutes === 1 ? '' : 's'}`;
}

/** The destination as the indicators word it: TfL's own 'Check Front of Train' has its Of in capitals there. */
export const destinationText = (name) => (/^check front of train$/i.test(name) ? 'Check Front Of Train' : name);

function drawClipped(fb, font, string, x, y, color, maxRight) {
  let cx = x;
  for (const ch of string) {
    const g = font.glyph(ch);
    if (cx + g.width > maxRight) break;
    fb.blit(g, cx, y, color);
    cx += g.width + font.spacing;
  }
}

/** One train's row with its top at y: its number, where it is going, and how far off it is. */
function drawRow(fb, kind, y, ordinal, train) {
  const { font, color } = kind;
  fb.drawText(font, String(ordinal), 0, y, color);
  const time = timeText(train.seconds, kind.capital);
  let right = fb.width;
  if (time) {
    const [minutes, unit] = time.split(' ');
    // Against the edge, the unit ends in the last column (three dark columns after the minutes on the Central line's).
    const unitLeft = kind.time === 'field' ? UNIT : fb.width - font.measure(unit);
    const minutesEnd = kind.time === 'field' ? MINUTES_END : unitLeft - (kind.capital ? 3 : font.glyph(' ').width + 2 * font.spacing);
    fb.drawText(font, unit, unitLeft, y, color);
    right = fb.drawText(font, minutes, minutesEnd, y, color, 'right') - font.measure(minutes);
  }
  drawClipped(fb, font, destinationText(train.destination), kind.destination, y, color, right - 4);
}

/** The clock: hours, minutes and seconds in heavy figures, with the colons between them where they are lit. */
function drawClock(fb, kind, t) {
  const two = (value) => String(value).padStart(2, '0');
  if (kind.font === central) {
    // The Central line's: hours and minutes only, in the small figures.
    const text = [two(t.hour), two(t.minute)];
    const x = 96 + (64 - 28) / 2;
    fb.drawText(small, text[0], x, CLOCK.y, kind.color);
    fb.drawText(small, text[1], x + 17, CLOCK.y, kind.color);
    for (const dy of [1, 4]) fb.fillRect(x + 13, CLOCK.y + dy, 2, 2, kind.color);
    return;
  }
  [t.hour, t.minute, t.second].forEach((value, i) => fb.drawText(clockFont, two(value), CLOCK.x + i * 22, CLOCK.y, kind.color));
  if (kind.colons) {
    for (const x of [CLOCK.x + 18, CLOCK.x + 40]) for (const dy of [1, 5]) fb.fillRect(x, CLOCK.y + dy, 2, 2, kind.color);
  }
}

/**
 * view = {
 *   kind: which indicator, a key of KINDS,
 *   trains: the coming trains in order, each { destination, seconds },
 *   clock: London time's fields (see core/clock.js),
 *   line: the line's name, for the Central line indicator's green row
 * }
 * With no trains only the clock shows (and the Central line's green row).
 */
export function drawScreen(fb, view) {
  fb.clear();
  const kind = KINDS[view.kind] ?? KINDS.three;
  view.trains.slice(0, kind.rows.length).forEach((train, i) => drawRow(fb, kind, kind.rows[i], i + 1, train));
  if (kind.lineRow !== undefined) {
    const text = `${view.line} Line`;
    fb.drawText(kind.font, text, Math.round((fb.width - kind.font.measure(text)) / 2), kind.lineRow, COLOR.green);
  }
  drawClock(fb, kind, view.clock);
}

/** The screen in words, for screen readers. */
export function describe(view) {
  const kind = KINDS[view.kind] ?? KINDS.three;
  const two = (value) => String(value).padStart(2, '0');
  const time = `${two(view.clock.hour)}:${two(view.clock.minute)}${kind.font === central ? '' : `:${two(view.clock.second)}`}`;
  const rows = view.trains.slice(0, kind.rows.length).map((train, i) => `${i + 1} ${destinationText(train.destination)}${timeText(train.seconds) ? `, ${timeText(train.seconds)}` : ''}`);
  return [...rows, time].join('. ');
}
