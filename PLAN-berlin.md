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
- **A clock:** many displays have an analogue clock in a module of their own at one end; many have none.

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
| An analogue clock | A module beside many displays | A `clock` part in the housing, drawn by each renderer, which must then redraw the housing every minute. Left to the end: many displays have none |
| Two sizes of matrix | 192 × 28 and 192 × 56 | Nothing new: a setting may change the panel's size (New York's board does) |

## 4. Milestones

**1. Calibrate.** Sample `Friedrichsfelde…` on its grid (`tools/sample-grid.py`; every LED shows, so it should need no reading by eye) for the 10-tall face and the running text's; `DAISY_Umsteigeanzeiger.JPG` for more letters of the 10-tall face (`R a t h u s S p n d w i 7 8 m`); `Amrumer_Straße…` for the 16-tall figures. Count the large display's matrix. Time the running text on the video frame by frame.

**2. Fonts.** The 10-tall face for ASCII and `ä ö ü ß`; the line numbers `U1` to `U9` in both sizes; the thin 7-tall face; the running text's face; the wheelchair and the arrows. Letters no photo shows are drawn to match.

**3. Screens, small display.** One train and a running text; two trains; the blinking destination and blank time as a train comes in; `Bitte nicht einsteigen`. The time in both wordings (`in 1 min`, `1'`) as a setting.

**4. Stations and simulated trains.** `tools/build-berlin.mjs GTFS_FOLDER` writes the nine lines, their stations and platforms and each platform's services; the shared simulator runs on them; Berlin time by arithmetic; the night closure and the weekend nights.

**5. Housing.** The black box and its window; the printed labels as pictures, in all three renderers; `Gleis` and its number following the platform.

**6. The large display.** 192 × 56: the tall line number, the second line under a train (`Kurzzug hält …` for a train shorter than the platform, if the timetable says which those are; otherwise left out), the running text in the lower place.

**7. Running text.** What it says is the owner's choice: nothing by default, or a text typed into a setting. BVG's own notices are not copied.

**8. Live departures** on the page, if section 6 decides for them: `/stops/{id}/departures` every 30 seconds, filtered to the platform; the status line names the source and says it is unofficial.

**9. Screen savers and checks.** Both dialogs, the renderer comparison, a Berlin round in the Windows shell test, README with the attribution.

**10. Then:** the analogue clock; the concourse display with its arrows; the daylight display's face.

## 5. How to verify

- **Pixel check:** the framebuffer for the Friedrichsfelde screen against the photo sampled on its grid. With every LED visible this should be near exact.
- **Timing check:** the blink and the running text's speed against the video's frames.
- **Data check:** simulated intervals against the GTFS for three platforms at three hours; if live is built, the sign's rows against `transport.rest`'s answer at the same moment.
- **No regression:** Moscow, New York and London frames from all three renderers unchanged; all tests pass.
- **Savers:** frames from the built bundles; the Windows saver driven on a Windows runner.

## 6. Open points

- **Live source** — the owner's decision: `transport.rest` on the page only (recommended), in the savers too, or no live data for Berlin until there is an official keyless source.
- **Which design:** the display as it read until 2024 (`in 1 min`) or as it reads now (`1'`, symbols). Both are photographed; the plan builds both and defaults to the present one.
- **The labels' typeface:** BVG's own cannot be used. A free humanist sans (to be chosen) drawn once into pictures.
- **What the display shows with no trains:** not found. Until it is, an empty matrix.
- **The running text's content:** see milestone 7.
- **Short trains:** whether the GTFS says which trains are short, and where they stop, has not been checked.
- **The large display's exact matrix** and where its rows start: milestone 1.
