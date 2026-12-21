# OACT SR-99 Serious Game — "Before the Road Closes"

A short decision game built on a real event: the **January 16, 2023 SR-99 flood closure at
Lodi–Acampo** (San Joaquin County). The player is a freight dispatcher who commits to a plan
at 07:30, then watches the day's actual CHP and PeMS records unfold and makes one more call
when the northbound lanes close.

It runs in two information modes with identical choices and rules:

- **Standard information**: a generic regional rain advisory.
- **OACT enhanced**: the same advisory plus an illustrative corridor-risk evidence card built
  from the days before the closure (atmospheric-river days, prior flood reports, soil moisture).

Playing once in each mode shows what the extra information might be worth. This is a
demonstration of a proposed study design, **not** a validated forecast or a measured effect.

React + TypeScript, built with Vite. It runs entirely in the browser, with no server, map
service, API key or network telemetry.

## Run it

Node 20 or newer.

```bash
cd apps/sr99-game
npm install
npm run dev          # http://127.0.0.1:5190
npm test             # unit tests
npm run build        # static site in dist/ (deploy this folder)
npm run build:offline  # single self-contained file in dist-offline/
```

`dist/` must be **served** (Vercel, S3, `npm run preview`). Browsers block its scripts when
`index.html` is opened straight from disk. For the offline backup, use
`dist-offline/OACT_SR99_Game_offline.html`, which opens by double-click with no network.

**Deploying on Vercel:** set the project's Root Directory to `apps/sr99-game`. The build
command is `npm run build` and the output directory is `dist`. Nothing in this folder affects
the dashboard's Docker image.

## How it plays

Five screens: **Mission → Storm context → Dispatch → Replay → Debrief**.

1. **Mission**: pick a mode. By default I-5 is open, as it was that day. A facilitator
   setting switches to a what-if where I-5 can't be confirmed (keep it the same for
   comparison runs).
2. **Storm context**: shared background for both modes.
3. **Dispatch** (simulated 07:30): choose *Proceed on SR-99*, *Stage proactively* or
   *Review I-5*. OACT mode shows the evidence card here; Jan 16 observations stay hidden.
4. **Replay**: eight historical updates, 10:28 flood report to the 15:11 northbound lane
   closure, on a map drawn from Caltrans road geometry. At the closure the player picks a
   final action. Entering the closed mainline is never allowed.
5. **Debrief**: the modeled outcome and score, all six strategies side by side, the observed
   speed and flow, I-5's real status that day (no CHP closures; northbound speeds by hour),
   what happened after 15:11, and the data-quality caveats.

Keys: **1 / 2 / 3** to choose, **Ctrl+Alt+R** to restart the current run (past runs kept).

## What is real and what is simulated

| Real (historical, from committed public data) | Simulated (game design) |
|---|---|
| CHP incident and dispatcher-log times, locations and wording | The shipment, the $10k load, the 07:30 plan and 15:30 passage |
| PeMS hourly speed and flow at Woodbridge Rd (100% observed) | The truck's position (a timing rule, not tracked movement) |
| PeMS `% observed` showing 4 of 6 nearby sensors were estimates | All costs, delays, safety penalties and scores |
| San Joaquin atmospheric-river days and soil moisture (Dataset X) | That the evidence card would have been available at 07:30 |
| Caltrans Truck AADT near Lodi (annual estimate) | The "I-5 can't be confirmed" what-if |
| SR-99 and I-5 geometry (Caltrans postmile layer) | |
| I-5 on Jan 16: CHP incidents (no closures) and PeMS northbound hourly speeds | |

## Where things are

| Path | Contents |
|---|---|
| `scripts/build_game_data.py` | Builds `src/data/scenario.json` from `data/raw/sr99_jan2023/`, Dataset X (`risk-model/data/features/`) and the Caltrans postmile layer. Run from the repo root: `python apps/sr99-game/scripts/build_game_data.py` |
| `src/data/scenario.json` | Generated. Every historical number on screen comes from here |
| `src/model/design.ts` | Decision rules, outcomes, score weights and wording, carried over from the team's v0.3 prototype |
| `src/model/game.ts` | The five-screen flow as a pure reducer, with every guard (no early decisions, no closed-mainline entry) |
| `src/model/score.ts` | The resilience score formula |
| `src/model/truck.ts` | Where the simulated truck is drawn |
| `src/model/storage.ts` | Local-only persistence (session for the current run, local for the last 10 runs) |
| `src/model/geo.ts` | Road measure → map point, and the map projection |
| `src/components/`, `src/screens/` | The map, charts and five screens |
| `scripts/inline_build.mjs` | Folds the build into one offline HTML file |

## Scoring

Resilience score (0–100, higher is better), as in v0.3:

```
100 − (0.5 × safety penalty + 0.3 × delay as % of a 12 h cap + 0.2 × cost as % of a $5,000 cap)
```

Weights and outcome values are design assumptions awaiting stakeholder review; tests check
that every outcome reproduces the v0.3 score.

## Privacy

No names, no accounts. The current run is kept in `sessionStorage` and the last ten results in
`localStorage`.

**Anonymous play log (Demo Day, December 2026).** The mission screen has a box, ticked by
default, "Share my anonymous choices with the OACT research team". While it is ticked, each
finished run is posted once to a Google Apps Script collector that appends a row to a team
Google Sheet: a random player ID kept in this browser (shown on the mission and debrief
screens), the run's choices, outcome, score with its safety / delay / cost parts and the modeled extra cost, delay and safety penalty, seconds per screen, device class and app version.
No names, emails, IP addresses or free text. Unticking the box stops sending. The collector
URL is set by `VITE_LOG_ENDPOINT` in `.env.production`; without it (local dev, tests) nothing
is sent. Collector code and deployment steps: [`backend/apps-script/`](backend/apps-script/README.md).
This is event telemetry, not a reviewed research protocol; the v0.3 research data-collection
contract still needs consent, retention and any ethics review settled before use.

## Attribution and limits

Inspired by the ACCEL-RT / I-40 Trail decision-consequence method (Anthony Patire and team,
California PATH). Independently authored: no ACCEL-RT code, graphics or fonts are included.
Not an official PATH or Caltrans product, a navigation service or a research protocol.

Known limits: one event and one direction; the replay shows source times as recorded (local
time, zone not stated in the source); PeMS times are hour labels; the closure's reopening time
is not confirmed.
