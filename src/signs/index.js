// The signs this project can show. The page and both screen savers work only with this list
// and with what each module in it provides:
//
//   id, name            'moscow', 'Moscow Metro: Big Circle Line'
//   options             the sign's settings, as data (see core/options.js)
//   optionsFor?(group, station)  the same settings as they read for one of its groups (a line)
//                       or stations, where that changes their wording or which choices there
//                       are: London's directions by line, Berlin's platforms by station
//   places()            what its chooser lists: [{ id, name, alt?, badge?, color, stations: [{ name, alt? }] }]
//                       (badge: what is written on the group's colour, if not its id)
//   pick(group, name)   what choosing a station sets: address names and their values
//   placeParams         those names; placeAnchor is the one that says a station was given
//   defaultPlace        { group, station }
//   live?               if the page can show live data for it (src/main.js loads it): what that
//                       setting is called, { label, simulated, live }. Simulated is the default.
//                       With savers: true the screen savers offer it too; the sign then has
//                       liveFeeds (addresses to fetch), liveInterval and takeFeeds(buffers, nowMs).
//   credit?             a line its data's licence asks to be shown: the page and the dialogs show it
//   create(raw)         a sign showing what `raw` asks for (a station and option values, as
//                       text, by option key or address name), with:
//       panel               { width, height } of its LED matrix
//       housing             the box around it, as data in LED pitches (each host draws it):
//                           front.color makes its face painted metal rather than black glass,
//                           and windows lists where the matrix has LEDs, if not everywhere;
//                           labels are words printed on it (core/picture.js), clock a dial
//       palette             the colour of every index in its frames
//       values, place       the settings and station in force
//       title, badge        for a window title and an icon
//       apply(raw)          change settings without starting the trains afresh
//       frame(fb, nowMs)    draw the screen for that moment → { sliding, text, lang }, and
//                           clock: { key, hands } where its housing has a clock (core/analog-clock.js)
//
// Adding a city is adding a folder here and a line below.

import { berlin } from './berlin-ubahn/index.js';
import { moscow } from './moscow-bkl/index.js';
import { london } from './london-tube/index.js';
import { nyc } from './nyc-irt/index.js';

export const SIGNS = [moscow, nyc, london, berlin];

/** The sign with that id, or the first one (Moscow). */
export function signById(id) {
  return SIGNS.find((sign) => sign.id === id) ?? SIGNS[0];
}
