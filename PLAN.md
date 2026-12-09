# Plan: Moscow Metro countdown sign as a web page

Goal: a web page that reproduces the platform countdown board ("табло обратного отсчёта") used on the Bolshaya Koltsevaya Line — same LED grid, glyphs, layout, timing and housing as in the photos and video in this folder.

## 1. What the sign is (from the references)

Reference material: 4 photos + 1 video in `reference/moscow/` (ЦСКА and Мнёвники directions, 3 Dec 2026), plus 19 downloaded photos in `reference/moscow/web/` (7 of them also as full-resolution originals) (sources and licences in `reference/moscow/SOURCES.md`) and crops in `reference/moscow/analysis/` and `reference/moscow/video-frames/`.

### Screen content

| Row | Russian screen | English screen | Notes |
|---|---|---|---|
| 1, left | `Направление` | `Destination` | small regular label |
| 1, right | `03.12.2026 22:11` | same | `dd.MM.yyyy HH:mm`, right-aligned, no seconds |
| 2 | line badge + `ЦСКА` | line badge + `CSKA` | badge is a filled teal circle with the line number `11` |
| 3 | `Поезд прибывает через` | `Train arrives in` | small bold label |
| 4 | `00`**мин** `09`**сек** | `00`**min** `05`**sec** | huge two-digit minutes and seconds, unit words baseline-aligned to the digit bottoms |

### Behaviour (measured from the video and photo timestamps)

- Seconds tick down once per second; both fields are always two digits with a leading zero.
- Language alternates RU ↔ EN as a hard cut, with no animation, on a second boundary. Each language stays for roughly 6 s. The timestamps bound it to 5.6–8.2 s; 6 s is my pick within that range.
- When the countdown reaches zero the digits and units disappear and only rows 1–3 stay lit (`reference/moscow/IMG_20261203_221136059_HDR.jpg`). About 10 s later a new countdown appears for the next train (`02 min 48 sec` at 22:11:42, which implies a headway of about 3 min).
- Text is white. The lilac and cyan tints in the video are camera artefacts: the colour changes within two seconds of the same clip, and every other photo shows white.

### LED grid (measured on the frontal Kashirskaya photo, 3.65 photo px per LED both ways)

- Lit content spans about **241 × 86 LEDs**, square pitch. The panel is most likely **256 × 96** (standard 64 × 32 modules, 4 × 3). The margins around the content are an inference, not a measurement, so the grid size stays a config constant.
- Approximate layout in LED units, origin at the top-left lit pixel:

| Element | Columns | Rows | Glyph size |
|---|---|---|---|
| `Направление` label | 0–66 | 0–8 | 5 × 7 regular, 6 px advance |
| Date and time | 157–240 | 0–8 | 5 × 7 digits, narrow `.` and `:` |
| Line badge | 1–21 | 10–30 | 21 px circle |
| Station name | from 25 | 11–27 | about 14 px cap height, 2 px strokes |
| `Поезд прибывает через` | 1–125 | 32–40 | 5 × 7 bold, 6 px advance |
| Minutes digits | 1–32, 35–66 | 42–85 | 31 × 44, about 8 px stroke, chamfered corners |
| `мин` | 69–97 | 72–84 | about 12 px tall, bold |
| Seconds digits | 106–136, 139–170 | 42–85 | same as minutes |
| `сек` | 173–199 | 72–84 | same as `мин` |

These carry about ±1 LED of error from bloom in the photo; milestone 1 replaces them with exact values.

### Variants seen in the downloaded photos (not on your sign)

- A row of green segments under the digits, the first one slanted like a train nose: 8 segments at Нагатинский Затон (Jan 2024), also at Печатники (May 2023). It looks like a per-car indicator; I did not find a source that says what it means.
- The Печатники 2023 firmware uses larger digits (about 44 LEDs wide) and a smaller label font.
- Per the Department of Transport, stations on the fork section show two trains at once (main circle and the Деловой центр branch). I found no photo of that layout.

### Housing

Black glossy glass front with large rounded corners, content inset about 7% from each side, two small grey pictograms (Moscow Transport and metro "M") centred under the screen, dark metal frame behind, hung from a bracket. A faint horizontal seam between LED modules is visible across the big digits in close-ups.

## 2. Approach

**Render a real framebuffer, then draw LEDs.** All content is drawn into a 256 × 96 array of palette indices using hand-made bitmap fonts. A separate pass draws that array to a `<canvas>` as round LED dots. This is the only approach that gets the pixel-level look right; styled web fonts or a CSS dot mask will not match the glyph shapes.

- **Stack:** plain HTML, CSS and ES modules, no framework and no build step. The page is one canvas plus a CSS housing, and the logic is a few hundred lines.
- **LED pass:** Canvas 2D. Pre-render one dot sprite per palette colour (lit core plus soft halo) and one unlit dot, then stamp 24,576 dots. The framebuffer only changes once per second, so redraw only on change. Add a blurred copy of the canvas on top with `mix-blend-mode: screen` for bloom.
- **Fonts:** five bitmap sets stored as text art in JS modules: 5 × 7 regular, 5 × 7 bold, the 14 px station-name font, the 31 × 44 digits, and the unit words. Each needs Cyrillic, Latin, digits and basic punctuation, except the big digits (10 glyphs) and unit words (`мин`, `сек`, `min`, `sec`).
- **Data:** simulated. A small state machine drives it: `COUNTDOWN → ARRIVED (digits hidden, about 10 s) → COUNTDOWN` with a configurable headway (default 3 min, slight random jitter). The clock uses the `Europe/Moscow` time zone. No official public arrivals feed was found. The metro's own app backend has an undocumented per-station endpoint (`prodapp.mosmetro.ru/api/stations/v2/{id}/wagons`: seconds to arrival and per-car load), first known from a third-party project; it only answers from Russian networks, and a browser page needs a proxy to use it.
- **Colours:** text `#F2F6FF` (cool white), badge about `#2FB5D2`, unlit LED about `#0B0B0D` on a `#050506` panel. Offer an optional "camera" tint for the lilac look in your video, off by default.

## 3. File layout

```
index.html            page shell, housing markup
styles.css            housing, glass, reflections, scaling
src/main.js           wiring, URL config, render loop
src/framebuffer.js    256×96 buffer, blit glyph, fill, circle
src/led-renderer.js   framebuffer → canvas dots + bloom
src/fonts/*.js        bitmap fonts as text art
src/screens.js        countdown and arrived layouts, RU/EN strings
src/sim.js            headway/countdown state machine, clock
tools/sample-grid.py  samples a reference photo on the LED grid → text art
reference/moscow/     photos, crops, sources (already here)
```

## 4. Milestones

1. **Calibrate and capture glyphs.** Write `tools/sample-grid.py`: given a photo crop, grid origin and pitch, sample each LED centre and print text art. Run it on `reference/moscow/web/commons/full/Kashirskaya_eastern_hall_04.03.2023_.jpg` (3.65 px per LED, nearly frontal) to get exact positions and the glyphs present there, and on the Печатники close-up for stroke detail. Fix the exact margins and confirm 256 × 96.
2. **Framebuffer and LED renderer.** Draw a test pattern, then one hard-coded screen. Check dot size, gap and bloom against `reference/moscow/analysis/kashirskaya_frontal_crop_3.65px-per-led.jpg` side by side.
3. **Fonts.** Big digits first (all ten), then the two 5 × 7 sets, then the station-name font. Glyphs not present in any photo are drawn to match the ones that are.
4. **Screens and layout.** RU and EN countdown screens and the arrived screen, using the table above. Long station names: check whether they fit beside the date (e.g. `Нижегородская`, `Проспект Вернадского`) and shrink the tracking or truncate.
5. **Simulation.** Countdown, arrived state, new countdown, language toggle every 6 s on a second boundary, live Moscow date and time.
6. **Housing and realism.** CSS glass front, rounded corners, pictograms as simple inline SVG, bracket, soft reflection overlay, optional module seam and optional camera tint.
7. **Config and polish.** URL parameters (`?name=ЦСКА&name_en=CSKA&line=11&color=2FB5D2&headway=180&lang=ru,en`), scale-to-fit with integer LED pitch, fullscreen on click, `prefers-reduced-motion` respected (no flicker effects).

Stretch: the green segment row, the two-train fork layout, other lines' badge colours.

## 5. How to verify

- **Pixel check:** dump the framebuffer as text art and diff it against the output of `sample-grid.py` for the Кленовый бульвар `00 мин 01 сек` screen. Target: identical apart from glyphs corrected by hand.
- **Visual check:** screenshot the page at the same crop and compare with your `reference/moscow/IMG_20261203_221142044_HDR.jpg` and the Kashirskaya crop.
- **Timing check:** play the page next to `reference/moscow/VID_20261203_221122379.mp4`; ticks and the RU → EN cut should line up over the 8.5 s clip.

## 6. Open points

- **Panel size.** 256 × 96 is inferred from 241 × 86 of lit content. Milestone 1 settles it.
- **Language interval.** 6 s is within the measured 5.6–8.2 s range; a longer video would pin it down.
- **Station-name font.** Only the letters in ЦСКА, CSKA, Мнёвники, Текстильщики, Кленовый бульвар, Варшавская, Pechatniki and Lefortovo are visible in the references. The rest of the alphabet has to be designed to match.
- **Missing source.** The mos.ru and mosmetro.ru articles could not be downloaded from this machine (untrusted TLS certificate chain). The Telegram post carries the same announcement and photos.

## 7. Status

Milestones 1–7 are implemented; see `README.md` for how to run and check it. Differences from the plan as written:

- **Grid sampling** recovered exact geometry for the big digits and the positions of every element, but not LED-exact small glyphs: the frontal photo is too coarse and slightly keystoned. Small fonts are drawn to the measured size, weight and spacing instead.
- **Station-name font** is defined as centre-line strokes rasterised with a 2 × 2 pen rather than as text art; that reproduced the sampled letters and kept the other hundred-odd glyphs consistent.
- **Big digits** are generated from shared parts (ring, bars, hooks, diagonals) rather than drawn one by one.
- **Pixel check** is a per-region overlap score (`tools/compare-grid.py`), not an exact diff, for the same reason as the first point.
- **Content measures 242 × 85 LEDs** (the plan's table said 241 × 86); the unit words sit one row above the digits' last row.
- **Timing check** against the video was done on the logic (tests) and on stills, not by playing the two side by side.
- Stretch items (green segment row, fork-station layout, other lines' presets) are not built; badge text and colour are already configurable.

Added after the first build, at the user's request:

- **Arrival screen.** The real sign shows no arrival message, so one was designed for this page: "Поезд прибыл" / "Train arrived" at double size over an animated train strip. `?arrival=blank` keeps the real behaviour.
- **Station chooser.** A hidden button over the pictograms opens a searchable list of all 309 stations on 18 lines; the choice sets the destination, badge number and badge colour.
- **Live mode.** `server.mjs` serves the page and proxies the metro app's car-load feed; `?live=1` shows the real loads of the train last reported for the sign's platform and simulates everything else. Studied from a server in Russia on 2026-12-08: the feed numbers stations its own way (decoded for 241 stations in `feed-numbers.json`), its "arrival time" is not one, and its trains can be long gone, so it cannot give arrival times (README, "What the real feed gives").
- **Phones.** The sign is sized from the measured viewport (it used to overflow on phones), respects safe areas, has touch-sized controls, installs as a full-screen home-screen app, keeps the screen awake and remembers the chosen station. On an upright touch screen the sign is laid on its side to fill the screen; the dots and glow are drawn the same way on every screen.
- **macOS screen saver.** `saver/` builds a native `.saver` that runs the shared JavaScript in JavaScriptCore and draws with Core Graphics, with an options sheet for the station. Checked by rendering frames from the built bundle, not under the system's screen saver host.
- **Windows screen saver.** `windows/` builds a small `.scr` that needs the .NET 11 Desktop Runtime on the PC: the shared JavaScript in Jint, a software renderer, and a Windows Forms shell. The logic and renderer were run on a Mac; the Windows shell compiles but has never been executed.
- **Car-load row, settings, offline.** The page and both savers show a car-load row under the countdown (simulated, or from the live feed). The chooser and both savers' option dialogs set the headway, languages, arrival message and car row; the savers can have a station per display. A service worker lets the page load offline.
- **Service hours, time of day, brightness.** Simulated trains run between the metro's first and last trains for the platform (`src/hours.js`) and as far apart as is usual at each hour; between the last and the first train the sign shows when the first is due. A brightness setting dims the lit LEDs. All three are in the page and both savers. The Mac saver gets a Finder icon when installed with `saver/build.sh --install`.
- **Renderer comparison and release rules.** CI renders the same frames from the page and both savers and fails if they differ beyond small limits; releases are made only when the savers' inputs change.

What came next was planned separately: `PLAN-cities.md` covers the New York subway countdown sign and the changes that let other cities follow, both now built. The file layout in section 3 is from before that: the Moscow sign now lives in `src/signs/moscow-bkl/`.
