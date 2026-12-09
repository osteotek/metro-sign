#!/usr/bin/env node
// Checks that the three renderers still draw the same signs: the page (in headless Chrome), the
// Mac saver and the Windows saver each draw them with their own code, so a change to one can
// leave the others behind. Renders the same frames of every sign from each and fails if they
// have drifted.
//
//   node tools/compare-renderers.mjs [--out DIR] [--require-all]
//
// Needs Chrome (set CHROME to its path if it is not found). The Mac saver takes part if it has
// been built (saver/build.sh, which also builds saver/build/render-test); the Windows renderer if its test
// tool has (windows/build.sh). --require-all makes a missing one an error, as CI wants.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

import { createApp } from '../server.mjs';
import { languageAt } from '../src/signs/moscow-bkl/sim.js';
import { configure } from '../saver/entry.js';

const run = promisify(execFile); // never the blocking kind: the page is served from this process
const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const WIDTH = 1400;
const HEIGHT = 660;
const MOMENT = Date.parse('2026-12-03T19:11:42Z');

// Mean difference per colour channel, on a 0–255 scale, between two renderers' frames: over the
// whole picture, and over the LED matrix alone. When this check was written the page and the
// savers measured about 2.6 and 3.4 apart, and the two savers under 1: they differ a little in
// anti-aliasing and glow by nature. A saver whose dots sat one pixel low measured 7.8 and 15.6.
const LIMITS = { whole: 4, matrix: 6 };

const SCENES = [
  { name: 'countdown', fixed: '02:48' },
  { name: 'arrival', fixed: 'none' }, // a train at the platform
  { name: 'closed', fixed: 'closed' }, // the hours with no trains
];

// Every sign, and each layout of one that has several, as each renderer is asked for it: the
// page by its address, the Mac saver by its saved settings, the Windows saver by its registry
// values. `lang` is filled in for the moment the frames show. Every renderer is asked for the
// Moscow sign's car row, which is off by default.
const SIGNS = [
  { name: 'moscow', page: (lang) => `lang=${lang}&cars=1`, mac: { cars: true }, windows: 'Cars=1' },
  { name: 'new-york', page: () => 'sign=nyc', mac: { sign: 'nyc' }, windows: 'Sign=nyc' },
  { name: 'new-york-board', page: () => 'sign=nyc&layout=board', mac: { sign: 'nyc', 'nyc.layout': 'board' }, windows: 'Sign=nyc;Nyc.layout=board' },
  { name: 'london', page: () => 'sign=london', mac: { sign: 'london' }, windows: 'Sign=london' },
  { name: 'london-central', page: () => 'sign=london&kind=central', mac: { sign: 'london', 'london.kind': 'central' }, windows: 'Sign=london;London.kind=central' },
  { name: 'berlin', page: () => 'sign=berlin', mac: { sign: 'berlin' }, windows: 'Sign=berlin' },
  { name: 'berlin-large', page: () => 'sign=berlin&display=large', mac: { sign: 'berlin', 'berlin.display': 'large' }, windows: 'Sign=berlin;Berlin.display=large' },
];

/** Decodes an 8-bit RGB or RGBA PNG (not interlaced) to { width, height, channels, data }. */
export function decodePng(file) {
  const bytes = readFileSync(file);
  let width = 0, height = 0, channels = 0;
  const idat = [];
  for (let at = 8; at < bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('ascii', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = body.subarray(8);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace) throw new Error(`${file}: unsupported PNG format`);
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? data[y * stride + i - channels] : 0;
      const up = y > 0 ? data[(y - 1) * stride + i] : 0;
      const corner = y > 0 && i >= channels ? data[(y - 1) * stride + i - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        predicted = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      data[y * stride + i] = (line[i] + predicted) & 255;
    }
  }
  return { width, height, channels, data };
}

/** Where a sign's LED matrix is in a width × height frame, as every renderer lays the sign out. */
function matrixRect(width, height, sign) {
  const { housing, width: cols, height: rows } = configure(sign.mac);
  const pitch = Math.max(1, Math.floor(Math.min((width * 0.94) / housing.width, (height * 0.9) / housing.height)));
  const x = Math.round((width - housing.width * pitch) / 2) + housing.panel.x * pitch;
  const y = Math.round((height - housing.height * pitch) / 2) + housing.panel.y * pitch;
  return { x, y, width: cols * pitch, height: rows * pitch };
}

/** Mean absolute difference per colour channel over a rectangle of two decoded frames. */
export function difference(a, b, rect = { x: 0, y: 0, width: a.width, height: a.height }) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`frames differ in size: ${a.width}×${a.height} and ${b.width}×${b.height}`);
  let sum = 0;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      for (let c = 0; c < 3; c++) sum += Math.abs(a.data[(y * a.width + x) * a.channels + c] - b.data[(y * b.width + x) * b.channels + c]);
    }
  }
  return sum / (rect.width * rect.height * 3);
}

function findChrome() {
  const candidates = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Dev.app/Contents/MacOS/Google Chrome Dev',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ];
  return candidates.find((path) => path && existsSync(path)) ?? null;
}

async function main() {
  const args = process.argv.slice(2);
  const requireAll = args.includes('--require-all');
  const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : mkdtempSync(join(tmpdir(), 'metro-sign-frames-')));
  mkdirSync(out, { recursive: true });
  const lang = languageAt(MOMENT, ['ru', 'en'], 6); // what the savers show at that moment
  const missing = [];

  // Each renderer: a name and a function that writes a frame for a scene.
  const renderers = [];
  const chrome = findChrome();
  let server = null;
  if (chrome) {
    server = createServer(createApp({ api: 'http://127.0.0.1:9' }));
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const profile = mkdtempSync(join(tmpdir(), 'metro-sign-chrome-'));
    renderers.push({
      name: 'page',
      async render(sign, scene, file) {
        const url = `${base}?${sign.page(lang)}&fixed=${scene.fixed}&at=${encodeURIComponent(new Date(MOMENT).toISOString())}`;
        await run(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
          `--window-size=${WIDTH},${HEIGHT}`, '--virtual-time-budget=3000', `--screenshot=${file}`, url], { timeout: 120_000 });
        if (!existsSync(file)) throw new Error('Chrome did not produce a screenshot');
      },
      cleanup: () => rmSync(profile, { recursive: true, force: true }),
    });
  } else missing.push('page (Chrome not found; set CHROME)');

  const macTool = join(ROOT, 'saver/build/render-test');
  const macBundle = join(ROOT, 'saver/build/MetroSign.saver');
  if (existsSync(macTool) && existsSync(macBundle)) {
    renderers.push({
      name: 'Mac saver',
      render: (sign, scene, file) => run(macTool, [macBundle, file, String(WIDTH), String(HEIGHT), '1', scene.fixed, String(MOMENT)],
        { env: { ...process.env, SETTINGS: JSON.stringify(sign.mac) } }),
    });
  } else missing.push('Mac saver (build it with saver/build.sh)');

  const winTool = join(ROOT, 'windows/MetroSign.Render/bin/Release/net11.0/MetroSign.Render.dll');
  if (existsSync(winTool)) {
    renderers.push({
      name: 'Windows saver',
      render: (sign, scene, file) => run('dotnet', [winTool, file, String(WIDTH), String(HEIGHT), scene.fixed, new Date(MOMENT).toISOString()],
        { env: { ...process.env, SETTINGS: sign.windows, DISPLAY: '1' } }),
    });
  } else missing.push('Windows saver (build it with windows/build.sh)');

  let failed = false;
  try {
    for (const note of missing) console.log(`not compared: ${note}`);
    if (requireAll && missing.length) failed = true;
    if (renderers.length < 2) {
      console.log('fewer than two renderers available: nothing to compare');
      process.exitCode = requireAll ? 1 : 0;
      return;
    }
    console.log(`frames in ${out}\nmean difference per channel (0–255); limits: whole picture ${LIMITS.whole}, LED matrix ${LIMITS.matrix}\n`);
    for (const sign of SIGNS) {
      const rect = matrixRect(WIDTH, HEIGHT, sign);
      for (const scene of SCENES) {
        const frames = [];
        for (const r of renderers) {
          const file = join(out, `${sign.name}-${scene.name}-${r.name.toLowerCase().replaceAll(' ', '-')}.png`);
          await r.render(sign, scene, file);
          frames.push({ name: r.name, image: decodePng(file) });
        }
        for (let i = 0; i < frames.length; i++) {
          for (let j = i + 1; j < frames.length; j++) {
            const whole = difference(frames[i].image, frames[j].image);
            const matrix = difference(frames[i].image, frames[j].image, rect);
            const ok = whole <= LIMITS.whole && matrix <= LIMITS.matrix;
            if (!ok) failed = true;
            console.log(`${ok ? 'ok  ' : 'FAIL'}  ${`${sign.name} ${scene.name}`.padEnd(26)} ${`${frames[i].name} vs ${frames[j].name}`.padEnd(28)} whole ${whole.toFixed(2).padStart(6)}   matrix ${matrix.toFixed(2).padStart(6)}`);
          }
        }
      }
    }
  } finally {
    server?.close();
    for (const r of renderers) r.cleanup?.();
  }
  if (failed) {
    console.log('\nThe renderers have drifted apart (or one is missing): see the frames above.');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
