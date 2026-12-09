# Plan: New York subway countdown signs, and other cities after them

Goal: add the New York City Subway's LED countdown clock as a second sign next to the Moscow one — on the page and in both screen savers — and do it in a way that makes a third and fourth city a matter of adding a folder, not of touching everything again.

Researched on 9 December 2026. Reference photos are in `reference/new-york/` (sources and licences in `reference/new-york/SOURCES.md`). Built since; [section 8](#8-status) says what was built and where it departs from this plan.

## 1. What the New York signs are

New York has several generations of "countdown clock" in service at once. Only the first is an LED matrix of the kind this project draws.

| Sign | Where and when | What it is | In the references |
|---|---|---|---|
| **Siemens PA/CIS LED sign** | Numbered lines except the 7: 153 stations, switched on between December 2009 and late 2011 | Three-colour LED matrix (red and green dies, amber when both are lit). Two rows over a platform, four rows at fare control | `Estimated_times_of_next_trains…`, `2013_Bleecker…`, `IRT_North_end_Union_Sq…`, `59_Street_info_board…`, `Union_Sq_info_board…`, `135_St…`, `Brook_Av…` |
| L line sign | Canarsie Line, 24 stations; a simpler system the MTA built itself, working by early 2009 | LED, one train per row: amber `L`, green `MANHATTAN`, amber `5 Min` | `Lorimer_St-Countdown_clock`, `L_train_sign` |
| "Stations away" sign | Some IND Eighth Avenue and Queens Boulevard stations | The same LED box showing sentences: "Brooklyn bound local train one station away." | `125_St_info_sys`, `Parsons_Bl…02` |
| LCD countdown clock | Lettered lines and the 7, from 2017; all 472 stations had a clock of some kind by January 2018 | A flat LCD screen, black on pale blue. Not an LED matrix | `NYC_subway_LCD_PIDS…`, `Flushing–Main_St…`, `Sign_for_A_train…` |
| Redesigned LCD | From about 2024 | The same screens, white on dark blue | `Kew_Gdns…01d`, `Franklin_Av…05` |

**The sign to build is the Siemens one.** It is the one people mean by "the subway countdown clock", it is a real dot matrix, and there are frontal photos sharp enough to count its LEDs. The L line sign is a cheap variant of the same job (three glyph colours, one font) and can follow. The LCD screens are a different kind of drawing (smooth type on a flat panel) and are out of scope here.

### Screen content (Siemens sign)

Each row is one train:

```
[arrow] N. (bullet) [UPT] [EXP] Destination                 2min
```

- **Row 1 is the next train. Row 2 takes turns showing the trains after it** (2., 3., 4. …); the number in front says which one is on show. A four-row board at fare control shows four trains at once and no numbers.
- **Bullet:** a filled disc 14 LEDs across with the route digit left dark inside it; a diamond instead of a disc for an express `<6>`. Red for the 1, 2 and 3, green for the 4, 5 and 6 — the only two line colours a red-and-green LED can make.
- **Destination** in a proportional face with capitals 11 LEDs tall, descenders 3 or 4 more, and 2-LED strokes, shortened to fit: `Pelham Bay Park` on a plain platform sign, `Pelham Bay` once an arrow and a number take up room, `Flatbush Av-Bklyn Col`, `Crown Hts-Utica Av`.
- **Time** right-aligned as `2min`, no space.
- **An arriving train's row turns red.** At Nevins Street the `0min` row has its arrow, number, destination and time all in red, with the bullet still in its own green; the row under it is green as usual.
- **Arrow** (←, →, ↓) on island platforms and boards, pointing at the track or the stairs.
- **Boxed tags** `UPT` / `EXP` / `LCL` (and `UP` / `BKL`) on signs that serve several services; added in March 2011.
- **Leading number** is absent in the 2011 photo and present from 2013 on, so it came with a later software version.
- **Idle screen:** the date in red over the time in green, centred: `Tuesday, March 28` / `6:01 p.m.` (also seen as `Tue, August 18, 2044` / `5:38:52 AM`, a sign with its clock gone wrong). Signs installed where there was no arrival data showed only this.
- **Text colour** is green; it photographs anywhere from yellow-green to nearly amber. The exact shade is to be settled by sampling.

### Behaviour

Established from the sources: minutes only, no seconds; the second row rotates; a row turns red at `0min`; service messages scroll along the bottom row; an announcement accompanies an arriving train.

**Not established**, because every source is a still photo or prose: how long each train stays on the second row (one commenter says five seconds), whether the red row also flashes, how long `0min` stays up, and how the idle screen alternates with arrivals. A minute of video of a platform sign would settle all four. Until then: five seconds a turn, red without flashing until the train's predicted time has passed, the idle screen only when there are no trains.

### LED grid (measured)

Measured on `Estimated_times_of_next_trains_(6337955263).jpg`, a frontal photo of a two-row platform sign in which single LEDs resolve at **3.44 photo px per LED** across and 3.49 down:

| What | LEDs |
|---|---|
| Text row, top of one to top of the next | **16** |
| Platform sign, two rows | **32 rows** |
| Platform sign, first lit column to last | **174.5 columns**; the dark mesh ends where the content does, so the panel is most likely **176 × 32** |
| Bullet | 14 across, 2 dark rows between one row's and the next |
| Capital letter | 11 to 12 tall (11 once the photo's bloom is allowed for) |
| Bullet to destination | 3 columns; the time is flush with the right edge |

The four-row board (`59_Street_info_board_vc.jpg`, 11.4 photo px per LED) has the same 16-LED rows — its boxed tags are 14 LEDs tall with 2 dark rows between — so it is **64 rows**, and its lit content spans 263 columns. Its full width is not measured yet.

The column counts carry about ±2 LEDs; the row counts are exact, because the 16-LED period shows independently in the bullets, the text and the tags. Milestone 1 samples the glyphs on this grid.

### Housing

A black box with a deep bezel and rounded ends, smoked glass over the whole LED area, hung from the ceiling on two brackets, lit from both sides. The LEDs are large for their spacing and the dark mesh between them is plainly visible — a coarser look than the Moscow panel.

## 2. Data: New York has what Moscow lacks

The MTA publishes real arrival predictions, and — checked today from this machine — a browser can read them directly:

- `https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs` (lines 1–7 and the shuttle; `…gtfs-l`, `-ace`, `-bdfm`, `-nqrw`, `-jz`, `-g`, `-si` for the rest) answers **without an API key** and with `Access-Control-Allow-Origin: *`. The MTA's own licensing page still says a key is needed; the feed did not ask for one.
- It is GTFS-realtime (protocol buffers), 186 KB for the numbered lines, rebuilt about **every 15 seconds**. For every train it lists each coming stop with an absolute arrival time, the route, and New York's additions: the track, and a train id that carries the origin and destination.
- At Bleecker Street northbound the feed gave, in order: a 6 in 21 s, a 5 in 4 min, a 6 in 5 min — exactly what the sign shows. Four fetches over a minute counted down consistently.
- The static schedule (`gtfs_subway.zip`, 5.6 MB) has all 496 stations, each with a northbound and a southbound platform id, the 29 routes with their colours, and every trip's destination.

So unlike Moscow, **live mode can technically be the real thing, with no server in between**: GitHub Pages could serve it as it is. Three things stand between "technically" and "do it":

- **The MTA's terms for its feeds** (updated 13 March 2024; read on 9 December 2026, after this plan was first written). They say in so many words that "MTA prohibits the development of an app that would make the data available to others directly from MTA's server(s)": the data has to be downloaded to a non-MTA server, which the app's users then ask. Following that would mean `server.mjs` (or a small hosted relay) in between, as for Moscow, and no live mode on GitHub Pages alone. They also ask that data more than a minute behind be marked as possibly not real time, and forbid suggesting that it is accurate or that the MTA is serving it. No key is needed for the subway feeds; no limit on requests is stated.
- **The MTA's symbols.** The licensing page says: "to use our logos, maps, symbols or other intellectual property, you need to apply for a license"; a free app still needs one, though without a fee, and there is no exception for personal use. The route bullets are such symbols, and a public page or a published screen saver that draws them is a different matter from one on your own machines. Plenty of hobby projects do it; it is still your call, not mine.
- **Network access from a macOS screen saver**, whose host process is sandboxed. Tried since: it is allowed.

Offline, and as the fallback when the feed fails, trains are simulated as now. New York needs more from the simulator than Moscow did: several services on one platform, each with its own destination and interval, and no closing time (the subway runs all night, at about 20 minutes apart). The static schedule can be boiled down to a small table of that per platform, the way `tools/build-hours.mjs` does for Moscow.

## 3. What has to change in the code

Today the shared code *is* the Moscow sign. These are the places that assume it:

| Assumption | Where | What New York needs |
|---|---|---|
| One panel, 256 × 96 | `PANEL` in `src/screens.js`; `cols`/`rows` in the Swift view; CSS | Its own size, from the sign |
| Housing 284 × 134 with pictograms and reflections | Written out four times: `styles.css`, `MetroSignView.swift`, `SignRenderer.cs`, `tools/compare-renderers.mjs` | A different box; one description that all four read |
| One LED look (dot size, glow) | `led-renderer.js` and both native renderers | Bigger dots, visible mesh |
| Palette: text, line colour, four car loads | `palette()`, index constants | Red, green, amber |
| One train: seconds to the next arrival | `TrainSim`, `viewAt`, `fixedState` | A list of coming trains with route and destination |
| Moscow time by fixed UTC+3 | `service.js`, `SignLogic.cs` | New York time, which has daylight saving — still by arithmetic, since Jint has no time zone data |
| Russian and English taking turns | `STRINGS`, `languageAt` | English only |
| Lines → stations, a sign points *towards* a station | `stations.js`, picker, saver dialogs | Station → direction (uptown/downtown); the sign hangs *at* the station |
| Options: headway, hours, arrival message, car row | `main.js`, Swift sheet, `SettingsForm.cs`, `SaverOptions.cs` | A different set; the dialogs should be built from a list the sign provides |

### The shape to move to

A **sign module** per sign, all DOM-free, under `src/signs/<id>/`:

```
src/signs/moscow-bkl/   index.js  screens.js  fonts/  stations.js  hours.js  service.js
src/signs/nyc-irt/      index.js  screens.js  fonts/  stations.js  schedule.js  feed.js
src/core/               framebuffer.js  font.js  led-renderer.js  clock.js  registry.js
```

Each `index.js` exports the same things:

- `panel` — LED columns and rows.
- `housing` — the box as data in LED pitches: outline, glass, corner radius, LED dot size and glow, and overlay shapes (pictograms, reflections). The page, the Mac saver and the Windows saver each draw from this instead of from their own copy.
- `palette(options)` — colour of every index.
- `places()` — what the chooser lists, and `defaults`.
- `options` — a list of settings (key, kind, label, choices) from which the page's panel and both savers' dialogs are generated.
- `source(config)` — the trains: a simulator, optionally fed by a live feed. Always returns the same thing, a list of `{ route, destination, due, track, express }`.
- `view(now, config, trains)` and `draw(fb, view)` — as `viewAt` and `drawScreen` now.
- `describe(view)` — the text for screen readers and tests.

`saver/entry.js` gains a sign id in `configure()` and returns the panel size, housing and options with the palette. The page takes `?sign=nyc`; Moscow stays the default and every existing address keeps working.

**One app, not one per city.** One page, one Mac saver and one Windows saver, each with a "Sign" choice at the top of its options. Separate savers per city would triple the release and CI work for no gain. The savers' name ("Metro Sign") already fits.

## 4. Milestones

**0. Make room (no visible change).** Move the Moscow code into `src/signs/moscow-bkl/`, introduce the module shape above, turn the housing into data, and generate the three settings UIs from `options`. The guard is strict: every existing test passes untouched and the three-way renderer comparison shows no difference from today. This is the largest step and has nothing to show for it, but doing New York without it means a second copy of everything.

**1. Calibrate.** Run `tools/sample-grid.py` on `59_Street_info_board_vc.jpg` and `Union_Sq_info_board_vc.jpg` for the glyphs (they resolve single LEDs best), and on `Estimated_times_of_next_trains…` and `IRT_North_end_Union_Sq…` for the platform sign's layout. The grid itself is already measured (section 1). Outcome: the board's width, the column every element starts at, and text art for every glyph in the photos (most of the lowercase alphabet, digits, arrows, bullets 1 and 4–6, the three tags).

**2. Fonts and symbols.** The proportional face with 11-LED capitals (ASCII only), discs and diamonds with cut-out digits 1–7, three arrows, boxed tags. Letters no photo shows are drawn to match.

**3. Screens.** Two-row platform sign with the rotating second row; idle date-and-time screen; then the four-row board as a variant. Destination shortening from a table of the abbreviations seen in photos plus rules for the rest.

**4. Stations and simulated trains.** `tools/build-nyc.mjs` turns the MTA's static schedule into the station list (numbered lines first, where the sign really hangs) and a per-platform table of services, destinations and intervals by time of day. A multi-train simulator on top; New York time with daylight saving by arithmetic.

**5. Live arrivals.** A dependency-free GTFS-realtime reader (about a hundred lines; the one written for this research is in Python and fits on a page) and a fetch every 30 seconds, counting down locally in between. Falls back to simulation, and says so on the settings panel, when the feed is unreachable. On the page first.

**6. Housing and LED look.** The black box, brackets and smoked glass from the housing description; larger dots with the mesh showing.

**7. Screen savers.** The sign choice in both option dialogs; per-display signs keep working. Live arrivals in the savers only if the Mac sandbox allows it — otherwise simulated there, live on the page. CI: add New York scenes to the renderer comparison and a second settings round to the Windows shell test.

**8. Then, cheaply:** the L line sign, and the "stations away" sentences as an arrival message.

## 5. How to verify

- **Pixel check:** framebuffer text art against the grid samples of the 59 St board (`Woodlawn 2min`, `Parkchester 3min`, `Pelham Bay Park 5min`, `Nereid Av 5min`) and the South Ferry platform sign.
- **Live check:** the page's rows against the MTA's own arrivals for the same platform at the same moment, at three stations, for ten minutes each.
- **No regression:** the Moscow sign's renderer comparison and all 52 tests unchanged after milestone 0.
- **Savers:** as now — frames rendered from the built bundles on both systems, the Windows saver driven on a Windows runner.

## 6. Other cities

What makes a city a good next one: a recognisable LED dot-matrix sign, sharp openly licensed photos, and arrivals a browser can fetch without a key. Feeds marked "checked" answered from this machine today with `Access-Control-Allow-Origin: *`.

| Sign | Look | Arrivals | Verdict |
|---|---|---|---|
| **London Underground** platform indicator | Amber dot matrix, three rows: `1 Morden via Bank  2 mins`, clock under them | TfL API, no key — checked | The best next candidate: as recognisable as New York's, one colour, open data. Planned in `PLAN-london.md` |
| **Boston MBTA** countdown sign | Amber, two rows: `Alewife  3 min` | MBTA API, no key — checked | Easy; nearly New York's layout without bullets |
| **Berlin U-Bahn** (DAISY) | Amber LED rows, line number and minutes | Community-run API, no key — checked; not the operator's own | Good look, data depends on a volunteer service |
| **Washington Metro** | `LN CAR DEST MIN` table in red, amber and green | Needs a key (checked: refused without one) | Needs a proxy or the user's own key |
| **Paris Métro** (SIEL) | Amber minutes on a printed panel: first and second train | Key needed, as far as I know; not checked | Half of it is a printed board, not LEDs |
| **Moscow and St Petersburg interval clock** | Red seven-segment clock at the platform end: time of day, and time since the last train left | None needed | Nearly free: the simulator already knows when the last train left |

The interval clock deserves a mention on its own: it needs no fonts beyond digits, no data and no stations, and it is the other sign every Moscow passenger knows.

## 7. Open points

- **Rotation and arrival behaviour** of the Siemens sign — needs video (section 1).
- **The four-row board's width**, and the panel's two spare columns if it has them — milestone 1.
- **A licence for the MTA's symbols** — not applied for (section 2).
- **Network access from a macOS screen saver** — tried: allowed (section 8).
- **Which stations to offer.** The sign only ever hung on the numbered lines (and the L). Recommended: offer those, and leave "any station" as a later option, clearly not authentic.
- **Feed size.** 186 KB every 30 seconds is about 22 MB an hour; fine on Wi-Fi, worth a "live" switch that is off on mobile data.

## 8. Status

Milestones 0 to 8 are implemented; `README.md` says how to run and check it. What was checked, and how:

- **No regression (milestone 0):** the Moscow frames from the page, the Mac saver and the Windows renderer are identical, pixel for pixel, to frames rendered before the refactor. The existing tests pass; two were changed in substance, because the savers now work the clock out themselves and take their settings as stored names and text.
- **New York drawing:** 74 tests in all; the three renderers agree on nine New York frames (platform sign and board; countdown, arriving, no trains) within the same limits as Moscow.
- **The page** was driven in Chrome: settings, chooser, switching signs, settings remembered by the previous version, addresses from the old README, an upright phone, and live arrivals from the MTA's real feed, read by the page from a plain static server.
- **The Windows saver's dialog and full screen** are checked by the release workflow on a Windows machine, including a New York round. Locally it is only compiled.

Where the build departs from the plan:

- **Live arrivals are read by the browser straight from the MTA**, as section 2 first proposed, so they work on GitHub Pages. An intermediate version went through `server.mjs`, because the MTA's terms ask for exactly that (section 2); the owner chose the direct route on 9 December 2026 knowing so. What the terms ask about freshness is kept: the sign shows the MTA's trains only while their feed is under a minute old, and the status line makes no promise about them. The open point about feed size stands as written: about 22 MB an hour. Live arrivals are a setting in the chooser, off by default: the sign simulates unless asked.
- **The screen savers have live arrivals too**, as a setting that is off by default. The question in section 2 was tried: the system's screen saver host is sandboxed but holds the entitlement for outgoing connections (`com.apple.security.network.client`), so the saver fetches the feed itself, and the Windows saver does the same. How it was checked: the Mac saver fetches the real feed inside a process signed with the host's sandbox entitlements, and fails to when the network one is removed (`saver/sandbox-test.sh`); the Windows saver, run full screen on a Windows machine by the release workflow, fetches a feed served by the test and shows its trains. Neither has been watched under the system's own screen saver.
- **Glyphs were sampled with care only for the letters named in `fonts/text.js`**; the grid sampler's output for the rest of the 59 St board was too noisy under the glass's reflections to use as it came, and was read by eye.
- **The board's width** was not measured after all: 272 columns is its 263 columns of content plus a margin.
- **Housing as data** covers sizes, the mount, the LED look and the reflections. The pictograms under the Moscow screen stay drawn in each renderer and are switched on by a flag, since no other sign has any.
- **A sign's size can depend on a setting** (the board is larger than the platform sign), which the plan did not foresee: the page reloads itself when that setting changes, and the savers rebuild their drawing.
- **Fixed scenes** for testing are shared: `fixed=02:48`, `none` and `closed` mean the same thing on every sign.
- **Added:** `DWN` as the board's downtown tag (only `UPT` was photographed), and the "…-bound / train arriving" message as an option rather than as the L line's behaviour, since it was photographed on the Queens Boulevard line.

The sign's timing (section 7) is settled as far as written sources go: a designer's study of the signs says the second row rotates through the following five trains with a wait of up to 30 seconds, so the build shows five, six seconds each (it first followed a reader's 2011 comment: three trains, five seconds). Whether the arriving row also flashes stays unknown; no open source has video of the sign. The New York sign was published on 9 December 2026 by the owner's decision, without a licence for the MTA's symbols (section 2).
