// Bitmap font container shared by all the sign's fonts.
//
// A glyph is { width, rows }, rows being strings of '#' (lit) and '.' with `ascent` rows above
// the cap line, then the cap-height rows, then `descent` rows below the baseline.

export class Font {
  constructor({ capHeight, ascent = 0, descent = 0, spacing = 1, glyphs, fallback = null }) {
    this.capHeight = capHeight;
    this.ascent = ascent;
    this.descent = descent;
    this.spacing = spacing;
    this.glyphs = glyphs;
    this.fallback = fallback;
  }

  has(ch) {
    return this.glyphs.has(ch);
  }

  glyph(ch) {
    return this.glyphs.get(ch) ?? this.fallback?.(ch) ?? this.glyphs.get('?') ?? this.glyphs.get(' ');
  }

  measure(text) {
    let w = 0;
    let n = 0;
    for (const ch of text) {
      w += this.glyph(ch).width;
      n++;
    }
    return w + Math.max(0, n - 1) * this.spacing;
  }
}

/**
 * Parses compact text art. Rows are separated by '/', top to bottom and ending on the baseline;
 * rows after a ';' hang below the baseline. A glyph with fewer rows than the cap height is
 * padded at the top, so lowercase letters only list their x-height rows.
 */
export function parseGlyph(art, capHeight, descent) {
  const [above, below = ''] = art.split(';');
  const up = above.split('/');
  const down = below ? below.split('/') : [];
  const width = Math.max(...up.map((r) => r.length), ...down.map((r) => r.length));
  const pad = (r) => r.padEnd(width, '.');
  const blank = '.'.repeat(width);
  const rows = [];
  for (let i = up.length; i < capHeight; i++) rows.push(blank);
  rows.push(...up.map(pad), ...down.map(pad));
  while (rows.length < capHeight + descent) rows.push(blank);
  return { width, rows };
}

export function parseGlyphs(table, capHeight, descent) {
  const glyphs = new Map();
  for (const [chars, art] of Object.entries(table)) {
    const g = parseGlyph(art, capHeight, descent);
    for (const ch of chars.split('|')) glyphs.set(ch, g);
  }
  return glyphs;
}

/** Emboldens a glyph by smearing every lit LED one column to the right. */
export function smear(glyph) {
  const rows = glyph.rows.map((row) => {
    let out = '';
    for (let i = 0; i <= row.length; i++) out += row[i] === '#' || row[i - 1] === '#' ? '#' : '.';
    return out;
  });
  return { width: glyph.width + 1, rows };
}
