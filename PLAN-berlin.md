# Plan: the Berlin U-Bahn platform display (DAISY)

Goal: a fourth sign beside Moscow, New York and London — the orange LED display over the platforms of the Berlin U-Bahn, known by its system's name, DAISY — on the page and in both screen savers.

Researched on 10 December 2026. Reference photos and one video are in `reference/berlin/` (sources and licences in `reference/berlin/SOURCES.md`). Nothing here is built yet. It assumes the London sign's shared changes (`PLAN-london.md`), which are on the `london` branch.

## 1. What the sign is

DAISY, "Dynamisches Auskunfts- und Informationssystem", is BVG's passenger information system, in use since about 1999. Every U-Bahn station has its displays: 899 of them in May 2018. The housings carry Siemens's name. The letters are orange on a dark ground, in one colour.

The photos show four kinds:

| Kind | Seen at | Matrix | Shows | In the references |
|---|---|---|---|---|
| **Large platform display** | Alexanderplatz, Amrumer Straße, Bundestag | about 192 × 56 | two trains, each with room for a second line; or one train and a running text | `DAISY_am_Alexanderplatz_(U5)…`, `Berlin_U-Bahnhof_Amrumer_Straße…` |
| **Small platform display** | Friedrichsfelde, Vinetastraße | **192 × 28** | one train and a running text; two trains since a software change in 2016 | `U-Bahnhof_Friedrichsfelde…` |
| Concourse display | Alexanderplatz | as the small one | two lines' next trains, each with an arrow and its platform number | `DAISY_Umsteigeanzeiger.JPG`, `DAISY_am_Alexanderplatz.jpg` |
| Daylight display | Hallesches Tor, Gleisdreieck, Eberswalder Straße | — | the same content in a thinner face, on another kind of dot; replaced by the ordinary kind on the U1 in 2019 | `Daisy_surface.JPG` |

**The one to build first is the small platform display**: its photo is frontal and shows every LED, lit or not, from edge to edge, so both its size and its letters can be copied. The large display is the same module twice over and comes second.

### Screen content

```
Linie Ziel                          Abfahrt        ← printed on the housing
U5  Alexanderplatz                  in 1 min
scht Ihnen frohe Weihnachtstage.**                 ← a running text
                                    Gleis 1        ← printed on the housing
```

- **Each train:** its line, where it is going, and when. Until 2024 the time read `in 1 min`; since April 2024 it is a bare figure with an apostrophe, `1'` (photos of 2022, 2024 and 2026).
- **Symbols:** a wheelchair before the destination or the time for a step-free train; since 2024 one for a short train.
- **A second line under a train** on the large display: `Kurzzug hält vorn`, `Kurzzug hält mittig`, in a small face, with the destination in the same small face above it and the line number as tall as both.
- **`Bitte nicht einsteigen`** in place of a destination, for a train not taking passengers.
- **A running text** ("Lauftext") moves from right to left in the last row: notices, greetings, disruptions. It takes the second train's place while it runs.
- **Printed on the housing, not lit:** `Linie Ziel` over the left of the matrix, `Abfahrt` over the right, `Gleis 1` under it, and the maker's name.
- **A clock:** many displays have an analogue clock in a module of their own at one end; many have none. See [The clock](#the-clock) below.

### Behaviour (from the video)

A minute of a display at Alexanderplatz in 2015, read frame by frame (`reference/berlin/analysis/`):

- **The arriving train's destination blinks**, one second lit and one second dark, while its line number stays lit and its time is blank.
- **The running text** moves about nine letters a second, some 55 columns. When it has run through, the second train appears in its place.
- **The rows move up** when a train has left (Wikipedia; the video ends before that).

**Not established:** what a display shows when no trains run (weeknights between about 1:00 and 4:00); how long before its time a train starts to blink; the short-train symbol's shape.

### LED grid (first measurements)

On `U-Bahnhof_Friedrichsfelde…` at full resolution (13.4 photo pixels per LED, every LED resolved):

| What | LEDs |
|---|---|
| Columns | **192** (192.6 by distance between the first and last lit columns; twelve 16-LED modules) |
| Rows | **28** |
| Capital letter, figure | **10 tall**, strokes 2 thick; the line number's `U` and `5` are 8 wide, a destination's capitals 6 or 7; small letters 7 tall |
| Train's row | starts two rows down; the line number in columns 0 to 17, the destination from column 30, the time against the right edge |
| Running text | a wider face about 8 tall with a 2-row tail, in rows 18 to 27 |

On the large display (`Amrumer_Straße…`, `Alexanderplatz_(U5)…`): about 56 rows, the second train's place 28 rows below the first; a line number 8 wide and **16 tall** with strokes 3 thick; destinations in the 10-tall face; in the video, two lines of a thin 7-tall face in one place. Its width is about 192 as well (191.5 by distance). Milestone 1 counts both properly.

### Housing

A flat black box hung from the ceiling, the matrix behind a dark window that is wider than it is; white printed labels above and below the window; on some, a second box of the same height with a white clock face. LEDs round and close together; the unlit ones show as a faint grid in most photos.

### The clock

An analogue clock in a black box of its own, as tall as the display's and joined to one end of it: on the left at Bundestag, Museumsinsel and Kottbusser Tor, on the right at Samariterstraße and Alexanderplatz. It is not made of LEDs: a white dial lit from behind, with black marks and hands. Measured on the frontal photo at Bundestag (`reference/berlin/analysis/bundestag_clock_dial_and_hands.jpg`), with the dial's radius as 1:

| Part | Measure |
|---|---|
| Dial | a white disc, about **70 LED pitches across** beside a large display; no figures, no rim |
| Hour marks | 12 black bars pointing at the centre, from 0.63 to 0.91 of the radius, 0.07 wide |
| Minute marks | 48 short bars, from 0.83 to 0.91, 0.03 wide |
| Minute hand | a plain bar 0.10 wide, reaching 0.89, with a tail of 0.24 past the centre |
| Hour hand | a plain bar about 0.13 wide, reaching about 0.6, with the same tail (it lies under the minute hand in this photo: to be measured on Museumsinsel's) |
| Second hand | none in any photo |
| Its box | about 1.64 dial diameters wide and 1.57 tall (114 × 105 LED pitches), the dial in the middle across and a little above the middle down; the maker's name small at the lower left |

The dial is plain white in the photos up to 2021 and bluish white in the one of 2026. Beside the small display the box is as low as that display, and its dial smaller: to be measured (Samariterstraße).

**Not established:** whether the minute hand steps once a minute, as station clocks driven from a master clock do, or creeps. No photo can tell, and the video's clock is too small. It is drawn stepping on the minute, the hour hand moving with it.

## 2. Data

**Timetable: VBB's GTFS, CC BY 4.0.** `https://unternehmen.vbb.de/gtfs` (87 MB, renewed twice a week). Downloaded and counted today: 9 lines (U1 to U9) with their colours, 175 stations, 396 platforms each with its track number ("U-Bahn Gleis 2 (U5)"), 11,257 trips with their destinations, 266,290 stop times. That is everything `tools/build-nyc.mjs` takes from the MTA's GTFS, so the same tool shape works: per platform, each destination's interval by 3-hour band and kind of day, and the first and last trains (the U-Bahn stops on weeknights and runs through Friday and Saturday nights).

**Live departures: three sources, none ideal.**

| Source | Access | For | Against |
|---|---|---|---|
| `v6.bvg.transport.rest` | no key, readable from any page, 100 requests a minute | works today: line, direction as the displays word it (`Hönow`), platform, delay; 20 KB an answer | run by a volunteer, with no terms and no promise; it wraps the BVG app's own API, which BVG does not offer to others |
| VBB's GTFS Realtime feed | no key, CC BY 4.0, 7 requests a minute | official and open | "lacking some data since 2026-06-04", and empty (15 bytes) when tried today; asks for a User-Agent with contact details, which this project does not send |
| VBB's departures API | a key, asked for by e-mail with a description of the project | official | a key cannot ship in a public page or a screen saver |

**Recommendation:** simulated trains by default, as everywhere; live arrivals as a setting on the page through `transport.rest`, said plainly to be an unofficial service; the screen savers simulate only, until there is an official source without a key. This is the owner's decision (section 6).

**Terms.** CC BY 4.0 asks for attribution; VBB gives no wording, so: "Timetable data: VBB Verkehrsverbund Berlin-Brandenburg, CC BY 4.0", shown through the sign's `credit` as London's is. No BVG logo, and not BVG's typeface: the printed labels are set in a free face (section 3).

## 3. What it takes in the code

One new folder, as for London:

```
src/signs/berlin-ubahn/
  index.js      the module: panel, housing, settings, lines and stations
  screens.js    a train's place in its forms; the running text; the two sizes of display
  fonts/        the 10-tall face, the 16-tall line number, the thin 7-tall face, the running text's, the symbols
  stations.js   lines → stations → platforms       ┐ generated by tools/build-berlin.mjs
  schedule.js   each platform's services by 3 hours ┘ from VBB's GTFS
  sim.js        trains from those figures (the shared simulator)
  feed.js, live.js   departures from transport.rest, if that is wanted
```

What the current shape does not cover:

| Need | Why | Change |
|---|---|---|
| Printed labels on the housing | `Linie Ziel`, `Abfahrt` and `Gleis 1` are part of how the display reads | A `labels` part in the housing's description. Text drawn by three renderers with three text engines would never match, so each label is a small picture (made once by a tool from a free typeface) that every renderer stretches into place |
| Settings worded for a station | A platform is "Gleis 1, towards Hönow"; which platforms there are depends on the station, not only the line | `optionsFor(line, station)`: the page and both dialogs already re-word settings when the line changes, and would when the station does |
| Berlin time | Central European time with summer time | A fourth zone in `clock.js`: London's rule, an hour ahead |
| Movement | The running text moves every frame, the destination blinks every second | Nothing new: a sign already says when it is moving (Moscow's slides), and the hosts redraw at 30 frames a second while it does |
| An analogue clock | A module beside many displays, and the only clock the sign has | A `clock` part in the housing's description: the box, the dial's centre and radius, and the marks' and hands' measures, all in LED pitches. Each renderer draws the dial and marks once with the rest of the housing, and the two hands on top. The hands are the first part of a housing that changes: a sign's `frame()` also returns the clock's hour and minute (in the sign's own city, from `clock.js`), and a host redraws the hands when they differ from the ones it drew — the page turns two elements, the Mac saver redraws a small layer, the Windows renderer repaints the dial's rectangle. A setting puts the clock on the left, on the right, or leaves it off |
| Two sizes of matrix | 192 × 28 and 192 × 56 | Nothing new: a setting may change the panel's size (New York's board does) |

## 4. Milestones

**1. Calibrate.** Sample `Friedrichsfelde…` on its grid (`tools/sample-grid.py`; every LED shows, so it should need no reading by eye) for the 10-tall face and the running text's; `DAISY_Umsteigeanzeiger.JPG` for more letters of the 10-tall face (`R a t h u s S p n d w i 7 8 m`); `Amrumer_Straße…` for the 16-tall figures. Count the large display's matrix. Time the running text on the video frame by frame. Measure the clock's hour hand (Museumsinsel) and the lower clock box beside a small display (Samariterstraße).

**2. Fonts.** The 10-tall face for ASCII and `ä ö ü ß`; the line numbers `U1` to `U9` in both sizes; the thin 7-tall face; the running text's face; the wheelchair and the arrows. Letters no photo shows are drawn to match.

**3. Screens, small display.** One train and a running text; two trains; the blinking destination and blank time as a train comes in; `Bitte nicht einsteigen`. The time in both wordings (`in 1 min`, `1'`) as a setting.

**4. Stations and simulated trains.** `tools/build-berlin.mjs GTFS_FOLDER` writes the nine lines, their stations and platforms and each platform's services; the shared simulator runs on them; Berlin time by arithmetic; the night closure and the weekend nights.

**5. Housing.** The black box and its window; the printed labels as pictures, in all three renderers; `Gleis` and its number following the platform.

**6. The clock.** The `clock` part of the housing and the hands' time in what `frame()` returns; the dial, marks and hands drawn by the page (as SVG), by Core Graphics and by the Windows renderer from the same measures; the hands redrawn on the minute without redrawing the rest. The setting: left (the default, as at Bundestag), right, or none. Berlin time, summer time included. The renderer comparison gets a scene with the clock, so the three stay alike.

**7. The large display.** 192 × 56: the tall line number, the second line under a train (`Kurzzug hält …` for a train shorter than the platform, if the timetable says which those are; otherwise left out), the running text in the lower place. Its clock box is the taller one measured at Bundestag.

**8. Running text.** What it says is the owner's choice: nothing by default, or a text typed into a setting. BVG's own notices are not copied.

**9. Live departures** on the page, if section 6 decides for them: `/stops/{id}/departures` every 30 seconds, filtered to the platform; the status line names the source and says it is unofficial.

**10. Screen savers and checks.** Both dialogs, the renderer comparison, a Berlin round in the Windows shell test (with the clock: the screen at two moments a minute apart shows the hands moved and nothing else), README with the attribution.

**11. Then:** the concourse display with its arrows; the daylight display's face.

## 5. How to verify

- **Pixel check:** the framebuffer for the Friedrichsfelde screen against the photo sampled on its grid. With every LED visible this should be near exact.
- **Timing check:** the blink and the running text's speed against the video's frames.
- **Clock check:** the dial drawn at 2:11 laid over the Bundestag photo, and at 9:00 over Museumsinsel's: marks and hands in the same places. The hands at a time in winter and one in summer against Berlin's own time; at 23:59 and 0:00; and the three renderers' clocks against each other.
- **Data check:** simulated intervals against the GTFS for three platforms at three hours; if live is built, the sign's rows against `transport.rest`'s answer at the same moment.
- **No regression:** Moscow, New York and London frames from all three renderers unchanged; all tests pass.
- **Savers:** frames from the built bundles; the Windows saver driven on a Windows runner.

## 6. Open points

- **Live source** — the owner's decision: `transport.rest` on the page only (recommended), in the savers too, or no live data for Berlin until there is an official keyless source.
- **Which design:** the display as it read until 2024 (`in 1 min`) or as it reads now (`1'`, symbols). Both are photographed; the plan builds both and defaults to the present one.
- **The labels' typeface:** BVG's own cannot be used. A free humanist sans (to be chosen) drawn once into pictures.
- **What the display shows with no trains:** not found. Until it is, an empty matrix.
- **The running text's content:** see milestone 8.
- **Short trains:** whether the GTFS says which trains are short, and where they stop, has not been checked.
- **The large display's exact matrix** and where its rows start: milestone 1.
- **The clock's minute hand:** stepping or creeping is not known (section 1); and the hour hand and the small display's clock box are still to be measured.
- **Which side the clock is on by default:** left, as in three of the five photos that show one.

## 7. Status

Built on the branch `berlin`, by the owner's three decisions: **the printed words stay on the box**, **live departures are a setting that needs no key**, and **the design is the one in use until 2024** (`in 1 min`).

### What was built

- **Milestones 1 to 10**, on the page and in both screen savers: the small display (192 × 28) and the large one (192 × 56); a train's row; the blinking destination of a train coming in; the box with `Linie`, `Ziel`, `Abfahrt` and `Gleis N`; the analogue clock on the left, on the right or left off; a running text typed into a setting; simulated trains from VBB's timetable; live departures from `v6.bvg.transport.rest`, on the page and in the savers.
- **Settings that follow the station:** the platform list is the chosen station's own (`Gleis 1, towards Hönow`), in the chooser and in both savers' dialogs.
- **New in the shared code:** a housing can have printed labels (one-bit pictures) and an analogue clock (shapes to fill); a setting can be a line of text; a setting's choices can depend on the station; `src/core/timetable.js` holds what London's and Berlin's simulators share.

### What the measurements came to

| What | Planned | Measured |
|---|---|---|
| Small matrix | 192 × 28 | **192 × 28**, counted by `tools/sample-lattice.py` (every lit LED found and fitted to a grid) |
| Large matrix | about 192 × 56 | **192 wide**; a train's place **28 rows**, so 56 |
| Row on the small display | starts two rows down | the destination's capitals in rows 2 to 11, the line number in rows 1 to 11 (it is **11 tall**, not 10); the second train **14 rows** below |
| Columns | number 0 to 17, destination from 30, time at the right | number 0 to 17, destination from **30**, `in` from **148**, the minutes ending at **170**, `min` in **175 to 191** |
| Large line number | 8 × 16, strokes 3 | **8 × 16**, strokes 3 (`U` and `5` sampled) |
| Running text's speed | about nine letters a second | **45 columns a second** (91 letters in 11 seconds, 127 in 15); after a pass the row is the second train's for **10 seconds** |
| Blink | a second lit, a second dark | the same |
| Clock beside the small display | to be measured | not measured: the large display's (a box 114 pitches wide, the dial's radius 35) made smaller in proportion to the lower box, **74 wide, radius 23** |
| Hour hand | to be measured on Museumsinsel's photo | not resolved there either: **0.6 of the radius, 0.13 wide**, an estimate |

The drawn row for the Friedrichsfelde screen equals the sampled one LED for LED; `tests/berlin.test.mjs` compares them. The lamp's reflection spoils the middle of that photo's row, so the letters there were taken from the Alexanderplatz sample.

### The open points, as they were settled

- **Live source:** `transport.rest`, in the savers too (the owner's decision). The status line and the setting both say it is unofficial; when it does not answer or lists nothing for the platform, the sign simulates. An answer is shown for two minutes at most.
- **Which design:** until 2024 only (the owner's decision). The present one (`1'`, symbols) is not built.
- **The labels' typeface:** Source Sans 3 Semibold and Semibold Italic (Adobe; SIL Open Font License 1.1), drawn once into pictures by `tools/make-labels.mjs`.
- **The timetable's week:** the first whole week of the feed, 15 to 20 December 2026. A week in mid-2027, tried first, lacked parts of lines.
- **U6:** its northern end is shut for works in that timetable, so the sign has it to Kurt-Schumacher-Platz.
- **The clock's side:** left by default.

### Not built, and why

- **A train's second line** (`Kurzzug hält vorn`): the GTFS does not say which trains are short. The large display's train therefore has one line, and the thin face is used only by running texts.
- **The wheelchair symbol**, and `Bitte nicht einsteigen`.
- **The present design** of 2024.
- **Milestone 11:** the concourse display with its arrows, and the daylight display's face.
- **Still unknown:** what the display shows with no trains (an empty matrix here); whether the clock's minute hand steps or creeps (it steps); the running text's exact letters (the common 5 × 7 face, its strokes doubled on the small display).

### Checked

- **Tests:** 105 pass, Berlin's among them (`tests/berlin.test.mjs`): the sampled row, the layout of both sizes, the blink, the running text's timing, the clock's hands in winter and summer and over midnight, the timetable's first and last trains, the feed's reading.
- **Three renderers:** `tools/compare-renderers.mjs` draws `berlin` and `berlin-large` with the page, the Mac saver and the Windows renderer, and they agree; the Moscow and New York frames are unchanged to the byte.
- **Live:** the page's rows against the service's answer at the same moment at Alexanderplatz (U5), Mehringdamm (U7) and Zoologischer Garten (U2); the Mac saver in its sandbox and the Windows saver's own code each fetched real departures.
- **Windows:** the shell test has Berlin rounds: the dialog (platforms follow the station, a typed text), the full screen against the renderer's picture, the clock a minute later, and live departures served by the test. Run on a Windows runner from this branch, all passed: the full screen differed from the renderer's picture by 0.00 per channel, with and without live departures; a minute later only the clock's hands had changed; and the saver's own code fetched real departures for Alexanderplatz (14,904 bytes, taken by the sign).
