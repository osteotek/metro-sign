// The sign's LED matrix as an array of palette indices. 0 = LED off.

export class Framebuffer {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height);
  }

  clear() {
    this.data.fill(0);
  }

  set(x, y, color) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.data[y * this.width + x] = color;
  }

  get(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? this.data[y * this.width + x] : 0;
  }

  fillRect(x, y, w, h, color) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, color);
  }

  /** Filled disc whose bounding box is `diameter` LEDs square with its top-left at (x, y). */
  fillDisc(x, y, diameter, color) {
    const r = diameter / 2;
    for (let j = 0; j < diameter; j++) {
      for (let i = 0; i < diameter; i++) {
        const dx = i + 0.5 - r;
        const dy = j + 0.5 - r;
        if (dx * dx + dy * dy <= r * r) this.set(x + i, y + j, color);
      }
    }
  }

  /** Draws a glyph bitmap ({ width, rows: string[] }, '#' = lit) with its top-left at (x, y). */
  blit(glyph, x, y, color) {
    for (let j = 0; j < glyph.rows.length; j++) {
      const row = glyph.rows[j];
      for (let i = 0; i < row.length; i++) if (row[i] === '#') this.set(x + i, y + j, color);
    }
  }

  /**
   * Draws text with its cap line at y. `align` is 'left' (x = left edge) or 'right' (x = one past the right edge).
   * Returns the x just past the last lit column.
   */
  drawText(font, text, x, y, color, align = 'left') {
    let cx = align === 'right' ? x - font.measure(text) : x;
    for (const ch of text) {
      const g = font.glyph(ch);
      this.blit(g, cx, y - font.ascent, color);
      cx += g.width + font.spacing;
    }
    return cx - font.spacing;
  }

  /** Text art: '#' for any lit LED, '.' for dark. Used by tests and the reference comparison. */
  toText() {
    const lines = [];
    for (let y = 0; y < this.height; y++) {
      let s = '';
      for (let x = 0; x < this.width; x++) s += this.data[y * this.width + x] ? '#' : '.';
      lines.push(s);
    }
    return lines.join('\n');
  }
}
