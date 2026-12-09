// Draws the home-screen icons: a miniature of the sign, LED by LED, with the project's own fonts.
//
//   node tools/make-icons.mjs        → icons/icon-512.png, icon-192.png, apple-touch-icon.png, favicon.png
//   node tools/make-icons.mjs --mac-icon OUT.png   → the same miniature as a 1024 × 1024 macOS icon:
//                                    a rounded square with clear margins (saver/build.sh uses it)
//
// favicon.png is the line 11 badge, the icon the page shows before its script replaces it with
// the chosen line's.
//
// No packages: the PNGs are encoded here with node:zlib.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Framebuffer } from '../src/core/framebuffer.js';
import { name, badge } from '../src/signs/moscow-bkl/fonts/name.js';
import { digits } from '../src/signs/moscow-bkl/fonts/digits.js';
import { BADGE_SIZE } from '../src/signs/moscow-bkl/screens.js';
import { BADGE_DARK } from '../src/favicon.js';
import { badgeCells } from '../src/signs/moscow-bkl/badge.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const GRID = 80; // LEDs per side; the content stays inside the middle 80% so round masks do not clip it
const BACKGROUND = [8, 9, 10];
const UNLIT = [17, 18, 21];
const PALETTE = { 1: [242, 246, 255], 2: [47, 181, 210] };

/** top: the row the badge starts on; the digits end 65 rows below it. */
function drawSign(top = 11) {
  const fb = new Framebuffer(GRID, GRID);
  const left = Math.floor((GRID - digits.measure('09')) / 2);
  fb.fillDisc(left, top, 19, 2);
  fb.drawText(badge, '11', left + Math.round((19 - badge.measure('11')) / 2), top + 5, 0);
  fb.drawText(name, 'ЦСКА', left + 23, top + 2, 1);
  fb.drawText(digits, '09', left, top + 23, 1);
  return fb;
}

/** Renders the framebuffer as round-cornered dots on a size × size RGB image. */
function render(fb, size) {
  const pixels = Buffer.alloc(size * size * 3);
  const cell = size / GRID;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x / cell);
      const gy = Math.floor(y / cell);
      // Distance from the LED's centre, in cells: the dot fills the middle 80% of its cell.
      const dx = Math.abs((x + 0.5) / cell - gx - 0.5);
      const dy = Math.abs((y + 0.5) / cell - gy - 0.5);
      const inDot = dx < 0.4 && dy < 0.4 && dx + dy < 0.68;
      const lit = PALETTE[fb.get(gx, gy)];
      const colour = !inDot ? BACKGROUND : (lit ?? UNLIT);
      pixels.set(colour, (y * size + x) * 3);
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** Averages each factor × factor block: small icons come out smooth instead of jagged. */
function downsample(rgb, size, factor) {
  const out = Buffer.alloc(size * size * 3);
  const big = size * factor;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) sum += rgb[((y * factor + j) * big + x * factor + i) * 3 + c];
        out[(y * size + x) * 3 + c] = Math.round(sum / (factor * factor));
      }
    }
  }
  return out;
}

/** pixels: size × size, `channels` bytes each (3 = RGB, 4 = RGBA). */
function png(pixels, size, channels = 3) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8); // 8 bits per channel, colour type, no interlace
  const stride = size * channels;
  const rows = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * The miniature as a macOS icon: 1024 × 1024 RGBA, the picture on a rounded square of 824
 * pixels in the middle, as Apple's icon grid has it, and clear around it.
 */
function macIcon(fb) {
  const size = 1024;
  const tile = 824;
  const margin = (size - tile) / 2;
  const radius = 186;
  const factor = 2; // drawn at twice the size and averaged, for smooth dots and corners
  const big = render(fb, tile * factor);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = [0, 0, 0];
      let inside = 0;
      for (let j = 0; j < factor; j++) {
        for (let i = 0; i < factor; i++) {
          const px = x - margin + (i + 0.5) / factor;
          const py = y - margin + (j + 0.5) / factor;
          if (px < 0 || py < 0 || px >= tile || py >= tile) continue;
          // Inside the rounded square: within `radius` of the nearest corner's centre, near a corner.
          const cx = Math.min(Math.max(px, radius), tile - radius);
          const cy = Math.min(Math.max(py, radius), tile - radius);
          if ((px - cx) ** 2 + (py - cy) ** 2 > radius ** 2) continue;
          const at = (Math.floor(py * factor) * tile * factor + Math.floor(px * factor)) * 3;
          sum = [sum[0] + big[at], sum[1] + big[at + 1], sum[2] + big[at + 2]];
          inside++;
        }
      }
      if (inside) pixels.set([...sum.map((v) => Math.round(v / inside)), Math.round((255 * inside) / (factor * factor))], (y * size + x) * 4);
    }
  }
  return png(pixels, size, 4);
}

const macIconAt = process.argv.indexOf('--mac-icon');
if (macIconAt >= 0) {
  writeFileSync(process.argv[macIconAt + 1], macIcon(drawSign(8))); // centred top to bottom on the square
  process.exit(0);
}
const fb = drawSign();

mkdirSync(OUT, { recursive: true });
for (const [file, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  writeFileSync(join(OUT, file), png(downsample(render(fb, size * 4), size, 4), size));
  console.log(`icons/${file}  ${size} × ${size}`);
}

// The favicon: the badge at 3 pixels per LED, transparent outside the disc.
{
  const scale = 3;
  const size = BADGE_SIZE * scale;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const colours = { 1: [...hex('#2FB5D2'), 255], 2: [...hex(BADGE_DARK), 255] };
  const pixels = Buffer.alloc(size * size * 4);
  badgeCells('11').forEach((row, y) =>
    row.forEach((cell, x) => {
      if (!cell) return;
      for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) pixels.set(colours[cell], ((y * scale + j) * size + x * scale + i) * 4);
    }),
  );
  writeFileSync(join(OUT, 'favicon.png'), png(pixels, size, 4));
  console.log(`icons/favicon.png  ${size} × ${size}`);
}
