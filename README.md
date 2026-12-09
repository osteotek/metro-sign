# Metro signs

**[Open the sign](https://osteotek.github.io/metro-sign/)** · [the New York one](https://osteotek.github.io/metro-sign/?sign=nyc) · [the London one](https://osteotek.github.io/metro-sign/?sign=london) · [the Berlin one](https://osteotek.github.io/metro-sign/?sign=berlin)

![The sign showing a countdown to the next train towards Народное Ополчение](docs/screenshot.png)

Platform signs of metro systems, redrawn LED by LED as a web page and as screen savers for macOS and Windows. Four so far:

- **Moscow Metro**: the countdown board of the Bolshaya Koltsevaya Line, a 256 × 96 LED matrix showing the destination, the date and time, and the minutes and seconds until the next train, alternating between Russian and English.
- **New York City Subway**: the LED countdown clock of the numbered lines, a 176 × 32 matrix with the next trains, their route bullets and the minutes to each; also the four-row board at fare control and the L line's own sign. [More below](#the-new-york-sign).
- **London Underground**: the amber dot-matrix "next train" indicator, a 256 × 32 matrix with three trains and a clock under them, for any station on the eleven lines; also three other indicators of the same make. [More below](#the-london-sign). Powered by TfL Open Data.
- **Berlin U-Bahn**: the orange LED display over the platforms (BVG's DAISY), a 192 × 28 matrix with the next trains and a running text, in its black box with the printed words and an analogue clock beside it; also the taller display of the big stations. [More below](#the-berlin-sign).

Everything on a sign is drawn into a framebuffer with bitmap fonts made for this project and then rendered LED by LED. Trains are simulated from each system's own timetable figures. Live data is a setting, off by default: in New York the MTA's arrival times, in London TfL's and in Berlin departures from an unofficial service, read by the page itself; in Moscow only how full the cars are, through `server.mjs`, because the metro's feed turned out to have no arrival times.

Each sign is one folder under `src/signs/`, and the page and both screen savers know nothing about any one of them, so another city is another folder ([how](#adding-a-sign)).

## Run

The page uses ES modules, so it has to be served over HTTP rather than opened as a file:

```sh
node server.mjs
```

Then open <http://127.0.0.1:8137/> (or <http://127.0.0.1:8137/?sign=nyc> for New York, <http://127.0.0.1:8137/?sign=london> for London, <http://127.0.0.1:8137/?sign=berlin> for Berlin). Click the sign for full screen. `server.mjs` needs no packages; it uses built-ins available since Node 18 and was run on Node 26. Any static server (`python3 -m http.server 8137`) also works; only Moscow's live car loads need `server.mjs`.

To change sign, open the chooser (the hidden button at the middle of the sign's lower edge) and pick it under Settings, or put `?sign=nyc`, `?sign=london`, `?sign=berlin` or `?sign=moscow` in the address. Each sign keeps its own station and settings, and the page remembers which one was open last.

## Live car loads (Moscow)

Set **Car loads** to "From the metro" in the chooser's Settings, or open <http://127.0.0.1:8137/?live=1>. Every 10 seconds the page asks `server.mjs`, and the server asks the metro app's API (`prodapp.mosmetro.ru`), how full the cars were on the train last reported on its way to the sign's platform. Those loads replace the simulated ones in the car-load row, which live mode switches on. The countdown stays simulated: the feed has no arrival times (see below). If the server or the metro API cannot be reached, or the feed has no train for the platform, the row carries on with simulated loads; the station chooser's status line says which is in use, and why.

The sign is taken to hang at the station before the one it points to, in line order: "Направление Народное Ополчение" means the platform at Мнёвники. `&platform=Хорошёвская` puts it at the other neighbour.

### What the real feed gives

The feed (`/stations/v2/{n}/wagons`) was studied from a server in Russia on the evening of 8 December 2026; the API does not answer from outside Russia. About 3,300 requests over an hour, in passes over every number and three watches of a few stations. Three findings:

**1. It numbers stations its own way.** The number in the address and the `prevStation` and `nextStation` in the answer are not the ids of the API's own station list, although the address looks as if they were. Asking with a station-list id returns some other station's trains, which is why an earlier version of this proxy found "trains from stations that are not neighbours" and nothing at all for the Big Circle Line. The feed's numbering is older: 1 to 195 are the stations open in late 2014, line by line, and later stations were added after them in batches, often in alphabetical order of their working names. [`feed-numbers.json`](feed-numbers.json) is that numbering as far as it could be worked out, 241 stations:

| Lines | How sure |
| --- | --- |
| Sokolnicheskaya, Tagansko-Krasnopresnenskaya, Lyublinsko-Dmitrovskaya | Fixed: each run of numbers is joined by the feed to a station opened later at a known end (Тропарёво, Котельники, Бутырская). |
| Big Circle, Solntsevskaya, Nekrasovskaya | Fixed by the shape of the feed's own links: chains of exactly the right lengths, the Nekrasovskaya and Solntsevskaya batches in alphabetical order, and for the Big Circle the old number of Варшавская plus the same alphabetical pattern. |
| Zamoskvoretskaya, Arbatsko-Pokrovskaya, Filyovskaya, Kaluzhsko-Rizhskaya, Serpukhovsko-Timiryazevskaya | Probable: the run is in the same order as the station list's own `ordering`, as on the three lines above. For the Zamoskvoretskaya, Ховрино and Беломорская also sit where that order puts them, and for the Arbatsko-Pokrovskaya the feed's per-station numbers follow the line's very long and short stretches. Nothing ties the ends down directly. Технопарк is missing (never seen). |
| Troitskaya (seven southern stations) | Probable: chains of the right shape, numbered in the order the stations opened. |
| Koltsevaya (76 to 87), Kalininskaya (136 to 143) | Left out. The runs are certain, but not where the ring starts or which end of the Kalininskaya is which. |
| Butovskaya, Rublyovo-Arkhangelskaya, the rest of the Troitskaya, the Central Circle and the Diameters | Left out: the feed never answered for them. |

Every one of the 285 stretches the feed showed between two decoded numbers is a pair of neighbouring stations on one line, and on every line each track runs one way only. `tools/check-feed-numbers.mjs` repeats that check from saved answers.

**2. Its "arrival time" is not a time to arrival.** `arrivalTime` is one number per station the train comes from, identical for both directions (48 of 48 cases in a watch of 17 stations), and it does not count down: it stayed the same for minutes on end. Across seven passes it was 0 in 223 records, at least 50 in 534, and between 1 and 49 in only 2, which a countdown would never do. The proxy ignores it.

**3. Its trains are old.** Each stretch holds the last train the feed heard from there, with nothing to say when. Twenty minutes into the evening peak, 158 of 175 stretches still named the same train; in eleven minutes on 17 consecutive stations of the Sokolnicheskaya line, 6 new trains appeared where about a hundred must have passed; and one set of cars was often listed on two stretches at once. The API's servers answer in turn and hold different trains for the same stretch; the proxy keeps to one train until a new one is named, so the row does not flip between them.

**4. The API has no other method with arrival times.** It publishes a description of itself (`/api/v3/api-docs`, an OpenAPI document): 40 methods, 33 of them for reading. They cover the map (stations, lines, connections, transfers), notices, news, prices, excursions and the like. The train-related ones are the car-load feed in three forms (per station in two versions, and `/stations/v1/wagons` for the whole network in one answer), the first and last train of the day per station, and a schedule method for the Diameters that answered every request with an error. The whole-network form shows the same thing as the per-station one: over nine and a half minutes, nine in ten trains stayed on the same stretch, and none of the 20 that changed had moved on to the next stretch along the line. The metro's own web map (`mosmetro.ru/metro-map`) uses this API only for the map, notices and route planning; its code for per-station data is an empty stub. Only read methods were called in any of this.

So this feed cannot give trustworthy arrival times, with any numbering: it is a sparse record of how full some recent train was. That is what live mode now shows, and no more. The loads are real and belong to the right platform, but may be from a train that passed a while ago. Nothing here was compared with a real train or sign.

Settings: `METRO_API` overrides the base URL and `METRO_UA` the User-Agent. If the certificate is not trusted on your machine, point `NODE_EXTRA_CA_CERTS` at the CA file; checks are never disabled. The request and response formats were first taken from a third-party client ([RailwaysTimetableTelegram](https://github.com/ZhuravlevX/RailwaysTimetableTelegram)); the functions that depend on them are `resolveStations()`, `feedNumbers()` and `pickTrain()` in `server.mjs`.

## Choosing a station

This section and the three after it are about the Moscow sign; New York has [its own](#the-new-york-sign).

Click the two pictograms under the screen: they are a hidden button that opens a list of every Moscow Metro station, grouped by line (lines 1–17 and the Central Circle; 309 stations). Type to search in Russian or English, then click a station or press Enter for the first match. The sign switches to that station as its destination, with the line's number and colour in the badge, and the choice is written into the address so a reload or bookmark keeps it. The button is also reachable with Tab.

Names too long for the row are abbreviated (for example "Б-р Генерала Карбышева").

The choice is also remembered in the browser, so opening the page without a station in the address comes back to the last one chosen.

The tab's title is the station name and its icon is that line's badge, drawn by the same code as the badge on the sign.

The same dialog has a **Settings** block: the time between trains (by time of day, or fixed), the languages on the sign, the brightness, whether to follow the metro's first and last trains, whether to show the "Поезд прибыл" message while a train is at the platform, and whether to show the car-load row. Changes apply at once and are remembered the same way as the station.

## Service hours and time of day

The simulated trains keep the metro's hours. Each platform has the metro's own first and last train, for weekdays and weekends and for even and odd dates (`src/hours.js`, 574 of 588 platforms; the rest get 05:30 to 01:00). The last train of the day arrives at its published time. After it the sign shows "Первый поезд в" / "First train at" with that time, and ten minutes before the first train the countdown returns and runs down to it. All of this is in Moscow time, whatever the sign's clock is set to.

Through the day, trains come as far apart as is usual at that hour: about a minute and a half at rush hour, two to three minutes in the daytime, five to seven late in the evening and on weekend mornings. Those intervals are typical figures chosen by hand, not data. Turn either off in Settings: pick a fixed interval, or untick "First and last trains" for trains round the clock.

The first and last trains come from the metro app's station list, which only answers inside Russia: save it there and run `node tools/build-hours.mjs SCHEMA.json` to refresh `src/hours.js`.

## The car-load row

Under the countdown, a row of segments shows how full each car of the coming train is: green, yellow, orange, red. The sign's newer firmware has this row (it is in photos from other stations; the sign in the source photos does not show it), but it is off by default; switch it on in Settings or with `?cars=1`. The loads are simulated, eight cars per train, unless live mode is on and the metro's feed has a train for the platform: then the row shows that train's real loads and its real number of cars (five on the Arbatsko-Pokrovskaya line, six on the Filyovskaya).

## On a phone

The sign sizes itself to the screen. Held sideways, a phone shows it upright. Held upright, a touch screen shows it lying on its side, filling the screen, so you read it by turning the phone; `?rotate=0` keeps it upright and small instead. When the LEDs are small, as on a phone, the glow around the lit text is drawn wider and stronger so it still shows.

Once it has been opened online the page also loads without a connection: a service worker keeps a copy of its files, and still fetches the current version whenever the network is there.

To use a phone as the sign, add the page to the home screen ("Add to Home Screen" in Safari, "Install app" in Chrome): it then opens full screen without browser bars, and on Android in landscape. On an iPhone that is the only way: Safari there gives pages no full-screen mode, so tapping the sign shows these instructions instead. The page asks the browser to keep the screen on while it is showing; `?awake=0` turns that off. On a small screen the station chooser fills the whole screen, and the hidden button keeps a fingertip-sized tap area.

This was checked in Chrome's phone emulation, not on a physical phone.

## The New York sign

![The New York sign: a 6 to Parkchester in two minutes, and the trains after it taking turns on the second row](docs/screenshot-new-york.png)

<http://127.0.0.1:8137/?sign=nyc>

The Siemens LED countdown clock that hangs over the platforms of the numbered lines (all but the 7), as measured on photos of real signs (`reference/new-york/SOURCES.md`, and `PLAN-cities.md` for the measurements):

- **Each row is a train:** its place in the queue, the route bullet, the destination, and the minutes until it arrives. The first row is the next train; the second shows the second and the third train turn about, four seconds each.
- **Bullets** are red for the 1, 2 and 3 and green for the 4, 5 and 6, the two line colours a red-and-green LED can make, with a diamond for the `<6>` express.
- **An arriving train's row turns red**, all but its bullet, and stays up, steadily, while the train stands at the platform.
- **With no trains** the sign shows the date in red over the time in green, in New York time.
- **Settings:** simulated or live arrivals; uptown or downtown; the platform sign or the **four-row board** at fare control, which lists both directions with an arrow and `UPT` / `DWN` and `EXP` / `LCL` tags; an optional "…-bound / train arriving" message as a train comes in; brightness.
- **The L line** had a simpler sign of its own, and a station on the L shows that: an amber `L`, `MANHATTAN` or `BROOKLYN` in green, and the time as `5 Min`.

Open the chooser from the middle of the sign's lower edge. It lists the seven lines with their 247 stations; the sign hangs at the station you choose and shows every service that calls there.

**Simulated trains** come as far apart as the MTA's timetable has each service at that hour and on that kind of day, at that platform: a 6 every few minutes at rush hour, every twenty at four in the morning. The subway never closes, so the sign never does.

### Live arrivals

Trains are simulated unless you ask otherwise. To see the MTA's own arrival times, open the chooser and set **Arrivals** to "Live, from the MTA" under Settings (the choice is remembered), or add `live=1` to the address: <http://127.0.0.1:8137/?sign=nyc&live=1>. Every 30 seconds the page then reads the MTA's real-time feed itself (GTFS-realtime; no key is needed for the subway, and any page may read it), picks out the trains due at the sign's platforms, and counts them down between readings. It needs no server, so it works on the published page too. If the feed cannot be read, the sign goes on with simulated trains, and the chooser's status line says which it is showing.

- **Data use:** the feed is about 190 KB for the numbered lines (32 KB for the L), so live mode fetches some 22 MB an hour.
- **Nothing over a minute old.** The [MTA's terms for its feeds](https://www.mta.info/developers/terms-and-conditions) (updated 13 March 2024, read 9 December 2026) ask that data more than a minute behind be marked as possibly not real time. A platform sign has nowhere to say so, so it shows the MTA's trains only while their feed is under a minute old, and simulated ones otherwise.
- **No promise.** The times are the MTA's predictions; they may not be accurate, complete or timely, and the MTA does not endorse or license this project.
- **Where this departs from those terms.** They ask that an app fetch the data to a server of its own and serve its users from there, not straight from the MTA's servers. This page reads the feed directly, by the owner's choice: that is what makes live arrivals work without a server.

**In the screen savers** the same choice is in their settings (Arrivals: simulated, or live from the MTA), off by default. With it on, the saver itself fetches the feed every 30 seconds, on macOS and on Windows alike, and falls back to simulated trains whenever it gets no answer. How that is checked: on macOS the system runs savers in a sandbox, so `saver/sandbox-test.sh` runs the built saver in a process signed with the same sandbox entitlements as the system's host and has it fetch the real feed: it does, and with the network entitlement taken away it cannot, and carries on simulating. On Windows the release workflow runs the packaged saver full screen against a feed served from the test's own machine and compares the screen with the feed's trains. The same workflow also has the saver's own code fetch and read the MTA's real feed on Windows, and reports whether the sign took it. Neither is the saver seen fetching under the system's own screen saver.

### How faithful it is

- **The grid is measured:** 16 LED rows per row of text, two rows, and 174.5 columns from the first lit LED to the last on a frontal photo with 3.44 photo pixels per LED, hence 176 × 32. Bullets are 14 LEDs across, capitals 11 tall.
- **The letters** `W o d l a w n P r k c h e s t m B y N i A v S u F f` and the digits 1, 2, 3 and 5 follow the photos LED for LED; the rest of the alphabet is drawn to match. The route figures inside the bullets are my own, drawn as large as a bullet allows: no photo resolves them.
- **The board's width** is 272 columns: its unlit LEDs span 268.5 on the photo, give or take three, with the content starting about three in, and 272 is seventeen 16-LED modules. Its arrows, and which trains are tagged express, follow one photo of one board; `DWN` for downtown is my invention (only `UPT` was photographed).
- **Timing is measured** on the one openly licensed video of the sign found: a minute of a platform at 14 St–Union Sq in June 2025. The second row changes every four seconds, between the second and the third train only; the arriving train's row is red at `0min`, does not flash, and stays until the train has left (twenty seconds in the video), when the rows move up. Written sources say otherwise (a designer's study has five trains in rotation, a 2011 comment three at five seconds), perhaps of other software versions; the video is what the sign did.
- **Abbreviations:** `Flatbush Av-Bklyn Col` and `Brooklyn Bridge` are as photographed; the other shortenings follow the same pattern.
- **The L line's sign** uses this project's New York face; the real one's lettering is heavier. What it does as a train arrives is not known, so nothing changes.
- **The route bullets are the MTA's symbols.** The MTA's [licensing page](https://www.mta.info/developers/licensing-info) says its logos, maps and symbols need a licence, with no exception for free or personal use. This project has none; the bullets are drawn here, LED by LED with figures of its own, only to reproduce what the sign shows.

The stations and intervals are generated from the MTA's static timetable (`node tools/build-nyc.mjs GTFS_FOLDER`, read on 9 December 2026).

## The London sign

![The London sign at Mile End: three trains with the minutes to each, and the clock in its own window under them](docs/screenshot-london.png)

<http://127.0.0.1:8137/?sign=london>

The dot-matrix platform indicator of the London Underground, as measured on a frontal photo of the one at Mile End (`reference/london/SOURCES.md`, and `PLAN-london.md` for the measurements):

- **Each row is a train:** its place in the queue, where it is going, with `via …` where a line has two ways there, and the minutes until it arrives, as `1 min` or `4 mins`. A train about to arrive has no time.
- **The clock** sits under the rows in a window of its own: hours, minutes and seconds, in London time.
- **With no trains**, as between the last train of the night and the first of the morning, only the clock shows.
- **Settings:** simulated or live arrivals; which way the trains go, in the line's own words ("Eastbound, towards Hainault and Epping"); which indicator; brightness.
- **Four indicators** fill the same matrix differently, each as photographed: three rows of tall letters (Mile End, the default); three rows of 5 × 7 letters (Northwood); two rows (Camden Town, on the Northern line); and the Central line's, with two trains in orange, the line's name in green and a clock without seconds.

Open the chooser from the middle of the sign's lower edge. It lists the eleven lines with their stations, 384 in all; the sign hangs at the station you choose and shows that line's trains one way. At the end of a line it shows the only way trains go.

**Simulated trains** come as far apart as TfL's timetable has each destination's trains at that hour, on that kind of day (Monday to Thursday, Friday, Saturday, Sunday), from that platform. The sign empties after the last train and fills again before the first, and on Friday and Saturday nights the Night Tube lines run through.

### Live arrivals

Set **Arrivals** to "Live (Powered by TfL Open Data)" in the chooser's Settings, or add `live=1` to the address: <http://127.0.0.1:8137/?sign=london&live=1>. Every 30 seconds the page then asks Transport for London's Unified API for that line's arrivals at that station (no key is needed, and it answers a page from anywhere; 5 to 40 KB each time) and counts the trains down in between. The destinations are TfL's own wording, including `Check Front of Train` where it does not know one.

- **Where TfL lists nothing, the sign simulates.** TfL's arrivals are of trains coming *to* a station, so at a terminus there is nothing for the trains that leave it; and now and then a platform with trains running has none listed. Trains that end their journey at the station are left out, and when nothing remains the sign shows simulated trains and the status line says so.
- **Two minutes at most.** If TfL stops answering, the sign goes back to simulated trains two minutes after the last answer.
- **One line at a time.** A platform shared by several lines (the sub-surface lines through the City) shows them all on one real indicator; this shows the chosen line's.
- **In the screen savers** the same setting is in their options, off by default; with it on, the saver fetches the arrivals itself, as it does New York's, and is checked the same way (below).

### Terms

The stations, the timetable figures and the live arrivals are Transport for London's open data, used under its [Transport Data Service terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service) (read on 10 December 2026): **Powered by TfL Open Data. Contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights [2019].** The same line is shown in the chooser and in both screen savers' settings. The terms allow 500 requests a minute; live arrivals make two. This project is not TfL's, and TfL does not endorse it. Following TfL's [branding guidance](https://tfl.gov.uk/info-for/open-data-users/design-and-branding) it uses neither the roundel nor TfL's typeface: the tab icon is a block of LEDs with the line's initial, and the letters are the indicator's own dot-matrix ones.

### How faithful it is

- **The grid is measured.** On the Mile End photo (10.75 photo pixels per LED) the letters' uprights were located and a projective fit put the last lit column at 255: 256 columns. Rows of text start 11 LEDs apart, three of them in 32 rows, and the clock's figures stand in the same grid directly under row 32, 60 columns wide in the middle. The sign is therefore drawn as one 256 × 40 matrix that has LEDs only in two windows.
- **The letters** `C F H K O T`, `1 2 3 4`, `a c e f g h i k m n o r s t v` and the apostrophe follow the photo LED for LED: capitals and figures 6 wide and 9 tall, small letters on a line one row higher than the capitals stand on. The framebuffer for the photographed screen matches the photo sampled on its grid (91% overlap with a plain threshold; what differs is dim LEDs, not shapes). The rest of the alphabet is drawn to match.
- **The clock's** 0, 1 and 3 are from the same photo; its colons are dark there, so the Mile End kind has none. Northwood's and Camden Town's clocks had theirs lit.
- **Northwood's letters** (`A M`, `1 2 3`, `a d e g i l m n o p r s t`) are read off a photo that resolves every LED; its rows are 8 LEDs apart. **Camden Town's** two rows use the Mile End letters, 12 apart, the destination starting at column 14.
- **The Central line's** two photos are too oblique to copy LED by LED: its letters are put together from the other two faces (the tall capitals, the 5 × 7 small letters), its colours and layout follow the photos, and the green row always shows the line's name, where the real one also scrolls messages.
- **Not known, and left out:** what an indicator shows as a train comes in beyond the blank time (no openly licensed video of one was found), scrolling service messages, and whether the third row takes turns among later trains.
- **The box** is the Mile End one: grey, with a window for the rows and one for the clock; dark grey for Northwood's letters and black for the other two, as their photos have it. Hangers, screws and labels are not copied.
- **The Piccadilly line's weekends** run to its weekday timetable: TfL's data has that line's timetables for Tuesday to Thursday only.

The stations and figures are generated from TfL's API (`node tools/build-london.mjs CACHE_FOLDER`, asked on 9 December 2026; about 800 requests, a second apart, kept in the cache folder).

## The Berlin sign

![The Berlin sign at Friedrichsfelde: two trains to Hauptbahnhof, the printed words on the box, and the clock on its left](docs/screenshot-berlin.png)

<http://127.0.0.1:8137/?sign=berlin>

The LED display that hangs over the platforms of the Berlin U-Bahn, part of BVG's passenger information system DAISY, as it read until 2024 and as sampled from photos in which every LED shows (`reference/berlin/SOURCES.md`, and `PLAN-berlin.md` for the measurements):

- **Each train:** its line, where it is going, and `in 3 min`.
- **A train coming in** has no time, and its destination blinks: a second lit, a second dark.
- **With no trains**, as on weeknights between about one and four, the matrix is empty.
- **Printed on the box**, not lit: `Linie`, `Ziel` and `Abfahrt` over their columns, and the platform's `Gleis` number under the matrix.
- **An analogue clock** in a box of its own beside the display, as many have: a white dial with black bars and two hands, in Berlin's time, the hands stepping on the minute.
- **Settings:** simulated or live departures; the platform, listed for the chosen station with where its trains go; the size of display; the clock on the left, on the right or left off; a running text; brightness.
- **The large display** of the big stations is twice as tall: line numbers 16 LEDs high, each train in a place of 28 rows.
- **A running text** is whatever you type into its setting: it runs through the last row at the speed timed on a video, then leaves the row to the second train for ten seconds, and runs again. It is empty unless set: BVG's own notices are not copied.

Open the chooser from the middle of the sign's lower edge. It lists the nine lines with their stations, 167 of them (U6 without its northern end, which is shut for works in the timetable used).

**Simulated trains** come as far apart as VBB's timetable has them from that platform at that hour and on that kind of day; the U-Bahn stops on weeknights and runs through Friday and Saturday nights, and so does the sign.

### Live departures

Set **Departures** to "Live, from transport.rest (unofficial)" in the chooser's Settings, or add `live=1` to the address. Every 30 seconds the page then asks `v6.bvg.transport.rest` for the station's U-Bahn departures (about 15 KB) and shows the chosen platform's. The screen savers have the same setting.

- **This source is unofficial.** It is run by a volunteer and wraps the API of BVG's own app. It needs no key, may be read from any page, allows 100 requests a minute (this makes two), states no terms and makes no promise to stay. It is used, by the owner's choice, because nothing official works without a key: VBB's departures API gives one on request, and its open realtime feed was empty when tried on 10 December 2026.
- **If it does not answer, or lists nothing for the platform, the sign simulates,** and the status line says which it is showing. An answer is shown for two minutes at most.

### Terms

The stations, platforms and timetable figures are from the timetable of the Verkehrsverbund Berlin-Brandenburg (GTFS), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): **Timetable data: VBB Verkehrsverbund Berlin-Brandenburg, CC BY 4.0.** The same line is shown in the chooser and in both screen savers' settings. This project is not BVG's or VBB's, uses neither's logo, and does not use BVG's typeface: the words printed on the box are set in Source Sans 3 (Adobe; SIL Open Font License 1.1) and kept as pictures (`tools/make-labels.mjs`).

### How faithful it is

- **The matrix is counted, not estimated.** `tools/sample-lattice.py` finds every lit LED in a photo and the grid they lie on; for the display at Friedrichsfelde it found 192 columns and 28 rows, the text reaching from the first column to the last. The large display at Alexanderplatz gave 192 columns too, and a train's place of 28 rows.
- **The letters** `A H U`, `1 2 5`, `a b c e f g h i l m n o p r s t u v w x z` and the hyphen are copied from those samples; most occur several times and came out the same each time. The line numbers' `U` and `5` are sampled in both sizes. The rest are drawn to match. The drawn row for the photographed screen equals the sampled one LED for LED (a test compares them).
- **Timing is from a video** of a display at Alexanderplatz in 2015: the blinking, and the running text's 45 columns a second.
- **The clock's** dial, marks and minute hand are measured on a frontal photo at Bundestag; its hour hand lies under the minute hand there, so its length is an estimate. Whether the minute hand steps or creeps is not known; it steps.
- **The running text's face** is not resolved by any photo: on the small display it is the common 5 × 7 letters with their strokes doubled, which is how tall and heavy the photo shows it.
- **Left out:** the second line under a train (`Kurzzug hält vorn`), because the timetable does not say which trains are short; the wheelchair symbol; `Bitte nicht einsteigen`; the design in use since 2024 (`1'` for `in 1 min`), by the owner's choice; the concourse displays with their arrows; and the daylight displays of the stations above ground.
- **The box** is the one at Friedrichsfelde in its proportions; its hangers and the maker's name are not copied.

The stations and figures are generated from VBB's GTFS (`node tools/build-berlin.mjs GTFS_FOLDER`, downloaded on 10 December 2026; its first whole week is taken, Tuesday 15 December standing for Monday to Thursday, then the Friday, Saturday and Sunday).

## macOS screen saver

A built copy is on the [releases page](https://github.com/osteotek/metro-sign/releases/latest) (`MetroSign-macOS.zip`).

The same signs as a native screen saver. It has no web view (web views inside screen savers go blank on recent macOS): the signs themselves — fonts, layout, trains, settings, the shape of the housing — are this project's JavaScript, run in the system's JavaScript engine, and the dots, glow and housing are drawn with Core Graphics.

```sh
saver/build.sh --install
```

That needs Node and Apple's command line tools (`xcode-select --install`), not Xcode. It builds `saver/build/MetroSign.saver` for Apple silicon and Intel and copies it to `~/Library/Screen Savers`. Then pick "Metro Sign" in System Settings → Wallpaper → Screen Saver; its Options button opens the settings: which sign, then its line and station, for all displays or for one of them; the time between trains; the languages; the brightness; and whether to follow the metro's first and last trains and to show the arrival message and the car-load row. Arrivals are simulated, each display runs its own schedule, and the arrival screen is included. The bundle has its own picture in the Screen Saver list. `--install` also gives the installed copy its own icon in Finder; a copy from the releases page keeps the generic saver icon, because Finder only shows an icon attached to the bundle from outside, and that attachment does not pass a strict check of the code signature.

The bundle is signed ad hoc, which is fine on the Mac that built it. For another Mac, build it there, or copy the bundle and allow it once under System Settings → Privacy & Security.

`saver/render-test.swift` loads the built bundle and renders frames to PNG, which is how the drawing was checked; the build also uses it to draw the picture System Settings shows for the saver in its list (`thumbnail.png` in the bundle); a frame scores 0.88 structural similarity against the page in Chrome at the same size, the difference being the backdrop and anti-aliasing. The saver was not run under the system's own screen saver host while building it.

## Windows screen saver

A built copy is on the [releases page](https://github.com/osteotek/metro-sign/releases/latest) (`MetroSign-Windows.zip`).

The same signs as a Windows screen saver, built the same way as the Mac one: no web view, the shared JavaScript run in an embedded engine ([Jint](https://github.com/sebastienros/jint)), and the dots, glow and housing drawn by a small software renderer.

```sh
windows/build.sh
```

That needs Node and the .NET SDK (11 was used), and runs on macOS, Linux or Windows. It produces `windows/build/MetroSign.scr`, one 64-bit file of about 3 MB.

**Requirement on the PC: the .NET Desktop Runtime, version 11 or later, x64.** Windows does not include it. Install it once from the [.NET 11 download page](https://dotnet.microsoft.com/download/dotnet/11.0) (under ".NET Desktop Runtime", the x64 installer), or directly: <https://aka.ms/dotnet/11.0/windowsdesktop-runtime-win-x64.exe>. Without it the saver does not start; Windows shows a message offering to download the runtime instead.

Then copy `MetroSign.scr` to the PC, right-click it and choose Install; the Settings button in the Screen Saver dialog opens the same settings as the Mac saver's: which sign; its station, for all displays or for one; then, for the Moscow sign, the time between trains; the languages; the brightness; the metro's first and last trains; the arrival message; and the car-load row. Windows will warn that the file is from an unknown publisher, because it is not signed.

**How it is checked.** It is built on a Mac, and every change is then run on a Windows machine by the release workflow (`windows/MetroSign.ShellTest`), which starts the packaged `MetroSign.scr` each way Windows does:

- **Full screen (`/s`):** the window covers the screen above everything else, and a picture of the screen matches what the renderer draws, pixel for pixel, with nothing stored and with a chosen station. It leaves on a key press and on a mouse movement, and stays for a wobble of a few pixels.
- **Settings (no arguments, and `/c`):** choices made in the dialog are stored on OK, shown the next time it opens, and left alone on Cancel. Choosing the New York sign lays the dialog out again with its lines, stations and settings, and they are stored beside the Moscow ones.
- **Another sign:** with the New York sign stored, the full-screen picture matches the renderer's for that sign, in its own housing.
- **Live arrivals:** with that setting on and a feed served by the test itself, the saver fetches the feed and the screen shows the feed's trains.
- **A fourth sign:** choosing Berlin lists the chosen station's platforms, and again when another station is chosen; a running text is typed in; the full-screen picture matches the renderer's, printed words, clock and all; a minute later only the clock's hands have changed; and with live departures on and an answer served by the test, the screen shows that answer's trains.
- **A third sign:** choosing London words its direction for the Central line, and again for the Northern line when that is chosen; the dialog credits TfL's data; the full-screen picture matches the renderer's, box, windows and all; and with live arrivals on and TfL's answer served by the test, the screen shows that answer's trains.
- **Preview (`/p`):** the sign is drawn inside another program's window, ignores keys and clicks, and ends when that window closes. (The first run of this check found that the preview never appeared in its box; that is fixed.)

To run the same checks on a PC: `dotnet run --project windows/MetroSign.ShellTest -c Release -- windows\build\MetroSign.scr`. It clears the saver's stored settings for the run and puts them back.

Not covered: installing it and starting it from Windows' own Screen Saver dialog, several displays, displays with scaling above 100%, and long runs. Nobody has watched it on a real PC. If the saver fails it writes the reason to `%TEMP%\MetroSign.log`.

## Releases

Every push to `main` that changes code is checked, and publishes new screen savers as a [release](https://github.com/osteotek/metro-sign/releases) when they have changed (`.github/workflows/release.yml`).

- **Checks, always:** the tests, a build of both savers, and a comparison of the same frames of every sign as drawn by the page, the Mac saver and the Windows saver. The three draw the signs with separate code; the comparison fails if they drift apart. (It found the Mac saver's dots sitting one pixel low the first time it ran.) Then the packaged Windows saver is run on Windows, as described above; its pictures of the screen are kept with the run.
- **Release, only when it matters:** once every check has passed, a release follows if something the savers are built from changed since the last one: their sources, the shared modules they bundle, or the build scripts. Changes to the page alone, tests or documentation publish nothing, and pushes that touch only documentation do not run the workflow at all.
- **Version:** the highest `vMAJOR.MINOR` tag with `MINOR` + 1, stamped into both savers. To start a new major version, push a `vN.0` tag yourself and numbering continues from it.
- **Changelog:** the release notes list the commits that changed the savers since the previous release, so commit subjects are what readers see.
- **Skipping:** put `[skip release]` in the message of the last commit of a push to skip the workflow for it.
- **By hand:** the workflow can also be started from the Actions tab.

`tools/package.sh 1.5` builds and zips both locally (macOS only), into `dist/`, and `node tools/compare-renderers.mjs` runs the comparison.

## Options

All of these work as URL parameters; those marked with a sign belong to it alone.

**The page, whatever the sign:**

| Parameter | Default | Meaning |
|---|---|---|
| `sign` | the one opened last, else `moscow` | `moscow` or `nyc` |
| `brightness` | `100` | Brightness of the lit LEDs, in percent (10 to 100) |
| `seams` | off | `1` draws faint joints between the LED modules |
| `awake` | on | `0` lets the screen dim and lock as usual |
| `rotate` | auto | `1` always lays the sign on its side, `0` never; by default only on an upright touch screen |
| `live` | off | `1` shows live data instead of simulated: New York's arrival times straight from the MTA, Moscow's car loads through `server.mjs`. Also a setting in the chooser |
| `fixed` | — | Freeze the sign: `01:34` (the next train that far away), `none` (a train at the platform), or `closed` (no trains) |
| `at` | — | Freeze the clock, e.g. `2026-12-03T22:11:00+03:00` |

**New York** (`?sign=nyc`), for example `/?sign=nyc&line=4&station=Nevins St&direction=S`. `direction`, `layout`, `arriving` and `brightness` can also be set in the chooser's Settings.

| Parameter | Default | Meaning |
|---|---|---|
| `line` | `6` | The line the station is listed under: `1` to `6`, or `L` |
| `station` | `Bleecker St` | The station the sign hangs at, by name or by the MTA's stop id (`637`) |
| `direction` | `N` | `N` for uptown trains, `S` for downtown |
| `layout` | `platform` | `board` for the four-row board at fare control, which lists both directions |
| `arriving` | off | `1` shows "…-bound / train arriving" in turn with the rows as a train comes in |

**London** (`sign=london`), for example `/?sign=london&line=northern&station=Camden Town&direction=inbound&kind=two`:

| Parameter | Default | Meaning |
|---|---|---|
| `line` | `central` | The line: `bakerloo`, `central`, `circle`, `district`, `hammersmith-city`, `jubilee`, `metropolitan`, `northern`, `piccadilly`, `victoria`, `waterloo-city` |
| `station` | `Mile End` | The station the sign hangs at, by name |
| `direction` | `outbound` | Which way the trains go, in the words of TfL's data: `outbound` or `inbound`. The chooser names them for the line (eastbound, northbound, …) |
| `kind` | `three` | The indicator: `three` (Mile End), `small` (Northwood's 5 × 7 letters), `two` (the Northern line's two rows), `central` (the Central line's, in orange and green) |

**Berlin** (`sign=berlin`), for example `/?sign=berlin&line=U8&station=Alexanderplatz&track=2&display=large&clock=right`:

| Parameter | Default | Meaning |
|---|---|---|
| `line` | `U5` | The line: `U1` to `U9` |
| `station` | `Friedrichsfelde` | The station the sign hangs at, by name |
| `track` | `1` | The platform's `Gleis` number; one the station does not have is its first |
| `display` | `small` | `large` for the taller display with tall line numbers |
| `clock` | `left` | The analogue clock beside the display: `left`, `right` or `none` |
| `text` | — | A running text for the last row |

**Moscow**, for example `/?name=Мнёвники&name_en=Mnyovniki&headway=120`. `headway`, `hours`, `brightness`, `lang`, `arrival` and `cars` can also be set in the chooser's Settings.

| Parameter | Default | Meaning |
|---|---|---|
| `name` | `Народное Ополчение` | Destination in Russian |
| `name_en` | `Narodnoye Opolcheniye` | Destination in English |
| `line` | `11` | Text in the line badge |
| `color` | `2FB5D2` | Badge colour, hex without `#` |
| `headway` | `auto` | Seconds between trains (each one varies by up to 10%), or `auto` for the usual interval at each time of day |
| `hours` | on | `0` runs trains round the clock instead of between the metro's first and last trains |
| `dwell` | `8` | Seconds a train stays at the platform |
| `arrival` | `message` | What to show while it does: `message`, or `blank` as on the real sign |
| `cars` | off | `1` shows the car-load row |
| `lang` | `ru,en` | Languages to alternate; `ru` or `en` alone pins one |
| `period` | `6` | Seconds each language stays on screen |
| `tz` | `Europe/Moscow` | Time zone of the clock |
| `tint` | `white` | `camera` gives the lilac cast phone cameras record |
| `live` | off | `1` takes car loads from the metro API through `server.mjs`, and shows the car-load row |
| `platform` | — | With `live`: the station the sign hangs at (Russian name), if not the default neighbour |

## Layout

```
index.html, styles.css   the page; the housing's sizes come from the sign
server.mjs               serves the page and proxies Moscow's car-load feed
feed-numbers.json        the Moscow feed's own station numbers, as far as they are worked out
manifest.webmanifest     home-screen app settings; icons/ are drawn by tools/make-icons.mjs
sw.js                    service worker: keeps a copy of the page for use without a connection
src/main.js              the page: one sign, its housing, its chooser and its settings
src/picker.js            station chooser behind the hidden button
src/favicon.js           the tab icon: the sign's own badge, LED by LED
src/core/                what every sign uses:
  framebuffer.js           the LED matrix as palette indices
  font.js                  bitmap fonts as text art
  led-renderer.js          framebuffer → canvas dots and bloom
  layout.js                how many pixels each LED gets on a given screen
  clock.js                 local time in each city, by arithmetic
  arrival-sim.js           simulated trains for a platform with several services (New York, London, Berlin)
  timetable.js             timetable figures by band of the day, with first and last trains (London, Berlin)
  analog-clock.js          a station clock's marks and hands as shapes; picture.js: printed words as pictures
  utf8.js, base64.js       reading what a saver's host fetched
  color.js, options.js     brightness; settings described as data
src/signs/index.js       the list of signs, and the shape every one has
src/signs/moscow-bkl/    the Moscow sign:
  index.js                 the module: housing, settings, stations, and a sign made from them
  screens.js, view.js      where everything goes on the matrix; what is on screen at an instant
  sim.js, service.js       the train simulation; first and last trains, intervals by time of day
  hours.js, stations.js    generated by tools/build-hours.mjs and tools/build-stations.py
  line-colors.js, badge.js the colour and shape of a line's badge
  live.js                  live car loads (the page only)
  fonts/                   small (5×7), bold, name (station names, units, badge), digits
src/signs/nyc-irt/       the New York sign:
  index.js                 the module
  screens.js               the platform sign, the board, the L line's sign, the date and time
  sim.js                   trains from the timetable figures
  schedule.js, stations.js generated by tools/build-nyc.mjs from the MTA's timetable
  feed.js, live.js         reads the MTA's real-time feed; live arrivals (the page only)
  fonts/text.js            the sign's face, the tags' small capitals, the bullets' figures
src/signs/london-tube/   the London sign:
  index.js                 the module
  screens.js               the four kinds of indicator on one matrix, and the clock
  sim.js                   trains from the timetable figures, closed at night
  schedule.js, stations.js generated by tools/build-london.mjs from TfL's API
  feed.js, live.js         reads TfL's arrivals; live arrivals (the page only)
  names.js                 station names as the indicators have them
  fonts/text.js            the Mile End letters, Northwood's 5 × 7, the Central line's, the clock's figures
src/signs/berlin-ubahn/  the Berlin sign:
  index.js                 the module: the box with its printed words and clock, settings, stations
  screens.js               a train's row, the two sizes of display, the running text
  sim.js                   trains from the timetable figures
  schedule.js, stations.js generated by tools/build-berlin.mjs from VBB's GTFS
  labels.js                the printed words as pictures, generated by tools/make-labels.mjs
  feed.js, live.js         departures from transport.rest; live departures (the page only)
  names.js                 station names as the displays have them
  fonts/text.js            the text face, the line numbers in two sizes, the thin face
saver/                   macOS screen saver: Swift view, the savers' JS entry point, build script
windows/                 Windows screen saver: core (logic + renderer), the .scr program, a test renderer, a test that runs the .scr on Windows
tests/                   node --test tests/
tools/                   photo sampling, renderer comparison, bundling, icons, data and release scripts
reference/<city>/        where each city's reference photos came from (the photos themselves stay local)
PLAN.md, PLAN-cities.md, PLAN-london.md, PLAN-berlin.md   measurements and the plans this was built from
```

## Adding a sign

A sign is a folder under `src/signs/` whose `index.js` exports one object, listed in `src/signs/index.js`. That file's header describes the shape; in short the module provides:

- **`options`**, its settings as data. The page's Settings panel and both screen savers' dialogs are built from this list. Where a setting reads differently from line to line (London's directions) or has other choices from station to station (Berlin's platforms), `optionsFor(line, station)` gives the list for that place. A setting can also be a line of text to type (`kind: 'text'`).
- **`places()`**, the lines and stations its chooser offers, and `pick()`, what choosing one sets.
- **`create(raw)`**, a sign for some settings, with its `panel` size, its `palette`, a `frame(fb, nowMs)` that draws the LED matrix, and its **`housing`**: the box around the matrix as data in LED pitches (front, corner radius, mount, reflections, how big and round the LEDs are; a painted face instead of black glass; the windows in which the matrix has LEDs, where it does not have them everywhere; words printed on the box, as small pictures; and an analogue clock, as shapes to fill, whose hands a sign's `frame()` gives). The page, the Mac saver and the Windows saver each draw the housing from that description.

Nothing outside the folder needs to change except the list, the page's table of live-data loaders if the sign has one, and `tools/compare-renderers.mjs`, which should render the new sign from all three.

## Checking against the photos

The Moscow sign's layout can be scored against its reference photo:

```sh
node --test tests/

# Sample the frontal reference photo on its LED grid, then score the page's framebuffer against it.
python3 tools/sample-grid.py reference/moscow/web/commons/full/Kashirskaya_eastern_hall_04.03.2023_.jpg \
  --crop 950:380:3180:235 --pitch 3.65 --fit --thr 0.6 --out /tmp/sampled.txt
node tools/dump-screen.mjs > /tmp/rendered.txt
python3 tools/compare-grid.py /tmp/rendered.txt /tmp/sampled.txt
```

`sample-grid.py` needs `ffmpeg` on the path. The reference photos are not in this repository; `reference/moscow/SOURCES.md` links the Wikimedia Commons originals, including the Каширская photo used above.

## How faithful the Moscow sign is

- **Layout and big digits** follow LED-level measurements of a frontal photo. The digits score 0.89–0.95 overlap with the photo sample; the photo's own blur accounts for most of the rest.
- **Small text** cannot be recovered LED for LED from the photos available (the best one has 3.65 photo pixels per LED and a slight keystone), so those glyphs are drawn to match the size, weight and letter spacing measured there. Expect individual letters to differ from the real firmware font.
- **Station-name font**: only the letters of about eight station names are visible in the references; the rest of both alphabets is designed to match.
- **Panel size** (256 × 96) is inferred from 242 × 85 LEDs of lit content.
- **Timing**: the one-second tick, the hard language cut and the blank digits at arrival come from the video and photo timestamps. The 6-second language period is the middle of the 5.6–8.2 s the timestamps allow.
- **Arrival screen** is invented. The real sign only blanks the digits while a train is at the platform; this page shows "Поезд прибыл" / "Train arrived" in the station-name face at double size, above a strip of eight cars in the line colour that brakes in from the right and pulls away to the left. `?arrival=blank` restores the real behaviour, and the strip stays still when the system asks for reduced motion.

The station list comes from the English Wikipedia page "List of Moscow Metro stations" (CC BY-SA 4.0), read on 8 December 2026; `python3 tools/build-stations.py` refreshes it. Badge colours are the metro's map colours, brightened where too dark to show as lit LEDs; only line 11's colour is taken from photos of the sign. The Central Diameters (D lines) are not included.

- **Hours with no trains:** what the real sign shows after the last train is not known. The "Первый поезд в" screen is invented, laid out like the countdown. The first and last trains are the metro's figures; the intervals through the day are typical values, not data.
- **Car-load row:** its place, size and slanted first segment follow two reference photos of other signs; the four colours and their meaning are my reading of them, and the loads shown are made up unless the live feed supplies them.

Not built: the two-train layout for stations on the fork section, described in the city's announcement but not seen in any photo.

## Licence

[MIT](LICENSE). The station list in `src/signs/moscow-bkl/stations.js` is derived from Wikipedia and stays under CC BY-SA 4.0. The London stations and timetable figures in `src/signs/london-tube/` are derived from Transport for London's open data: Powered by TfL Open Data; contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights [2019]. The Berlin stations and timetable figures in `src/signs/berlin-ubahn/` are derived from VBB's timetable: VBB Verkehrsverbund Berlin-Brandenburg, CC BY 4.0. The label pictures there are drawn from Source Sans 3 (SIL Open Font License 1.1).
