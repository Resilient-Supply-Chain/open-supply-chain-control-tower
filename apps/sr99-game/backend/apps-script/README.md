# Play-log collector (Google Apps Script)

`Code.gs` is a Google Apps Script web app that receives one record per finished game run and
appends it to a Google Sheet. The game posts to it only when the player leaves the
"share my anonymous choices" box ticked.

## What is stored

One row per run in the `runs` sheet: an anonymous random player ID (for example `P-7K3Q`, kept
in the player's browser so a second run gets the same ID), run number, start and finish times,
mode, the 7:30 and 15:11 choices, outcome, score, its three parts (`safety_score`,
`delay_score`, `cost_score`, each 0–100 as on the debrief bars), the modeled estimates behind
them (`extra_cost_usd`, `extra_delay_hours`, `safety_penalty` 0–100, as on the debrief tiles;
simulated design values, not measured losses), seconds on each screen, replay steps viewed,
whether autoplay was used, an optional role, device class, viewport size and app version.

No names, emails, IP addresses or free text. Every field is checked against a whitelist and
anything else is dropped. The web app never returns stored data (`doGet` is a health check).

## Deploy

1. Create a Google Sheet (for example "OACT SR-99 game logs") in the account that should own
   the data.
2. Extensions → Apps Script. Replace the editor's contents with `Code.gs`. Save.
3. Choose `setup` in the function menu and click Run. Approve the permission prompt (the
   script only touches this spreadsheet). A `runs` sheet with a header row appears, plus a
   `column guide` tab explaining every column and code.
4. Optional: run `testAppend`; one test row (`P-TEST`) appears. Delete it afterwards.
5. Deploy → New deployment → type **Web app**. Execute as: **Me**. Who has access:
   **Anyone**. Deploy and copy the URL ending in `/exec`.
6. Put that URL in `VITE_LOG_ENDPOINT` in the game's `.env.production` and redeploy the game.

After editing `Code.gs`: paste the new version, run `setup` once (it updates the header row
if columns were added and rewrites the `column guide` tab), then Deploy → Manage deployments → edit (pencil) → Version: **New
version** → Deploy. The `/exec` URL stays the same.

## Limits

- 40 runs per player ID per hour; the sheet stops accepting at 20,000 rows.
- A resent run (same `run_id`) is stored once.
- The URL is public, so anyone who finds it can post well-formed fake rows. Treat the sheet
  as event telemetry, not verified research data, and filter by time window when analysing.
