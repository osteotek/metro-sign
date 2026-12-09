// Bold 7-row label font: "Поезд прибывает через" / "Train arrives in".
// Two-LED stems around a one-LED counter. Only the letters of those two labels were visible
// in the reference photos; any other character falls back to the 5×7 font smeared one column.

import { Font, parseGlyphs, smear } from '../../../core/font.js';
import { small } from './small.js';

const CAP = 7;
const DESCENT = 2;

const GLYPHS = {
  ' ': '.../.../.../.../.../.../...',

  'П': '######/##..##/##..##/##..##/##..##/##..##/##..##',
  'T|Т': '######/..##../..##../..##../..##../..##../..##..',

  'а|a': '.###./...##/.####/##.##/.####',
  'б': '.####/##.../####./##.##/##.##/##.##/.###.',
  'в': '####./##.##/####./##.##/####.',
  'д': '.####/.#.##/.#.##/.#.##/######;#....#',
  'е|e': '.###./##.##/#####/##.../.###.',
  'з': '.###./#..##/..##./#..##/.###.',
  'и': '##.##/##.##/#####/##.##/##.##',
  'о|o': '.###./##.##/##.##/##.##/.###.',
  'п': '#####/##.##/##.##/##.##/##.##',
  'р|p': '####./##.##/##.##/##.##/####.;##.../##...',
  'т': '####/.##./.##./.##./.##.',
  'ч': '##.##/##.##/.####/...##/...##',
  'ы': '##...##/##...##/####.##/##.#.##/####.##',

  'i': '##/../##/##/##/##/##',
  'n': '####./##.##/##.##/##.##/##.##',
  'r': '##.##/###../##.../##.../##...',
  's': '.####/##.../.###./...##/####.',
  'v': '##.##/##.##/##.##/.###./..#..',
};

const smeared = new Map();

export const bold = new Font({
  capHeight: CAP,
  descent: DESCENT,
  spacing: 1,
  glyphs: parseGlyphs(GLYPHS, CAP, DESCENT),
  fallback(ch) {
    if (!small.has(ch)) return null;
    if (!smeared.has(ch)) smeared.set(ch, smear(small.glyph(ch)));
    return smeared.get(ch);
  },
});
