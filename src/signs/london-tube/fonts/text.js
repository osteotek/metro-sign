// The London indicator's letters, read LED by LED off a frontal photo of the one at Mile End
// (reference/london: 10.75 photo pixels per LED).
//
// Capitals and figures are 6 LEDs wide and 9 tall (T is 7 wide). Small letters are drawn on a
// line one row higher than the capitals stand on: x-height 6, ascenders 8, descenders 2 below.
// Seen in the photo and copied: C F H K O T, 1 2 3 4, a c e f g h i k m n o r s t v and the
// apostrophe. The rest are drawn to match.

import { Font } from '../../../core/font.js';

const ROWS = 10; // 9 for a capital, and one more for the foot of a descender

/** A glyph from text art whose first row is the cell's top row. */
function top(art) {
  const rows = art.split('/');
  const width = Math.max(...rows.map((row) => row.length));
  const all = rows.map((row) => row.padEnd(width, '.'));
  while (all.length < ROWS) all.push('.'.repeat(width));
  return { width, rows: all };
}

/** A small letter: its rows end on the small letters' line (row 7); rows after ';' hang below it. */
function low(art) {
  const [above, below = ''] = art.split(';');
  const up = above.split('/');
  const blank = Array.from({ length: 8 - up.length }, () => '');
  return top([...blank, ...up, ...(below ? below.split('/') : [])].join('/'));
}

const repeat = (row, times) => Array.from({ length: times }, () => row).join('/');

const CAPITALS = {
  A: '..##../.#..#./#....#/#....#/######/#....#/#....#/#....#/#....#',
  B: '#####./#....#/#....#/#....#/#####./#....#/#....#/#....#/#####.',
  C: `.####./#....#/${repeat('#.....', 5)}/#....#/.####.`,
  D: `#####./${repeat('#....#', 7)}/#####.`,
  E: '######/#...../#...../#...../#####./#...../#...../#...../######',
  F: '######/#...../#...../#...../#####./#...../#...../#...../#.....',
  G: '.####./#....#/#...../#...../#..###/#....#/#....#/#....#/.####.',
  H: `${repeat('#....#', 4)}/######/${repeat('#....#', 4)}`,
  I: `###/${repeat('.#.', 7)}/###`,
  J: `${repeat('.....#', 6)}/#....#/#....#/.####.`,
  K: '#....#/#...#./#..#../#.#.../##..../#.#.../#..#../#...#./#....#',
  L: `${repeat('#.....', 8)}/######`,
  M: `#.....#/##...##/#.#.#.#/#..#..#/#..#..#/${repeat('#.....#', 4)}`,
  N: '#....#/##...#/#.#..#/#.#..#/#..#.#/#..#.#/#...##/#....#/#....#',
  O: `.####./${repeat('#....#', 7)}/.####.`,
  P: `#####./#....#/#....#/#....#/#####./${repeat('#.....', 4)}`,
  Q: `.####./${repeat('#....#', 5)}/#..#.#/#...#./.###.#`,
  R: '#####./#....#/#....#/#....#/#####./#.#.../#..#../#...#./#....#',
  S: '.####./#....#/#...../#...../.####./.....#/.....#/#....#/.####.',
  T: `#######/${repeat('...#...', 8)}`,
  U: `${repeat('#....#', 8)}/.####.`,
  V: '#.....#/#.....#/#.....#/.#...#./.#...#./.#...#./..#.#../..#.#../...#...',
  W: `${repeat('#.....#', 4)}/#..#..#/#..#..#/#..#..#/#.#.#.#/.#...#.`,
  X: '#....#/#....#/.#..#./.#..#./..##../.#..#./.#..#./#....#/#....#',
  Y: `#.....#/#.....#/.#...#./..#.#../${repeat('...#...', 5)}`,
  Z: '######/.....#/....#./...#../...#../..#.../.#..../#...../######',
  0: `.####./${repeat('#....#', 7)}/.####.`,
  1: `...#../..##../${repeat('...#..', 7)}`,
  2: '.####./#....#/.....#/.....#/....#./...#../..#.../.#..../######',
  3: '.####./#....#/.....#/.....#/..###./.....#/.....#/#....#/.####.',
  4: '....#./...##./..#.#./.#..#./#...#./######/....#./....#./....#.',
  5: '######/#...../#...../#####./.....#/.....#/.....#/#....#/.####.',
  6: '..###./.#..../#...../#...../#####./#....#/#....#/#....#/.####.',
  7: '######/.....#/....#./....#./...#../...#../..#.../..#.../..#...',
  8: '.####./#....#/#....#/#....#/.####./#....#/#....#/#....#/.####.',
  9: '.####./#....#/#....#/#....#/.#####/.....#/.....#/....#./.###..',
  ' ': '....',
  "'": '##/##/.#/#.',
  '’': '##/##/.#/#.',
  '-': '..../..../..../..../####',
  '(': `..#/.#./${repeat('#..', 5)}/.#./..#`,
  ')': `#../.#./${repeat('..#', 5)}/.#./#..`,
  '&': '.##.../#..#../#..#../.##.../.##..#/#..#.#/#...#./#...#./.###.#',
  '/': '....#/....#/...#./...#./..#../.#.../.#.../#..../#....',
  '*': '...../..#../#.#.#/.###./#.#.#/..#..',
  '+': '...../...../..#../..#../#####/..#../..#..',
  '!': `${repeat('#', 7)}/./#`,
  '?': '.####./#....#/.....#/....#./...#../..#.../..#.../....../..#...',
};

const SMALL = {
  a: '.###./....#/.####/#...#/#...#/.####',
  b: `#..../#..../####./${repeat('#...#', 4)}/####.`,
  c: '.###./#...#/#..../#..../#...#/.###.',
  d: `....#/....#/.####/${repeat('#...#', 4)}/.####`,
  e: '.###./#...#/#####/#..../#...#/.###.',
  f: `..##/.#../###./${repeat('.#..', 5)}`,
  g: `.###./${repeat('#...#', 4)}/.####;....#/.###.`,
  h: `#..../#..../####./${repeat('#...#', 5)}`,
  i: `#/./${repeat('#', 6)}`,
  j: `..#/.../${repeat('..#', 6)};..#/##.`,
  k: '#..../#..../#..#./#.#../##.../#.#../#..#./#...#',
  l: repeat('#', 8),
  m: `###.##./${repeat('#..#..#', 5)}`,
  n: `####./${repeat('#...#', 5)}`,
  o: `.###./${repeat('#...#', 4)}/.###.`,
  p: `####./${repeat('#...#', 4)}/####.;#..../#....`,
  q: `.####/${repeat('#...#', 4)}/.####;....#/....#`,
  r: `#.##/##../${repeat('#...', 4)}`,
  s: '.###./#..../.###./....#/#...#/.###.',
  t: `.#../.#../####/${repeat('.#..', 4)}/..##`,
  u: `${repeat('#...#', 5)}/.####`,
  v: `${repeat('#...#', 4)}/.#.#./..#..`,
  w: '#.....#/#.....#/#..#..#/#..#..#/#..#..#/.##.##.',
  x: '#...#/.#.#./..#../..#../.#.#./#...#',
  y: `${repeat('#...#', 5)}/.####;....#/.###.`,
  z: '#####/....#/...#./..#../.#.../#####',
  '.': '##/##',
  ',': '##/##;.#/#.',
  ':': '##/##/../../##/##',
};

const glyphs = new Map();
for (const [ch, art] of Object.entries(CAPITALS)) glyphs.set(ch, top(art));
for (const [ch, art] of Object.entries(SMALL)) glyphs.set(ch, low(art));

/** The Mile End indicator's letters. A row of text takes 11 LED rows: these 10 and a dark one. */
export const tall = new Font({ capHeight: 9, descent: 1, spacing: 1, glyphs });

// The clock's figures: 7 LEDs wide and 8 tall, the uprights two LEDs thick. 0, 1 and 3 are
// in the photo; the 1 stands a column left of the middle of its place, as it does there.
const CLOCK = {
  0: `.#####./${repeat('##...##', 6)}/.#####.`,
  1: `...##../..###../.####../${repeat('...##..', 5)}`,
  2: '.#####./##...##/.....##/....##./...##../..##.../.##..../#######',
  3: '.#####./##...##/.....##/..####./.....##/##...##/##...##/.#####.',
  4: '....##./...###./..####./.##.##./##..##./#######/....##./....##.',
  5: '#######/##...../##...../######./.....##/.....##/##...##/.#####.',
  6: '.#####./##...##/##...../######./##...##/##...##/##...##/.#####.',
  7: '#######/.....##/....##./....##./...##../...##../..##.../..##...',
  8: '.#####./##...##/##...##/.#####./##...##/##...##/##...##/.#####.',
  9: '.#####./##...##/##...##/##...##/.######/.....##/##...##/.#####.',
};

const clockGlyphs = new Map();
for (const [ch, art] of Object.entries(CLOCK)) clockGlyphs.set(ch, { width: 7, rows: art.split('/') });

export const clock = new Font({ capHeight: 8, spacing: 2, glyphs: clockGlyphs });

// The 5 × 7 letters of the indicator at Northwood (reference/london), read off a photo in which
// every LED shows: the common dot-matrix face, except that its small letters stand one row
// higher than its capitals (x-height 5 on rows 1 to 5, ascenders from row 0, tails on row 6).
// Seen and copied: A M, 1 2 3, a d e g i l m n o p r s t and the bracket; the rest drawn to match.
const SMALL_ROWS = 7;

/** A glyph whose rows end on row `last` of the 5 × 7 cell (6: a capital; 5: a small letter); rows after ';' go below. */
function five(art, last = 6) {
  const [above, below = ''] = art.split(';');
  const up = above.split('/');
  const rows = [...Array.from({ length: last + 1 - up.length }, () => ''), ...up, ...(below ? below.split('/') : [])];
  const width = Math.max(...rows.map((row) => row.length));
  const all = rows.map((row) => row.padEnd(width, '.'));
  while (all.length < SMALL_ROWS) all.push('.'.repeat(width));
  return { width, rows: all };
}

const FIVE_CAPITALS = {
  A: `.###./#...#/#...#/#####/${repeat('#...#', 3)}`,
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: `####./${repeat('#...#', 5)}/####.`,
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.',
  H: `${repeat('#...#', 3)}/#####/${repeat('#...#', 3)}`,
  I: `###/${repeat('.#.', 5)}/###`,
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: `${repeat('#....', 6)}/#####`,
  M: `#...#/##.##/#.#.#/${repeat('#...#', 4)}`,
  N: '#...#/#...#/##..#/#.#.#/#..##/#...#/#...#',
  O: `.###./${repeat('#...#', 5)}/.###.`,
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.###./#...#/#..../.###./....#/#...#/.###.',
  T: `#####/${repeat('..#..', 6)}`,
  U: `${repeat('#...#', 6)}/.###.`,
  V: `${repeat('#...#', 5)}/.#.#./..#..`,
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: `#...#/#...#/.#.#./${repeat('..#..', 4)}`,
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  0: '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  1: `..#../.##../${repeat('..#..', 4)}/.###.`,
  2: '.###./#...#/....#/..##./.#.../#..../#####',
  3: '.###./#...#/....#/.###./....#/#...#/.###.',
  4: '...#./..##./.#.#./#..#./#####/...#./...#.',
  5: '#####/#..../####./....#/....#/#...#/.###.',
  6: '..##./.#.../#..../####./#...#/#...#/.###.',
  7: '#####/....#/...#./..#../.#.../.#.../.#...',
  8: '.###./#...#/#...#/.###./#...#/#...#/.###.',
  9: '.###./#...#/#...#/.####/....#/...#./.##..',
  ' ': '...',
  '(': `.#/${repeat('#.', 5)}/.#`,
  ')': `#./${repeat('.#', 5)}/#.`,
  '&': '.##../#..#./#.#../.#.../#.#.#/#..#./.##.#',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  '!': '#/#/#/#/#/./#',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
};

// Rows ending on the small letters' line (row 5); what follows ';' is the tail on row 6.
const FIVE_SMALL = {
  a: '.###./....#/.####/#...#/.####',
  b: '#..../#..../####./#...#/#...#/####.',
  c: '.###./#..../#..../#...#/.###.',
  d: '....#/....#/.####/#...#/#...#/.####',
  e: '.###./#...#/####./#..../.####',
  f: '..##/.#../###./.#../.#../.#..',
  g: '.####/#...#/#...#/.####/....#;.###.',
  h: `#..../#..../####./${repeat('#...#', 3)}`,
  i: '#/./#/#/#/#',
  j: '..#/.../..#/..#/..#/..#;##.',
  k: '#.../#.../#..#/###./#.#./#..#',
  l: `${repeat('#..', 5)}/.##`,
  m: '##.#./#.#.#/#.#.#/#...#/#...#',
  n: `####./${repeat('#...#', 4)}`,
  o: `.###./${repeat('#...#', 3)}/.###.`,
  p: '####./#...#/#...#/####./#....;#....',
  q: '.####/#...#/#...#/.####/....#;....#',
  r: `#.##/##../${repeat('#...', 3)}`,
  s: '.###./#..../.###./....#/####.',
  t: '.#.../.#.../####./.#.../.#..#/..##.',
  u: `${repeat('#...#', 4)}/.####`,
  v: '#...#/#...#/#...#/.#.#./..#..',
  w: '#...#/#...#/#.#.#/#.#.#/.#.#.',
  x: '#...#/.#.#./..#../.#.#./#...#',
  y: '#...#/#...#/#...#/.####/....#;.###.',
  z: '#####/...#./..#../.#.../#####',
  '.': '#',
  ',': '.#;#.',
  ':': '#/./#',
  '-': '###/.../...',
  "'": '.#/.#/#./../../..',
  '’': '.#/.#/#./../../..',
  '*': '#.#.#/.###./#.#.#/...../.....',
  '+': '..#../..#../#####/..#../..#..',
};

const fiveGlyphs = new Map();
for (const [ch, art] of Object.entries(FIVE_CAPITALS)) fiveGlyphs.set(ch, five(art));
for (const [ch, art] of Object.entries(FIVE_SMALL)) fiveGlyphs.set(ch, five(art, 5));

/** The Northwood indicator's letters. A row of text takes 8 LED rows: these 7 and a dark one. */
export const small = new Font({ capHeight: 7, spacing: 1, glyphs: fiveGlyphs });

// The Central line's indicators (reference/london, Gants Hill) pair the tall capitals and
// figures with the common 5 × 7 small letters at their full height: x-height 5 on rows 2 to 6,
// ascenders from row 0, tails on rows 7 and 8 — two rows above the capitals' feet. The photos
// are too oblique to copy LED by LED; the letters are put together from the two faces above.
const centralGlyphs = new Map(glyphs);
for (const ch of Object.keys(FIVE_SMALL)) {
  if (!/[a-z]/.test(ch)) continue;
  const rows = fiveGlyphs.get(ch).rows.slice(); // rows 0–6 of the Northwood face: tall letters on 0–5, the rest on 1–5, tails on 6
  const tall5 = rows[0].includes('#');
  // A tall letter gains a row of stem so that it starts at the capitals' top: the i and j below their dot.
  const grown = tall5 ? [...rows.slice(0, 2), rows[ch === 'i' || ch === 'j' ? 2 : 1], ...rows.slice(2)] : ['', ...rows];
  const width = fiveGlyphs.get(ch).width;
  const all = grown.map((row) => row.padEnd(width, '.'));
  // Now rows 0–7 with the line on row 6; a tail gets its second row.
  if (all[7].includes('#') && 'gjy'.includes(ch)) all.splice(7, 0, all[6].replace(/#(?=.*#)/g, '.'));
  while (all.length < ROWS) all.push('.'.repeat(width));
  centralGlyphs.set(ch, { width, rows: all.slice(0, ROWS) });
}
centralGlyphs.set(' ', { width: 3, rows: Array.from({ length: ROWS }, () => '...') });

/** The Central line indicators' letters: capitals 9 tall, small letters from the 5 × 7 face. */
export const central = new Font({ capHeight: 9, descent: 1, spacing: 1, glyphs: centralGlyphs });
