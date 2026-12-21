# SR-99 game: data validation

Checked December 3, 2026, against branch `feat/sr99-game-friendlier`.

## Short answer

The road reports, sensor readings, weather figures and truck count in the game are real
records, and every number the game shows matches its source file. Three sentences in the game
said slightly more than the data supports; they have been reworded (see *Issues*). Scores, costs, delays, the truck and its
schedule are design assumptions, not data, and the game already says so.

## How it was checked

1. **Recomputed from the raw files.** `scripts/validate_game_data.py` reads the committed raw
   files with the Python standard library and recomputes every historical number the game
   shows. It shares no code with `scripts/build_game_data.py`. It then compares the results with
   `src/data/scenario.json`. Result: **all checks pass**.

   ```
   python apps/sr99-game/scripts/validate_game_data.py
   ```

2. **Compared with outside public sources** for the event itself (below).

3. **Read the provenance** of the weather dataset (`risk-model/data/features/Risk Model Training Data.xlsx`, feature guideline sheet).

Not re-downloaded: the PeMS and CHP extracts (PeMS needs a login), the Caltrans Truck AADT
workbooks and ERA5. Those checks cover consistency with the committed extracts and public
reporting, not a fresh download.

## What was checked

| Shown in the game | Source | Result |
|---|---|---|
| 8 replay steps: time, incident ID, log entry, postmile | CHP incidents and dispatcher log, Jan 9–16, 2023 | Match (7 CHP steps, 1 PeMS step) |
| 4 "Later that day" reports | CHP dispatcher log | Match |
| Step summaries | CHP log text | Fair paraphrases (log text printed by the script for review) |
| Woodbridge Rd NB: 4.3 mph and 886 vehicles at noon, 100% observed | PeMS station 1006610, hourly | Match |
| Both speed and flow charts, 24 hours × 2 sensors | PeMS stations 1006610 and 1068610 | All 48 hours match |
| Noon sensor table, 6 sensors, 4 with 0% observed | PeMS hourly and station metadata | Match |
| "At 17:00 … 68.7 mph, only 11 vehicles" | PeMS 1006610 | Match |
| 2 flooding reports at the Woodbridge Rd off-ramp on Jan 15 | CHP incidents 21406200 (01:13), 21406552 (07:25) | Match |
| 13 of the last 14 days with an AR | ERA5-derived county-day data, San Joaquin, Jan 2–15 | Match (see issue 2) |
| Soil wetter than about 91% / 92% of days | Same dataset, ERA5 0–7 cm soil water | Match (see issue 3) |
| 11,524 trucks a day near Lodi | Caltrans Truck AADT, "LODI, JCT. RTE. 12 EAST" | Match (see issue 1) |
| Closure span Turner Rd–Peltier Rd (abs PM 267.0–270.3); landmark postmiles | PeMS station names, CHP locations, OSM (Beckman Rd) | Consistent (Turner 267.1, Woodbridge 268.2, Acampo 269.5, Peltier 270.3) |
| Town postmiles on the trip strip | Caltrans SHN postmile layer (`scripts/fetch_trip_towns.py`) | From the layer directly |

## Outside sources agree on the event

- Caltrans closed SR-99 in both directions from Turner Road (Lodi) to Peltier Road (Acampo)
  because of flooding, and kept it closed for several days
  ([ABC7](https://abc7news.com/san-francisco-bay-area-flood-watch-storm-damage-atmospheric-river/12712864/),
  [Yahoo / The Record](https://news.yahoo.com/highway-99-closed-no-estimated-185305478.html)).
  This matches the game's closure span.
- The Lodi News-Sentinel reported the highway closed on the evening of Monday, January 16
  ([PressReader](https://www.pressreader.com/usa/lodi-news-sentinel/20230118/281779928241433)).
  The CHP log has northbound lanes closed at 15:11 and southbound traffic diverted at 17:49.
- Nine atmospheric rivers reached the West Coast between December 26/27, 2022 and January 17,
  2023, the longest run of continuous AR conditions in about 70 years
  ([CW3E](https://cw3e.ucsd.edu/dec2022-jan2023_arstorymap/),
  [NOAA NESDIS](https://www.nesdis.noaa.gov/news/atmospheric-rivers-hit-west-coast)).
  This fits 13 AR days out of 14.
- A Caltrans District 10 log shows a separate, short northbound closure at Acampo Road on
  January 1, 2023 (7:52–9:19 a.m.)
  ([Caltrans](https://dot.ca.gov/ctnews/archive/2023-01/news/10-d10-storms)). It is a different
  day, so it does not conflict with the game.

## Issues (all three fixed in the game)

1. **The truck count is an old estimate carried forward.** Caltrans lists exactly 11,524 trucks
   a day (13.4% of 86,000 vehicles) at this location in all four files, 2021 to 2024, with code
   `E` (estimated) and count year `03` (2003). The game calls it "a yearly average of 11,524
   trucks a day". *Now:* "a Caltrans estimate of about 11,500 trucks a day (an annual estimate
   based on an older count)".
2. **"Atmospheric-river storms" is a bit strong.** The dataset labels a day AR1–AR4 from that
   day's maximum IVT alone: 250 kg/m/s or more counts as AR1. The Ralph AR scale also uses
   duration. *Now:* "13 of the last 14 days had atmospheric-river conditions" (OACT card and
   debrief note).
3. **"Wetter than about 93%" counts January 15 itself.** The percentile is the share of days at
   or below January 15. Strictly wetter-than gives 91.3% (Dec 1–Jan 15, n = 46) and 91.7%
   (Dec–Mar, n = 121). *Now:* the game shows these strict shares, "about 91%" (OACT card) and
   "about 92%" (debrief), from new fields `soil_moisture_wetter_than_pct_*` that the validator
   also checks.

Already disclosed in the game, no change needed:

- CHP times are log times, and PeMS times are hour labels.
- Steps 3–8 are entries in one incident log, mapped at that incident's single reported location.
- 4 of the 6 noon sensors are PeMS estimates (0% observed).

## Design assumptions (not data)

| Item | Value | Where |
|---|---|---|
| Scores, extra cost, extra delay, safety penalty for each ending | v0.3 prototype values | `src/model/design.ts` |
| Score weights | Safety 50%, delay 30%, cost 20% | `design.ts` |
| Cargo value | $10,000 | `design.ts` |
| Planning time and planned passage | 7:30 am; Lodi–Acampo at 3:30 pm | `design.ts` |
| Truck speed and placement | 55 mph, worked back from the planned passage | `src/model/truck.ts` |
| Staging area | Abs PM 250.0, Arch Rd area, south Stockton (reached by 15:11) | `truck.ts` |
| Hold point for "Go ahead" | Abs PM 264.1 (Harney Ln) | `truck.ts` |
| I-5 open | On by default, matching the record (no CHP closures on I-5 that day; checked in `scripts/validate_game_data.py`). The "can't be confirmed" setting is a what-if | Advanced settings |
| OACT evidence card | Illustrative; assumes it was ready by 7:30 am | Decide screen |
