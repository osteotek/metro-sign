# Moscow Metro countdown sign

**[Open the sign](https://osteotek.github.io/metro-sign/)**

![The sign showing a countdown to the next train towards Народное Ополчение](docs/screenshot.png)

A web page that reproduces the platform countdown board of the Bolshaya Koltsevaya Line: a 256 × 96 LED matrix showing the destination, the date and time, and the minutes and seconds until the next train, alternating between Russian and English.

Everything on the screen is drawn into a framebuffer with bitmap fonts made for this project and then rendered LED by LED on a canvas. Arrivals are simulated by default; an optional live mode takes them from the metro's app API through a small local proxy.

## Run

The page uses ES modules, so it has to be served over HTTP rather than opened as a file:

```sh
node server.mjs
```

Then open <http://127.0.0.1:8137/>. Click the sign for full screen. `server.mjs` needs no packages; it uses built-ins available since Node 18 and was run on Node 26. Any static server (`python3 -m http.server 8137`) also works if you don't want live arrivals.

## Live arrivals

Open <http://127.0.0.1:8137/?live=1>. Every 10 seconds the page asks `server.mjs` for the next train, and the server asks the metro app's API (`prodapp.mosmetro.ru`). The answer only moves the simulated schedule's next arrival, so if the server or the metro API cannot be reached the countdown carries on as a simulation with no visible break, and picks the live times up again when they return. The station chooser shows which of the two is in use, and why.

The sign is taken to hang at the station before the one it points to, in line order: "Направление Народное Ополчение" means the platform at Мнёвники. `&platform=Хорошёвская` puts it at the other neighbour.

### What the real feed gives

The proxy's requests were checked against the real API from a server in Russia on 8 December 2026 (the API did not answer from outside Russia). It responds, accepts the proxy's own User-Agent, and its answers have the shape the proxy expects. But the data is thin and hard to trust:

- **Some lines return nothing.** The Central Circle and lines 15, 16 and 17 gave no trains at all, and the Big Circle Line only at one of its 29 stations. With a station on those lines the sign simply keeps simulating.
- **One train per track**, not a list: the next arrival in each direction.
- **Half the trains cannot be placed.** Each train names the station it is coming from. For about half of them that was not a neighbour of the station asked about, often a station on another line, so the data may not belong to that station at all. The API's arrivals appear to number stations differently from its own station list; that mapping has not been worked out.

So the proxy only uses a train the feed says is arriving from the neighbouring station on the far side of the sign, and drops the rest. In a one-off survey of every platform and direction (582), the feed had trains for 213 and the proxy accepted a time for 57. Even an accepted time is unverified: nothing was compared with a real sign or timetable. Treat live mode as an experiment.

The station chooser's status line says when the sign is simulating because the feed had nothing usable.

Settings: `METRO_API` overrides the base URL and `METRO_UA` the User-Agent. If the certificate is not trusted on your machine, point `NODE_EXTRA_CA_CERTS` at the CA file; checks are never disabled. The request and response formats were first taken from a third-party client ([RailwaysTimetableTelegram](https://github.com/ZhuravlevX/RailwaysTimetableTelegram)); the two functions that depend on them are `resolveStations()` and `pickTrain()` in `server.mjs`.

## Choosing a station

Click the two pictograms under the screen: they are a hidden button that opens a list of every Moscow Metro station, grouped by line (lines 1–17 and the Central Circle; 309 stations). Type to search in Russian or English, then click a station or press Enter for the first match. The sign switches to that station as its destination, with the line's number and colour in the badge, and the choice is written into the address so a reload or bookmark keeps it. The button is also reachable with Tab.

Names too long for the row are abbreviated (for example "Б-р Генерала Карбышева").

The choice is also remembered in the browser, so opening the page without a station in the address comes back to the last one chosen.

The tab's title is the station name and its icon is that line's badge, drawn by the same code as the badge on the sign.

The same dialog has a **Settings** block: the time between trains, the languages on the sign, whether to show the "Поезд прибыл" message while a train is at the platform, and whether to show the car-load row. Changes apply at once and are remembered the same way as the station.

## The car-load row

Under the countdown, a row of segments shows how full each car of the coming train is: green, yellow, orange, red. The sign's newer firmware has this row (it is in photos from other stations; the sign in the source photos does not show it), but it is off by default; switch it on in Settings or with `?cars=1`. The loads are simulated, eight cars per train, unless live mode is on and the metro's feed reports them for that train.

## On a phone

The sign sizes itself to the screen. Held sideways, a phone shows it upright. Held upright, a touch screen shows it lying on its side, filling the screen, so you read it by turning the phone; `?rotate=0` keeps it upright and small instead. When the LEDs are small, as on a phone, the glow around the lit text is drawn wider and stronger so it still shows.

Once it has been opened online the page also loads without a connection: a service worker keeps a copy of its files, and still fetches the current version whenever the network is there.

To use a phone as the sign, add the page to the home screen ("Add to Home Screen" in Safari, "Install app" in Chrome): it then opens full screen without browser bars, and on Android in landscape. On an iPhone that is the only way: Safari there gives pages no full-screen mode, so tapping the sign shows these instructions instead. The page asks the browser to keep the screen on while it is showing; `?awake=0` turns that off. On a small screen the station chooser fills the whole screen, and the hidden button keeps a fingertip-sized tap area.

This was checked in Chrome's phone emulation, not on a physical phone.

## macOS screen saver

A built copy is on the [releases page](https://github.com/osteotek/metro-sign/releases/latest) (`MetroSign-macOS.zip`).

The same sign as a native screen saver. It has no web view (web views inside screen savers go blank on recent macOS): the fonts, layout and train simulation are this project's JavaScript, run in the system's JavaScript engine, and the dots, glow and housing are drawn with Core Graphics.

```sh
saver/build.sh --install
```

That needs Node and Apple's command line tools (`xcode-select --install`), not Xcode. It builds `saver/build/MetroSign.saver` for Apple silicon and Intel and copies it to `~/Library/Screen Savers`. Then pick "Metro Sign" in System Settings → Wallpaper → Screen Saver; its Options button opens the settings: the line and station, for all displays or for one of them; the time between trains; the languages; and whether to show the arrival message and the car-load row. Arrivals are simulated, each display runs its own schedule, and the arrival screen is included.

The bundle is signed ad hoc, which is fine on the Mac that built it. For another Mac, build it there, or copy the bundle and allow it once under System Settings → Privacy & Security.

`saver/render-test.swift` loads the built bundle and renders frames to PNG, which is how the drawing was checked; a frame scores 0.88 structural similarity against the page in Chrome at the same size, the difference being the backdrop and anti-aliasing. The saver was not run under the system's own screen saver host while building it.

## Windows screen saver

A built copy is on the [releases page](https://github.com/osteotek/metro-sign/releases/latest) (`MetroSign-Windows.zip`).

The same sign as a Windows screen saver, built the same way as the Mac one: no web view, the shared JavaScript run in an embedded engine ([Jint](https://github.com/sebastienros/jint)), and the dots, glow and housing drawn by a small software renderer.

```sh
windows/build.sh
```

That needs Node and the .NET SDK (11 was used), and runs on macOS, Linux or Windows. It produces `windows/build/MetroSign.scr`, one 64-bit file of about 3 MB.

**Requirement on the PC: the .NET Desktop Runtime, version 11 or later, x64.** Windows does not include it. Install it once from the [.NET 11 download page](https://dotnet.microsoft.com/download/dotnet/11.0) (under ".NET Desktop Runtime", the x64 installer), or directly: <https://aka.ms/dotnet/11.0/windowsdesktop-runtime-win-x64.exe>. Without it the saver does not start; Windows shows a message offering to download the runtime instead.

Then copy `MetroSign.scr` to the PC, right-click it and choose Install; the Settings button in the Screen Saver dialog opens the same settings as the Mac saver's: the station, for all displays or for one; the time between trains; the languages; the arrival message; and the car-load row. Windows will warn that the file is from an unknown publisher, because it is not signed.

**How it is checked.** It is built on a Mac, and every change is then run on a Windows machine by the release workflow (`windows/MetroSign.ShellTest`), which starts the packaged `MetroSign.scr` each way Windows does:

- **Full screen (`/s`):** the window covers the screen above everything else, and a picture of the screen matches what the renderer draws, pixel for pixel, with nothing stored and with a chosen station. It leaves on a key press and on a mouse movement, and stays for a wobble of a few pixels.
- **Settings (no arguments, and `/c`):** choices made in the dialog are stored on OK, shown the next time it opens, and left alone on Cancel.
- **Preview (`/p`):** the sign is drawn inside another program's window, ignores keys and clicks, and ends when that window closes. (The first run of this check found that the preview never appeared in its box; that is fixed.)

To run the same checks on a PC: `dotnet run --project windows/MetroSign.ShellTest -c Release -- windows\build\MetroSign.scr`. It clears the saver's stored settings for the run and puts them back.

Not covered: installing it and starting it from Windows' own Screen Saver dialog, several displays, displays with scaling above 100%, and long runs. Nobody has watched it on a real PC. If the saver fails it writes the reason to `%TEMP%\MetroSign.log`.

## Releases

Every push to `main` that changes code is checked, and publishes new screen savers as a [release](https://github.com/osteotek/metro-sign/releases) when they have changed (`.github/workflows/release.yml`).

- **Checks, always:** the tests, a build of both savers, and a comparison of the same frames as drawn by the page, the Mac saver and the Windows saver. The three draw the sign with separate code; the comparison fails if they drift apart. (It found the Mac saver's dots sitting one pixel low the first time it ran.) Then the packaged Windows saver is run on Windows, as described above; its pictures of the screen are kept with the run.
- **Release, only when it matters:** once every check has passed, a release follows if something the savers are built from changed since the last one: their sources, the shared modules they bundle, or the build scripts. Changes to the page alone, tests or documentation publish nothing, and pushes that touch only documentation do not run the workflow at all.
- **Version:** the highest `vMAJOR.MINOR` tag with `MINOR` + 1, stamped into both savers. To start a new major version, push a `vN.0` tag yourself and numbering continues from it.
- **Changelog:** the release notes list the commits that changed the savers since the previous release, so commit subjects are what readers see.
- **Skipping:** put `[skip release]` in the message of the last commit of a push to skip the workflow for it.
- **By hand:** the workflow can also be started from the Actions tab.

`tools/package.sh 1.5` builds and zips both locally (macOS only), into `dist/`, and `node tools/compare-renderers.mjs` runs the comparison.

## Options

`headway`, `lang`, `arrival` and `cars` can also be set in the chooser's Settings. All of these work as URL parameters, for example `/?name=Мнёвники&name_en=Mnyovniki&headway=120`.

| Parameter | Default | Meaning |
|---|---|---|
| `name` | `Народное Ополчение` | Destination in Russian |
| `name_en` | `Narodnoye Opolcheniye` | Destination in English |
| `line` | `11` | Text in the line badge |
| `color` | `2FB5D2` | Badge colour, hex without `#` |
| `headway` | `180` | Seconds between trains (each one varies by up to 10%) |
| `dwell` | `8` | Seconds a train stays at the platform |
| `arrival` | `message` | What to show while it does: `message`, or `blank` as on the real sign |
| `cars` | off | `1` shows the car-load row |
| `lang` | `ru,en` | Languages to alternate; `ru` or `en` alone pins one |
| `period` | `6` | Seconds each language stays on screen |
| `tz` | `Europe/Moscow` | Time zone of the clock |
| `tint` | `white` | `camera` gives the lilac cast phone cameras record |
| `seams` | off | `1` draws faint joints between the 64 × 32 LED modules |
| `awake` | on | `0` lets the screen dim and lock as usual |
| `rotate` | auto | `1` always lays the sign on its side, `0` never; by default only on an upright touch screen |
| `live` | off | `1` takes arrival times from the metro API through `server.mjs` |
| `platform` | — | With `live`: the station the sign hangs at (Russian name), if not the default neighbour |
| `fixed` | — | Freeze the countdown: `01:34`, or `none` for the arrival screen |
| `at` | — | Freeze the clock, e.g. `2026-12-03T22:11:00+03:00` |

## Layout

```
index.html, styles.css   page and housing
server.mjs               serves the page and proxies live arrivals
manifest.webmanifest     home-screen app settings; icons/ are drawn by tools/make-icons.mjs
sw.js                    service worker: keeps a copy of the page for use without a connection
src/framebuffer.js       the LED matrix as palette indices
src/led-renderer.js      framebuffer → canvas dots and bloom
src/layout.js            how many pixels each LED gets on a given screen
src/screens.js           where everything goes on the matrix
src/sim.js               train schedule, language alternation, clock
src/view.js              what is on screen at a given instant (shared with the screen saver)
src/live.js              live-arrivals client: polls the proxy, corrects the simulation
src/picker.js            station chooser behind the hidden button
src/line-colors.js       the colour each line's badge is drawn in
src/favicon.js           the tab icon: the line badge as the sign draws it
src/stations.js          lines and stations (generated by tools/build-stations.py)
src/fonts/               small (5×7), bold, name (station names, units, badge), digits
saver/                   macOS screen saver: Swift view, the savers' JS entry point, build script
windows/                 Windows screen saver: core (logic + renderer), the .scr program, a test renderer, a test that runs the .scr on Windows
tests/                   node --test tests/
tools/                   photo sampling, renderer comparison, bundling, icons, release scripts
reference/               where the reference photos came from (the photos themselves stay local)
PLAN.md                  measurements and the plan this was built from
```

## Checking against the photos

```sh
node --test tests/

# Sample the frontal reference photo on its LED grid, then score the page's framebuffer against it.
python3 tools/sample-grid.py reference/web/commons/full/Kashirskaya_eastern_hall_04.03.2023_.jpg \
  --crop 950:380:3180:235 --pitch 3.65 --fit --thr 0.6 --out /tmp/sampled.txt
node tools/dump-screen.mjs > /tmp/rendered.txt
python3 tools/compare-grid.py /tmp/rendered.txt /tmp/sampled.txt
```

`sample-grid.py` needs `ffmpeg` on the path. The reference photos are not in this repository; `reference/web/SOURCES.md` links the Wikimedia Commons originals, including the Каширская photo used above.

## How faithful it is

- **Layout and big digits** follow LED-level measurements of a frontal photo. The digits score 0.89–0.95 overlap with the photo sample; the photo's own blur accounts for most of the rest.
- **Small text** cannot be recovered LED for LED from the photos available (the best one has 3.65 photo pixels per LED and a slight keystone), so those glyphs are drawn to match the size, weight and letter spacing measured there. Expect individual letters to differ from the real firmware font.
- **Station-name font**: only the letters of about eight station names are visible in the references; the rest of both alphabets is designed to match.
- **Panel size** (256 × 96) is inferred from 242 × 85 LEDs of lit content.
- **Timing**: the one-second tick, the hard language cut and the blank digits at arrival come from the video and photo timestamps. The 6-second language period is the middle of the 5.6–8.2 s the timestamps allow.
- **Arrival screen** is invented. The real sign only blanks the digits while a train is at the platform; this page shows "Поезд прибыл" / "Train arrived" in the station-name face at double size, above a strip of eight cars in the line colour that brakes in from the right and pulls away to the left. `?arrival=blank` restores the real behaviour, and the strip stays still when the system asks for reduced motion.

The station list comes from the English Wikipedia page "List of Moscow Metro stations" (CC BY-SA 4.0), read on 8 December 2026; `python3 tools/build-stations.py` refreshes it. Badge colours are the metro's map colours, brightened where too dark to show as lit LEDs; only line 11's colour is taken from photos of the sign. The Central Diameters (D lines) are not included.

- **Car-load row:** its place, size and slanted first segment follow two reference photos of other signs; the four colours and their meaning are my reading of them, and the loads shown are made up unless the live feed supplies them.

Not built: the two-train layout for stations on the fork section, described in the city's announcement but not seen in any photo.

## Licence

[MIT](LICENSE). The station list in `src/stations.js` is derived from Wikipedia and stays under CC BY-SA 4.0.
