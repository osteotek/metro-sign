// Draws a Framebuffer as a matrix of LED dots on a canvas, with a soft bloom layer on top.

export class LedRenderer {
  /**
   * canvas: main canvas; bloom: a second canvas stacked on it (CSS blurs and screen-blends it);
   * palette: CSS colours by palette index (index 0 is ignored: off).
   */
  /** led: the dots' look, from the sign's housing: { gap, corner, unlit, unlitAlpha, back, module }. */
  constructor(canvas, bloom, { cols, rows, palette, led, seams = false }) {
    this.canvas = canvas;
    this.bloom = bloom;
    this.cols = cols;
    this.rows = rows;
    this.palette = palette;
    this.seams = seams;
    this.led = led;
    this.pitch = 0;
    this.last = null;
  }

  setPalette(palette) {
    this.palette = palette;
    this.buildSprites();
    this.last = null;
  }

  /** pitch: device pixels per LED (integer). */
  resize(pitch) {
    if (pitch === this.pitch) return;
    this.pitch = pitch;
    this.canvas.width = this.cols * pitch;
    this.canvas.height = this.rows * pitch;
    // The bloom layer only needs to be coarse: CSS stretches and blurs it.
    this.bloom.width = this.cols;
    this.bloom.height = this.rows;
    this.buildSprites();
    this.buildBackground();
    this.last = null;
  }

  dot(color, alpha = 1) {
    const p = this.pitch;
    const c = document.createElement('canvas');
    c.width = c.height = p;
    const g = c.getContext('2d');
    g.globalAlpha = alpha;
    g.fillStyle = color;
    if (p < 3) {
      g.fillRect(0, 0, p, p);
      return c;
    }
    const gap = Math.max(1, Math.round(p * this.led.gap));
    const size = p - gap;
    const off = Math.floor(gap / 2);
    g.beginPath();
    g.roundRect(off, off, size, size, size * this.led.corner);
    g.fill();
    if (p >= 6 && alpha === 1) {
      // A brighter core, as a lit LED die looks through its lens.
      const core = g.createRadialGradient(p / 2, p / 2, 0, p / 2, p / 2, size * 0.6);
      core.addColorStop(0, 'rgba(255,255,255,0.55)');
      core.addColorStop(1, 'rgba(255,255,255,0)');
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = core;
      g.fillRect(0, 0, p, p);
    }
    return c;
  }

  buildSprites() {
    if (!this.pitch) return;
    this.sprites = this.palette.map((color, i) => (i === 0 ? null : this.dot(color)));
  }

  buildBackground() {
    const { cols, rows, pitch: p } = this;
    const bg = document.createElement('canvas');
    bg.width = cols * p;
    bg.height = rows * p;
    const g = bg.getContext('2d');
    g.fillStyle = this.led.back;
    g.fillRect(0, 0, bg.width, bg.height);
    if (p >= 3) {
      const unlit = this.dot(this.led.unlit, this.led.unlitAlpha);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) g.drawImage(unlit, x * p, y * p);
    }
    if (this.seams && p >= 3) {
      // The joints between LED modules show as faint lines on the real sign.
      const [mw, mh] = this.led.module;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      for (let x = mw; x < cols; x += mw) g.fillRect(x * p - 1, 0, 1, bg.height);
      for (let y = mh; y < rows; y += mh) g.fillRect(0, y * p - 1, bg.width, 1);
    }
    this.background = bg;
  }

  draw(fb) {
    if (!this.pitch) return;
    if (this.last && this.last.length === fb.data.length && this.last.every((v, i) => v === fb.data[i])) return;
    this.last = fb.data.slice();

    const { cols, rows, pitch: p } = this;
    const g = this.canvas.getContext('2d');
    g.drawImage(this.background, 0, 0);
    const b = this.bloom.getContext('2d');
    b.clearRect(0, 0, cols, rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const c = fb.data[y * cols + x];
        if (!c) continue;
        g.drawImage(this.sprites[c], x * p, y * p);
        b.fillStyle = this.palette[c];
        b.fillRect(x, y, 1, 1);
      }
    }
    if (this.seams && p >= 3) {
      const [mw, mh] = this.led.module;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (let x = mw; x < cols; x += mw) g.fillRect(x * p - 1, 0, 1, rows * p);
      for (let y = mh; y < rows; y += mh) g.fillRect(0, y * p - 1, cols * p, 1);
    }
  }
}
