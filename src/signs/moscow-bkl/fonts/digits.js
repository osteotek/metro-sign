// The big countdown digits: 31 × 42 LEDs, 6-LED strokes, corners cut at 45°.
//
// The outline of "0" and "1" was sampled LED by LED from a frontal photo; the other eight are
// built from the same parts (chamfered ring, bars, hooks, diagonals) to match the user's photos.

import { Font } from '../../../core/font.js';

const W = 31;
const H = 42;
const T = 6; // stroke thickness
const CO = 6; // outer corner cut
const CI = 4; // inner corner cut
const HOOK = 4; // how far a hook hangs past a bar
const WAIST = 2; // corner cut where two bowls meet
const BOWL = 15; // row where the lower bowl of 5 and 6 starts
const DIAG = 9; // horizontal thickness of a diagonal

/** Rectangle [x0, x1) × [y0, y1) with its corners cut by ch = [topLeft, topRight, bottomRight, bottomLeft]. */
function oct(x, y, x0, y0, x1, y1, ch) {
  if (x < x0 || x >= x1 || y < y0 || y >= y1) return false;
  const l = x - x0;
  const r = x1 - 1 - x;
  const t = y - y0;
  const b = y1 - 1 - y;
  return l + t >= ch[0] && r + t >= ch[1] && r + b >= ch[2] && l + b >= ch[3];
}

/** A stroke-thick ring between an outer and an inner cut-corner rectangle. */
function ring(x, y, y0, y1, outer, inner) {
  return oct(x, y, 0, y0, W, y1, outer) && !oct(x, y, T, y0 + T, W - T, y1 - T, inner);
}

/** Diagonal band: at row y it covers DIAG columns starting at a point sliding from xa (row ya) to xb (row yb). */
function diagonal(x, y, ya, xa, yb, xb) {
  if (y < ya || y >= yb) return false;
  const left = Math.round(xa + ((xb - xa) * (y - ya)) / (yb - 1 - ya));
  return x >= left && x < left + DIAG;
}

const rect = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
const MID = H / 2;

const SHAPES = {
  0: (x, y) => ring(x, y, 0, H, [CO, CO, CO, CO], [CI, CI, CI, CI]),

  1: (x, y) => rect(x, y, 0, 0, 18, T) || rect(x, y, 12, 0, 18, H) || rect(x, y, 0, H - T, W, H),

  2: (x, y) =>
    (ring(x, y, 0, MID + T, [CO, CO, 0, 0], [CI, CI, 0, 0]) &&
      (y < T || (x >= W - T - CI && y < 17) || (x < T + CI && y < T + HOOK))) ||
    diagonal(x, y, 14, W - DIAG, H - T, 0) ||
    rect(x, y, 0, H - T, W, H),

  3: (x, y) => {
    const top = ring(x, y, 0, MID + T / 2, [CO, CO, WAIST, 0], [CI, CI, WAIST, 0]);
    const bottom = ring(x, y, MID - T / 2, H, [0, WAIST, CO, CO], [0, WAIST, CI, CI]);
    if (!top && !bottom) return false;
    return (
      y < T ||
      y >= H - T ||
      x >= W - T - CI ||
      (y >= MID - T / 2 && y < MID + T / 2 && x >= 10) ||
      (x < T + CI && (y < T + HOOK || y >= H - T - HOOK))
    );
  },

  4: (x, y) =>
    rect(x, y, W - T - 4, 0, W - 4, H) || rect(x, y, 0, 24, W, 24 + T) || diagonal(x, y, 0, W - 4 - DIAG, 24, 0),

  5: (x, y) =>
    rect(x, y, 0, 0, W, T) ||
    rect(x, y, 0, 0, T, BOWL + T) ||
    (ring(x, y, BOWL, H, [0, CO, CO, CO], [0, CI, CI, CI]) && !(x < T && y >= BOWL + T && y < H - T - HOOK)),

  6: (x, y) =>
    (ring(x, y, 0, BOWL + T, [CO, CO, 0, 0], [CI, CI, 0, 0]) &&
      (x < T || y < T || (x >= W - T - CI && y < T + HOOK))) ||
    ring(x, y, BOWL, H, [0, CO, CO, CO], [0, CI, CI, CI]),

  7: (x, y) =>
    (oct(x, y, 0, 0, W, T, [0, CO, 0, 0]) ||
      rect(x, y, 0, 0, T, T + HOOK + 1) ||
      oct(x, y, W - T, 0, W, 11, [0, CO, 0, 0])) ||
    diagonal(x, y, 9, W - DIAG, 22, 13) ||
    rect(x, y, 13, 20, 13 + T, H),

  8: (x, y) =>
    ring(x, y, 0, MID + T / 2, [CO, CO, WAIST, WAIST], [CI, CI, WAIST, WAIST]) ||
    ring(x, y, MID - T / 2, H, [WAIST, WAIST, CO, CO], [WAIST, WAIST, CI, CI]),

  // 9 is the 6 turned upside down.
  9: (x, y) => SHAPES[6](W - 1 - x, H - 1 - y),
};

const glyphs = new Map();
for (const [digit, shape] of Object.entries(SHAPES)) {
  const rows = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += shape(x, y) ? '#' : '.';
    rows.push(row);
  }
  glyphs.set(digit, { width: W, rows });
}

export const digits = new Font({ capHeight: H, spacing: 3, glyphs });
export const DIGIT_WIDTH = W;
export const DIGIT_HEIGHT = H;
