// Station-name font (also used for the "мин" / "сек" unit words).
//
// On the sign this face has a 14-LED cap height, a 10-LED x-height and 2-LED strokes whose
// round corners step in by two LEDs. Only a couple of dozen of its letters appear in the
// reference photos, so the glyphs are drawn here as centre-line strokes and rasterised with a
// 2×2 pen, which reproduces the letters that are visible and keeps the rest consistent.
//
// Stroke coordinates: x from the glyph's left edge, y = 0 at the cap line, 12 at the baseline
// (the pen adds one LED right and down). Lowercase x-height starts at y = 4, descenders reach
// y = 16, accents sit at negative y. Points are "x,y" separated by spaces, strokes by ';'.

import { Font } from '../../../core/font.js';

const CAP = 14;
const ASCENT = 4;
const DESCENT = 4;

// Shared shapes.
const o = '2,4 4,4 6,6 6,10 4,12 2,12 0,10 0,6 2,4'; // lowercase bowl
const c = '6,6 4,4 2,4 0,6 0,10 2,12 4,12 6,10';
const O = '2,0 5,0 7,2 7,10 5,12 2,12 0,10 0,2 2,0';
const C = '7,2 5,0 2,0 0,2 0,10 2,12 5,12 7,10';
const E = '7,0 0,0 0,12 7,12; 0,6 5,6';
const e = '0,8 6,8 6,6 4,4 2,4 0,6 0,10 2,12 5,12 6,11';
const I_ = '0,0 0,12 7,0 7,12'; // И
const i_ = '0,4 0,12 6,4 6,12'; // и
const SH = '0,0 0,12 10,12 10,0; 5,0 5,12'; // Ш
const sh = '0,4 0,12 8,12 8,4; 4,4 4,12'; // ш

const STROKES = {
  ' ': '',

  // Latin capitals and their Cyrillic twins.
  'A|А': '0,12 0,4 3,0 4,0 7,4 7,12; 0,8 7,8',
  'B|В': '0,0 0,12; 0,0 5,0 7,2 7,4 5,6 0,6; 5,6 7,8 7,10 5,12 0,12',
  'C|С': C,
  'D': '0,0 0,12; 0,0 5,0 7,2 7,10 5,12 0,12',
  'E|Е': E,
  'F': '7,0 0,0 0,12; 0,6 5,6',
  'G': `${C} 7,6 4,6`,
  'H|Н': '0,0 0,12; 7,0 7,12; 0,6 7,6',
  'I': '0,0 0,12',
  'J': '5,0 5,10 3,12 2,12 0,10',
  'K|К': '0,0 0,12; 7,0 1,6 7,12',
  'L': '0,0 0,12 6,12',
  'M|М': '0,12 0,0 4,6 8,0 8,12',
  'N': '0,12 0,0 7,12 7,0',
  'O|О': O,
  'P|Р': '0,12 0,0 5,0 7,2 7,5 5,7 0,7',
  'Q': `${O}; 4,9 8,13`,
  'R': '0,12 0,0 5,0 7,2 7,5 5,7 0,7; 3,7 7,12',
  'S': '7,2 5,0 2,0 0,2 0,4 2,6 5,6 7,8 7,10 5,12 2,12 0,10',
  'T|Т': '0,0 8,0; 4,0 4,12',
  'U': '0,0 0,10 2,12 5,12 7,10 7,0',
  'V': '0,0 4,12 8,0',
  'W': '0,0 2,12 5,4 8,12 10,0',
  'X|Х': '0,0 7,12; 7,0 0,12',
  'Y': '0,0 4,6 8,0; 4,6 4,12',
  'Z': '0,0 7,0 0,12 7,12',

  // Cyrillic capitals.
  'Б': '7,0 0,0 0,12 5,12 7,10 7,8 5,6 0,6',
  'Г': '6,0 0,0 0,12',
  'Д': '1,12 1,4 3,0 7,0 7,12; 0,15 0,12 8,12 8,15',
  'Ё': `${E}; 2,-3 2,-3; 5,-3 5,-3`,
  'Ж': '5,0 5,12; 0,0 5,6 0,12; 10,0 5,6 10,12',
  'З': '0,2 2,0 5,0 7,2 7,4 5,6 3,6; 5,6 7,8 7,10 5,12 2,12 0,10',
  'И': I_,
  'Й': `${I_}; 2,-4 3,-3 4,-3 5,-4`,
  'Л': '0,12 2,10 2,0 7,0 7,12',
  'П': '0,12 0,0 7,0 7,12',
  'У': '0,0 4,7; 8,0 2,12 0,12',
  'Ф': '4,0 4,12; 2,2 6,2 8,4 8,7 6,9 2,9 0,7 0,4 2,2',
  'Ц': '0,0 0,12 7,12 7,0; 7,12 9,12 9,15',
  'Ч': '0,0 0,5 2,7 7,7; 7,0 7,12',
  'Ш': SH,
  'Щ': `${SH}; 10,12 12,12 12,15`,
  'Ъ': '0,0 2,0 2,12 6,12 8,10 8,8 6,6 2,6',
  'Ы': '0,0 0,12 4,12 6,10 6,8 4,6 0,6; 10,0 10,12',
  'Ь': '0,0 0,12 5,12 7,10 7,8 5,6 0,6',
  'Э': '0,2 2,0 5,0 7,2 7,10 5,12 2,12 0,10; 3,6 7,6',
  'Ю': '0,0 0,12; 0,6 4,6; 6,0 8,0 10,2 10,10 8,12 6,12 4,10 4,2 6,0',
  'Я': '7,12 7,0 2,0 0,2 0,5 2,7 7,7; 4,7 0,12',

  // Latin lowercase and Cyrillic twins.
  'a|а': '0,5 1,4 4,4 6,6 6,12; 6,8 2,8 0,10 2,12 4,12 6,10',
  'b': `0,0 0,12; ${o}`,
  'c|с': c,
  'd': `6,0 6,12; ${o}`,
  'e|е': e,
  'f': '5,0 3,0 2,1 2,12; 0,4 5,4',
  'g': `${o}; 6,4 6,14 4,16 1,16 0,15`,
  'h': '0,0 0,12; 0,6 2,4 4,4 6,6 6,12',
  'i': '0,4 0,12; 0,0 0,1',
  'j': '2,4 2,14 0,16; 2,0 2,1',
  'k': '0,0 0,12; 5,4 1,8 5,12',
  'l': '0,0 0,12',
  'm': '0,4 0,12; 0,6 2,4 3,4 5,6 5,12; 5,6 7,4 8,4 10,6 10,12',
  'n': '0,4 0,12; 0,6 2,4 4,4 6,6 6,12',
  'o|о': o,
  'p|р': `0,4 0,16; ${o}`,
  'q': `6,4 6,16; ${o}`,
  'r': '0,4 0,12; 0,6 2,4 4,4 5,5',
  's': '6,5 5,4 2,4 0,6 0,7 1,8 5,8 6,9 6,10 4,12 1,12 0,11',
  't': '2,1 2,10 4,12 5,12; 0,4 5,4',
  'u': '0,4 0,10 2,12 4,12 6,10; 6,4 6,12',
  'v': '0,4 3,12 6,4',
  'w': '0,4 2,12 5,5 8,12 10,4',
  'x|х': '0,4 6,12; 6,4 0,12',
  'y|у': '0,4 3,11; 6,4 1,16 0,16',
  'z': '0,4 6,4 0,12 6,12',

  // Cyrillic lowercase.
  'б': '6,0 2,0 0,2 0,10 2,12 4,12 6,10 6,7 4,5 2,5 0,7',
  'в': '0,4 0,12; 0,4 5,4 6,5 6,7 5,8 0,8; 5,8 6,9 6,11 5,12 0,12',
  'г': '5,4 0,4 0,12',
  'д': '1,12 1,7 3,4 6,4 6,12; 0,14 0,12 7,12 7,14',
  'ё': `${e}; 1,0 1,1; 5,0 5,1`,
  'ж': '4,4 4,12; 0,4 4,8 0,12; 8,4 4,8 8,12',
  'з': '0,5 1,4 5,4 6,5 6,7 5,8 2,8; 5,8 6,9 6,11 5,12 1,12 0,11',
  'и': i_,
  'й': `${i_}; 1,0 2,1 4,1 5,0`,
  'к': '0,4 0,12; 6,4 1,8 6,12',
  'л': '0,12 2,10 2,4 6,4 6,12',
  'м': '0,12 0,4 3,7 4,7 7,4 7,12',
  'н': '0,4 0,12; 6,4 6,12; 0,8 6,8',
  'п': '0,12 0,4 6,4 6,12',
  'т': '0,4 6,4; 3,4 3,12',
  'ф': '4,0 4,16; 2,4 6,4 8,6 8,10 6,12 2,12 0,10 0,6 2,4',
  'ц': '0,4 0,12 6,12 6,4; 6,12 8,12 8,15',
  'ч': '0,4 0,7 1,8 6,8; 6,4 6,12',
  'ш': sh,
  'щ': `${sh}; 8,12 10,12 10,15`,
  'ъ': '0,4 2,4 2,12 5,12 7,11 7,9 5,8 2,8',
  'ы': '0,4 0,12 3,12 4,11 4,9 3,8 0,8; 8,4 8,12',
  'ь': '0,4 0,12 5,12 6,11 6,9 5,8 0,8',
  'э': '0,5 1,4 4,4 6,6 6,10 4,12 1,12 0,11; 3,8 6,8',
  'ю': '0,4 0,12; 0,8 3,8; 5,4 7,4 9,6 9,10 7,12 5,12 3,10 3,6 5,4',
  'я': '6,12 6,4 2,4 0,6 0,7 1,8 6,8; 3,8 0,12',

  // Digits and punctuation.
  '0': O,
  '1': '1,3 4,0 4,12',
  '2': '0,2 2,0 5,0 7,2 7,4 0,12 7,12',
  '3': '0,2 2,0 5,0 7,2 7,4 5,6 3,6; 5,6 7,8 7,10 5,12 2,12 0,10',
  '4': '5,12 5,0 0,8 7,8',
  '5': '7,0 0,0 0,5 5,5 7,7 7,10 5,12 2,12 0,10',
  '6': '6,0 3,0 0,3 0,10 2,12 5,12 7,10 7,7 5,5 0,5',
  '7': '0,0 7,0 3,12',
  '8': '2,0 5,0 7,2 7,4 5,6 2,6 0,4 0,2 2,0; 2,6 0,8 0,10 2,12 5,12 7,10 7,8 5,6',
  '9': '7,7 2,7 0,5 0,2 2,0 5,0 7,2 7,9 4,12 1,12',
  '.': '0,12 0,12',
  ',': '1,12 1,13 0,14',
  '-|–': '0,7 4,7',
  '’|\'': '0,0 0,2',
  '«': '3,5 0,8 3,11; 7,5 4,8 7,11',
  '»': '0,5 3,8 0,11; 4,5 7,8 4,11',
  '(': '2,0 0,2 0,10 2,12',
  ')': '0,0 2,2 2,10 0,12',
  '?': '0,2 2,0 5,0 7,2 7,4 4,7 4,8; 4,12 4,12',
};

const SPACE_WIDTH = 4;

/** scale > 1 draws the same strokes on a proportionally finer grid with a proportionally bigger pen. */
function rasterise(strokes, top = -ASCENT, bottom = CAP + DESCENT, scale = 1) {
  const lit = new Set();
  const nib = 2 * scale;
  let maxX = -1;
  const pen = (x, y) => {
    for (let dy = 0; dy < nib; dy++) for (let dx = 0; dx < nib; dx++) lit.add(`${x + dx},${y + dy}`);
    maxX = Math.max(maxX, x + nib - 1);
  };
  for (const stroke of strokes.split(';')) {
    const pts = stroke.trim().split(/\s+/).filter(Boolean).map((p) => p.split(',').map((v) => Number(v) * scale));
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[Math.min(i + 1, pts.length - 1)];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 0 : s / steps;
        pen(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t));
      }
    }
  }
  const width = maxX < 0 ? SPACE_WIDTH * scale : maxX + 1;
  const rows = [];
  for (let y = top * scale; y < bottom * scale; y++) {
    let row = '';
    for (let x = 0; x < width; x++) row += lit.has(`${x},${y}`) ? '#' : '.';
    rows.push(row);
  }
  return { width, rows };
}

function build(scale) {
  const glyphs = new Map();
  for (const [chars, strokes] of Object.entries(STROKES)) {
    const g = rasterise(strokes, -ASCENT, CAP + DESCENT, scale);
    for (const ch of chars.split('|')) glyphs.set(ch, g);
  }
  return new Font({
    capHeight: CAP * scale,
    ascent: ASCENT * scale,
    descent: DESCENT * scale,
    spacing: scale,
    glyphs,
  });
}

export const name = build(1);

/** The same face at twice the size (28-LED capitals, 4-LED strokes), for the arrival message. */
export const nameLarge = build(2);

// Numerals for the line badge: the same pen on a smaller grid, 6 × 10 LEDs, the "1" with a foot.
const BADGE_CAP = 10;
const BADGE_STROKES = {
  '0': '1,0 3,0 4,1 4,7 3,8 1,8 0,7 0,1 1,0',
  '1': '0,2 2,0 2,8; 0,8 4,8',
  '2': '0,1 1,0 3,0 4,1 4,3 0,8 4,8',
  '3': '0,1 1,0 3,0 4,1 4,3 3,4 2,4; 3,4 4,5 4,7 3,8 1,8 0,7',
  '4': '3,8 3,0 0,5 0,6 4,6',
  '5': '4,0 0,0 0,3 3,3 4,4 4,7 3,8 1,8 0,7',
  '6': '4,1 3,0 1,0 0,1 0,7 1,8 3,8 4,7 4,5 3,4 0,4',
  '7': '0,0 4,0 4,1 1,8',
  '8': '1,0 3,0 4,1 4,3 3,4 1,4 0,3 0,1 1,0; 1,4 0,5 0,7 1,8 3,8 4,7 4,5 3,4',
  '9': '0,7 1,8 3,8 4,7 4,1 3,0 1,0 0,1 0,3 1,4 4,4',
  'A|А': '0,8 0,2 2,0 4,2 4,8; 0,5 4,5',
  'D': '0,0 0,8 3,8 4,7 4,1 3,0 0,0',
};

const badgeGlyphs = new Map();
for (const [chars, strokes] of Object.entries(BADGE_STROKES)) {
  const g = rasterise(strokes, 0, BADGE_CAP);
  for (const ch of chars.split('|')) badgeGlyphs.set(ch, g);
}

export const badge = new Font({ capHeight: BADGE_CAP, spacing: 1, glyphs: badgeGlyphs });
