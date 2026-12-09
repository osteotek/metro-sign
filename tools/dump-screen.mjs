// Prints the framebuffer of one screen as text art ('#' lit, '.' dark).
//
//   node tools/dump-screen.mjs [lang] [name] [seconds|null] [dd.MM.yyyy] [HH:mm] [line]
//
// With no arguments it prints the screen in the frontal reference photo
// (Каширская, 04.03.2023 17:06), for tools/compare-grid.py.

import { Framebuffer } from '../src/core/framebuffer.js';
import { drawScreen, PANEL } from '../src/signs/moscow-bkl/screens.js';

const [lang = 'ru', name = 'Кленовый бульвар', rem = '1', date = '04.03.2023', time = '17:06', line = '11'] =
  process.argv.slice(2);
const fb = new Framebuffer(PANEL.width, PANEL.height);
drawScreen(fb, { lang, name, line, date, time, remaining: rem === 'null' ? null : Number(rem) });
console.log(fb.toText());
