# Plan: the London Underground platform indicator

Goal: a third sign beside Moscow and New York — the amber dot-matrix "next train" indicator that hangs over Underground platforms — on the page and in both screen savers.

Researched on 9 December 2026. Reference photos are in `reference/london/` (sources and licences in `reference/london/SOURCES.md`). Nothing here is built yet. `PLAN-cities.md` made signs into modules; this plan is what one more module takes.

## 1. What the sign is

Dot-matrix indicators replaced the Underground's illuminated "first train / second train" boxes from the 1980s on (a search summary of a London Underground Railway Society article puts the first at Euston in January 1983; I have not read the article). The photos show several kinds in service, which differ in letter size and in how many rows they have:

| Kind | Seen at | Rows | Letters | In the references |
|---|---|---|---|---|
| **Three rows and a clock, tall letters** | Mile End, 2015 | 3 trains, clock under them | 5 LEDs wide, 9 tall | `MileEnd-subsurface-PID…` |
| Three rows and a clock, 5 × 7 letters | Northwood, 2019 | 3 trains, clock | 5 × 7, descenders 2 below | `Northwood-SBnd-Pid…` |
| Two rows and a clock | Camden Town (Northern line), 2014 | 2 trains, clock | larger, about 7 × 9, on a yellowish panel | `NorthernLine-PID…` |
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
- **The clock** sits under the rows in the middle, in a window of its own: hours, minutes and seconds in heavier digits than the text (2-LED strokes), with gaps where colons would be (they may blink; the photo caught them dark).
- **One colour:** amber. (The Central line's indicators add green; they are not the first target.)
- **Numbers can skip:** King's Cross shows trains 1, 2 and 4, so the third row does not always hold the third train. Whether it takes turns, as New York's second row does, cannot be told from a still.

### Behaviour

Established from the photos: minutes only; `min` for one; the clock counts seconds.

**Not established:** whether the last row takes turns among later trains and how fast; what is shown as a train comes in (from memory, `*** STAND BACK - TRAIN APPROACHING ***`, but no reference here shows it); scrolling service messages; what the sign shows when the station is closed. A minute of video would settle the first two. Until then: three trains in order, nothing special on arrival, and the clock alone when there are no trains.

### LED grid (first measurements)

Measured on `MileEnd-subsurface-PID-P1340418_(48456564461).jpg` at full resolution:

| What | LEDs |
|---|---|
| Capital letter | 5 wide, **9 tall** (counted along the stem of an `H` and the bar of an `F`) |
| One row of text to the next | **11** (9 for the capitals, 2 for descenders, no dark row between) |
| Three rows | 33 rows |
| First lit column to last | about **245** |
| Letter to letter | 1 dark column, by eye |
| Clock | digits about 8 tall, in a window about 61 wide under the middle of the rows |

The panel is therefore about 248 × 33 for the trains, with the clock in a smaller window below. These are from peaks counted on one photo; milestone 1 samples the whole sign on its grid and fixes the margins.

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
  screens.js    the three rows and the clock
  fonts/        the 5 × 9 face sampled from Mile End; the clock's digits
  stations.js   lines → stations → platforms      ┐ generated by tools/build-london.mjs
  schedule.js   each platform's services by hour  ┘ from the TfL API
  sim.js        trains from those figures
  live.js       live arrivals (the page only)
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

- **Behaviour:** whether the last row takes turns, and what the sign shows as a train arrives — needs video.
- **The panel's margins**, and the clock's exact digits — milestone 1.
- **The live licence page.** The terms were read from a May 2024 archive copy; the page says they may change without notice, so they should be read once in a browser before the sign is published.
- **Which platforms to offer.** Stations where one platform serves several lines (the sub-surface lines through Baker Street to Aldgate) show all of them on one sign; the first version can treat a platform as one line's and add the shared ones later.
- **How many requests the build tool makes.** About 270 stations, two directions and several destinations each, at up to 500 calls a minute allowed; it should still go slowly and keep what it has fetched.
