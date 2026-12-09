// Lays the Berlin display's content out on its LED matrix, as it read until 2024.
//
// Sampled from photos in which every LED shows (reference/berlin; tools/sample-lattice.py):
//
// The small display (Friedrichsfelde) is 192 × 28. A train's row has its line number in
// columns 0 to 17, in a face 11 tall that starts one row down; the destination from column 30,
// in the 10-tall face, one row lower; "in" from column 148; the minutes ending at column 170;
// and "min" from column 175 to the last column. A running text is 7 tall, in rows 19 to 25
// with tails below. Two trains stand 14 rows apart (a concourse display's rows are).
//
// The large display (Alexanderplatz, Bundestag) is 192 × 56: a train's place is 28 rows, the
// first starting two rows down, with a line number 16 tall and the destination four rows
// below its top. With a running text it has three lines instead: the first train as before, a
// second one in the 10-tall face throughout from row 25, and the text from row 39.
//
// From a video (Alexanderplatz, 2015): the destination of a train coming in blinks, a second
// lit and a second dark, with no time beside it; a running text moves 45 columns a second
// (91 letters passed in 11 seconds, 127 in 15: 8.3 a second, in a face 5.5 columns to the
// letter), and when it has run through, the second train takes its place.

import { bold, lineLarge, lineSmall, running } from './fonts/text.js';

export const SMALL = { width: 192, height: 28 };
export const LARGE = { width: 192, height: 56 };
export const ORANGE = '#FFA01C';

const DESTINATION = 30; // a destination's first column
const IN = 148; // the first column of "in"
const MINUTES_END = 171; // one past the last column of the minutes
const UNIT = 175; // the first column of "min"
export const SCROLL = 45; // columns a second a running text moves
export const PAUSE = 10; // seconds the second train shows between two runs of the text

/** Minutes on show for a train `seconds` away: 0 once it is under half a minute off, when it is coming in. */
export const minutesOf = (seconds) => Math.round(Math.max(0, seconds) / 60);

function drawClipped(fb, font, string, x, y, maxRight) {
  let cx = x;
  for (const ch of string) {
    const g = font.glyph(ch);
    if (cx + g.width > maxRight) break;
    fb.blit(g, cx, y, 1);
    cx += g.width + font.spacing;
  }
}

/**
 * A train with its text line's top at y. numberFont and numberY: its line number's face and top.
 * Its destination is left dark while it comes in and `blink` is off.
 */
function drawTrain(fb, train, y, numberFont, numberY, blink) {
  fb.drawText(numberFont, train.line, 0, numberY, 1);
  const minutes = minutesOf(train.seconds);
  if (minutes < 1) {
    if (blink) drawClipped(fb, bold, train.destination, DESTINATION, y, fb.width);
    return;
  }
  fb.drawText(bold, 'in', IN, y, 1);
  fb.drawText(bold, String(minutes), MINUTES_END, y, 1, 'right');
  fb.drawText(bold, 'min', UNIT, y, 1);
  drawClipped(fb, bold, train.destination, DESTINATION, y, IN - 2);
}

/** A running text with its top at y, `offset` columns into its run: it comes in from the right. */
function drawRunning(fb, font, text, y, offset) {
  let cx = fb.width - offset;
  for (const ch of text) {
    const g = font.glyph(ch);
    if (cx + g.width > 0 && cx < fb.width) fb.blit(g, cx, y, 1);
    cx += g.width + font.spacing;
  }
}

/** The face a display's running text is in, and how many seconds one run of `text` across it takes. */
export const runningFont = (size) => (size === 'large' ? bold : running);
export const runSeconds = (size, text) => (SMALL.width + runningFont(size).measure(text)) / SCROLL;

/**
 * view = {
 *   size: 'small' or 'large',
 *   trains: the coming trains in order, each { line: 'U5', destination, seconds },
 *   blink: whether the blinking destination of a train coming in is lit at this moment,
 *   text: a running text, or '' for none,
 *   run: seconds into the text's run, or null while it is not running (the second train shows)
 * }
 */
export function drawScreen(fb, view) {
  fb.clear();
  const [first, second] = view.trains;
  const running = view.text && view.run !== null && view.run !== undefined;
  const offset = running ? Math.floor(view.run * SCROLL) : 0;
  if (view.size === 'large') {
    if (first) drawTrain(fb, first, 6, lineLarge, 2, view.blink);
    if (running) {
      if (second) drawTrain(fb, second, 25, bold, 25, view.blink);
      drawRunning(fb, bold, view.text, 39, offset);
    } else if (second) drawTrain(fb, second, 34, lineLarge, 30, view.blink);
    return;
  }
  if (first) drawTrain(fb, first, 2, lineSmall, 1, view.blink);
  if (running) drawRunning(fb, runningFont('small'), view.text, 19, offset);
  else if (second) drawTrain(fb, second, 16, lineSmall, 15, view.blink);
}

/** The screen in words, for screen readers. */
export function describe(view) {
  const rows = view.trains.slice(0, 2).map((t) => `${t.line} ${t.destination}${minutesOf(t.seconds) ? `, in ${minutesOf(t.seconds)} min` : ''}`);
  return [...rows, ...(view.text ? [view.text] : [])].join('. ') || 'Kein Zug';
}

