# Plan: the London Underground platform indicator

Goal: a third sign beside Moscow and New York — the amber dot-matrix "next train" indicator that hangs over Underground platforms — on the page and in both screen savers.

Researched on 9 December 2026. Reference photos are in `reference/london/` (sources and licences in `reference/london/SOURCES.md`). `PLAN-cities.md` made signs into modules; this plan is what one more module takes. **It is built: see [Status](#7-status)**, which also says where the first measurements below turned out wrong (they are corrected in place).

## 1. What the sign is

Dot-matrix indicators replaced the Underground's illuminated "first train / second train" boxes from the 1980s on (a search summary of a London Underground Railway Society article puts the first at Euston in January 1983; I have not read the article). The photos show several kinds in service, which differ in letter size and in how many rows they have:

| Kind | Seen at | Rows | Letters | In the references |
|---|---|---|---|---|
| **Three rows and a clock, tall letters** | Mile End, 2015 | 3 trains, clock under them | 6 LEDs wide, 9 tall | `MileEnd-subsurface-PID…` |
| Three rows and a clock, 5 × 7 letters | Northwood, 2019 | 3 trains, clock | 5 × 7, rows 8 apart | `Northwood-SBnd-Pid…` |
| Two rows and a clock | Camden Town (Northern line), 2014 | 2 trains, clock | the Mile End letters, rows 12 apart, on a yellowish panel | `NorthernLine-PID…` |
| Central line, two colours | Central line, 2004 and 2015 | next train, the one after or the line's name, a green message line, the time | orange and green | `CentralLine-PID…`, `GantsHill-Train-Describer…` |
| Three rows, separate clock | King's Cross St Pancras, 2026 | 3 trains | — | `Train_indicator_-_King_s_Cross…` |

**The one to build first is the Mile End kind.** Its photo is frontal and sharp enough to see every LED (10.75 photo pixels per LED), so its letters can be copied rather than guessed, and three numbered rows with a clock is the layout most people know. The others are variants of the same module: the same content with other letters or one row fewer.

### Screen content

```
1 Check Front Of Train                    1 min
2 Check Front Of Train                    2 mins
3 Hammersmith via King's Cross            4 mins
                  10:31:31
```

- **Each row is a train:** its place in the queue, where it is going (with `via …` where a line has two routes), and the time, right-aligned, as `1 min` or `4 mins`.
- **`Check Front Of Train`** stands in where the system does not know a train's destination.
- **Destinations carry notes** on some lines: `Aldgate (All)`, `Uxbridge (All stations)`, `Amersham (Semi-fast)` on the Metropolitan.
- **The clock** sits under the rows in the middle, in a window of its own: hours, minutes and seconds in heavier digits than the text (2-LED uprights), with gaps where colons would be (the photo caught them dark; Northwood's and Camden Town's clocks have theirs lit).
- **One colour:** amber. (The Central line's indicators add green; they are not the first target.)
- **Numbers can skip:** King's Cross shows trains 1, 2 and 4, so the third row does not always hold the third train. Whether it takes turns, as New York's second row does, cannot be told from a still.

### Behaviour

Established from the photos: minutes only; `min` for one; the clock counts seconds; and a train about to arrive has no time (Camden Town: the first row's time is blank, the second says `1 min`).

**Not established:** whether the last row takes turns among later trains and how fast; what else is shown as a train comes in (from memory, `*** STAND BACK - TRAIN APPROACHING ***`, but no reference here shows it); scrolling service messages; what the sign shows when the station is closed. A minute of video would settle the first two; none openly licensed was found (see Status). So: three trains in order, a blank time on arrival, and the clock alone when there are no trains.

### LED grid

Measured on `MileEnd-subsurface-PID-P1340418_(48456564461).jpg` at full resolution (10.75 photo pixels per LED at its left, fewer to the right: the photo is not quite square to the sign):

| What | LEDs |
|---|---|
| Capital letter, figure | **6 wide, 9 tall** (`T` is 7 wide; the first count, 5 wide, was wrong) |
| Small letters | on a line one row above the capitals' feet: x-height 6, ascenders 8, tails 2 below |
| One row of text to the next | **11** |
| Space between words | 4 columns, and 1 between letters |
| Columns | **256**: the uprights of 31 letters fitted with a projective map (worst miss 1.3 photo pixels), which puts the last lit column at 255 |
| Rows | **32**: three rows of text and a tail's two rows |
| Row layout | number in columns 0–5, destination from column 9, minutes ending at column 228, `min` from column 235 |
| Clock | figures 7 wide and 8 tall, two columns apart, six between the pairs; 60 columns, directly under row 32, in the middle (columns 98–157) |

The clock's rows continue the matrix's own grid, so the sign is one matrix of 256 × 40 with LEDs in two windows: all of the first 32 rows, and columns 96–159 of the last 8.

### Housing

At Mile End, a pale grey metal box with a black window for the three rows and a smaller window under its middle for the clock; elsewhere (Northwood, Camden Town) the box is black. Hung from the ceiling or a wall bracket. One start-up photo (`FinchleyRd-NBndMet-Pid…`) shows the unit's own details on screen: an address, "IP Addr = DISABLED" and software versions beginning `VID-32`.

## 2. Data

Transport for London's Unified API has live predictions, and — checked today from this machine — a browser can read them directly:

- **`https://api.tfl.gov.uk/StopPoint/{station}/Arrivals`** answers without a key, with `Access-Control-Allow-Origin: *`. Each prediction has the line, the platform (`Eastbound - Platform 2`), `towards` (`Hainault via Newbury Park`: the sign's own wording), seconds to the station, and where the train is now (`Between Lancaster Gate and Marble Arch`). Oxford Circus, three lines, was 40 KB; `/Line/{line}/Arrivals/{station}` for one line and direction was 5 KB.
- **Stations and branches:** `/Line/Mode/tube` lists the 11 lines, and `/Line/{line}/Route/Sequence/{direction}` each line's stations in order with its branches (52 stations and ten branch pieces on the Northern line).
- **Timetables:** `/Line/{line}/Timetable/{from}/to/{to}` lists every scheduled departure from a station by kind of day (Monday to Thursday, Friday, Saturday, Sunday), with first and last trains: 323 KB for one station and direction. That is enough to simulate each platform's trains at the right intervals, and to close the sign at night as the Underground does (and keep it open on Night Tube nights).

**Terms.** TfL's licence for this data (read as archived on 24 May 2024; the live page could not be fetched) is based on the Open Government Licence and is short:

- Free to copy, publish, adapt and use, commercially or not.
- Say **"Powered by TfL Open Data"**, and that the data "Contains OS data © Crown copyright and database rights 2016" and Geomni UK Map data.
- No more than 500 calls a minute per feed.
- Nothing that suggests official status or TfL's endorsement.
- Nothing in it requires a server in between, so the page can ask TfL directly, as it asks the MTA now.

TfL's branding guidance for open data users (archived 11 February 2026) is "use our data, not our brand": no roundel, no New Johnston typeface, no TfL trademarks in an app's name, nothing called "official". The words "London Underground" and "Tube" may be used to label the service. A dot-matrix sign has neither a roundel nor Johnston, so the sign itself is clear of this; the tab icon must not be a roundel.

## 3. What it takes in the code

The work `PLAN-cities.md` did means London is mostly one new folder:

```
src/signs/london-tube/
  index.js      the module: panel, housing, settings, lines and stations, a sign made from them
  screens.js    the rows and the clock, for each kind of indicator
  fonts/        the 6 × 9 face sampled from Mile End; Northwood's 5 × 7; the clock's digits
  stations.js   lines → stations, each direction named ┐ generated by tools/build-london.mjs
  schedule.js   each platform's services by 3 hours    ┘ from the TfL API
  sim.js        trains from those figures
  feed.js       reads TfL's arrivals (the page and the savers)
  live.js       live arrivals (the page only)
  names.js      station names as the indicators have them
```

plus one line in `src/signs/index.js`, one in the page's table of live-data loaders, the new sign in `tools/compare-renderers.mjs`, and tests. The page's chooser, the settings panel, both savers' dialogs and all three housing renderers need no change for a sign of this shape.

Four things the current shape does not quite cover:

| Need | Why | Change |
|---|---|---|
| A direction whose name depends on the line | Northbound and southbound on the Northern line, eastbound and westbound on the Central, and the Circle line's own | Let a sign's `options` depend on the chosen line, and have the page and both dialogs rebuild them when the line changes. The one change to the shared interface |
| London time | British Summer Time, from the last Sunday of March to the last Sunday of October | A third zone in `src/core/clock.js`, by arithmetic like the other two |
| A simulator shared with New York | Both are "several services per platform, each with its own interval" | Move `ArrivalSim` from `nyc-irt/` to `src/core/` and give it each sign's own table, rather than copy it |
| Closing at night | New York never closes; Moscow closes but has one train at a time | First and last trains per platform in the schedule table, and the simulator stops between them |

## 4. Milestones

**1. Calibrate.** Sample `MileEnd…` on its grid with `tools/sample-grid.py` for the letters in it (`C h e c k F r o n t O f T a i H m s v K g ' 1 2 3 4`) and the clock's digits, and fix the margins. A first try was too blurred by the LEDs' glare to use as it came; it needs a tighter threshold or reading by eye, as New York did. Outcome: the panel's exact size and text art for every glyph the photos show.

**2. Font.** The 5 × 9 face for ASCII, and the clock's digits. Letters no photo shows are drawn to match.

**3. Screens.** Three rows and the clock; `Check Front Of Train`; the clock alone when there are no trains. Destinations as TfL words them (`towards`), shortened to fit where they must be.

**4. Stations and simulated trains.** `tools/build-london.mjs` asks the TfL API, slowly, for every line's stations and each platform's timetable, and boils them down to a list of lines, stations and platforms and a table of services with their intervals by hour and their first and last trains. The shared simulator runs on it; London time by arithmetic.

**5. Live arrivals.** `live.js` asks `/Line/{line}/Arrivals/{station}` every 30 seconds and hands the sign its platform's trains, as New York's does; off by default, a setting in the chooser. The status line carries "Powered by TfL Open Data".

**6. Housing.** The box with its two windows, from the housing description (which so far has one window: a second is a small addition to all three renderers); one amber, and the LED look to match the photos.

**7. Screen savers and checks.** The sign appears in both dialogs by itself once it is on the list. Add it to the renderer comparison and a London round to the Windows shell test. README: the sign, its settings, the attribution.

**8. Then, cheaply:** the Northwood 5 × 7 letters and the Northern line's two-row layout as settings; the Central line's two-colour indicator after those.

## 5. How to verify

- **Pixel check:** the framebuffer as text art against the grid sample of the Mile End photo, row for row.
- **Live check:** the page's rows against TfL's own arrivals for the same platform at the same moment, at three stations on different lines.
- **No regression:** the Moscow and New York frames from all three renderers unchanged; all tests pass.
- **Savers:** frames rendered from the built bundles; the Windows saver driven on a Windows runner.

## 6. Open points

- **Behaviour:** whether the last row takes turns, and what the sign shows as a train arrives beyond a blank time — still needs video; none was found.
- **The live licence page:** read in a browser on 10 December 2026; it says what the archive copy said. It may change without notice.
- **Which platforms to offer:** one line's trains one way from a station. A platform shared by several lines is not yet one sign.
- **Scrolling messages** on the Central line's green row, and elsewhere: not built.

## 7. Status

Built on 9 and 10 December 2026, on the `london` branch. All eight milestones:

| Milestone | What was done |
|---|---|
| 1. Calibrate | The Mile End photo read LED by LED. It corrected this plan: capitals are 6 × 9, not 5 × 9, and the matrix is 256 × 32 with the clock in the same grid under it, not 248 × 33 with a separate clock. The framebuffer for the photographed screen, sampled against the photo on its grid, overlaps 91% with a plain threshold; the misses are dim LEDs |
| 2. Font | `fonts/text.js`: 26 glyphs copied from the photo, the rest of ASCII drawn to match; the clock's ten figures |
| 3. Screens | Three rows and the clock; `Check Front Of Train`; the clock alone with no trains; destinations as TfL words them, cut short of the time if too long |
| 4. Stations and simulated trains | `tools/build-london.mjs` made 791 requests, a second apart, and wrote 384 stations on 11 lines, 731 platforms and 72 destinations. The shared simulator (`src/core/arrival-sim.js`, which New York now uses too) runs on them; London time by arithmetic, checked against the system's zone data over three years |
| 5. Live arrivals | `/Line/{line}/Arrivals/{station}` every 30 seconds, from the page and from both savers; the credit TfL asks for is in the chooser and in both dialogs. Checked against TfL's own answer at Oxford Circus (Central), Camden Town (Northern) and Waterloo (Jubilee) |
| 6. Housing | A painted face and a list of windows in the housing's description, drawn by the page, Core Graphics and the Windows renderer: 18 comparisons of London frames between them, the largest difference 1.03 per channel (limit 6) |
| 7. Screen savers and checks | Both dialogs show London from the list; the Windows shell test has a London round (dialog, full screen, live arrivals); CI fetches TfL's real arrivals with the saver's own code; the Mac sandbox test takes a sign; README |
| 8. Then, cheaply | Northwood's 5 × 7 letters, the Northern line's two rows and the Central line's orange and green are the `kind` setting |

The four shared changes of section 3 were made as planned: `optionsFor(line)` words a sign's settings for a line, and the page and both dialogs follow it; `Europe/London` in `clock.js`; the simulator in `src/core/`; and the simulator stops between a platform's last and first trains.

**What turned up on the way:**

- **Camden Town's letters** are Mile End's, not a larger face: the two-row indicator differs only in its rows (12 apart, from column 14).
- **TfL's timetables for the Piccadilly line** cover Tuesday to Thursday only, so its Fridays and weekends use the weekday's figures.
- **TfL's arrivals are of trains coming to a station.** At a terminus they list only trains ending there, and sometimes a platform with trains running has none. Trains ending at the station are left out; with none left, the sign simulates and says so.
- **Some predictions carry no direction;** they are told by their platform's name ("Eastbound - Platform 2").
- **The Central line's indicator** could not be copied LED by LED from its two oblique photos; its letters are assembled from the other two faces.

**Checks at the end:** 91 tests; 45 renderer comparisons (Moscow, New York and its board, London and its Central line kind, three scenes each, three pairs of renderers); the 27 Moscow and New York frames byte-identical to those drawn before this work; the Mac saver fetched TfL's real arrivals inside the screen saver sandbox, and could not without the network entitlement. On a Windows runner the packaged saver passed every check of the shell test: the London dialog worded its direction for the Central line and again for the Northern line and showed TfL's credit, and the full-screen pictures, simulated and with live arrivals, were 0.00 per channel from the renderer's; the saver's own code also fetched TfL's real arrivals there.

**Not done:** the saver was not run under macOS's own screen saver host; nothing was watched on a real PC; no video of an indicator was found, so its behaviour as a train arrives is the one photographed moment.
