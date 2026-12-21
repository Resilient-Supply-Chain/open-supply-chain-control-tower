# Dataset X v2: weather ETL

Owner: Hao He
Last Updated: 2026-12-20
Status: Full range built (Oct 2018 – Dec 2025, weather only); validation window Dec 2022 – Mar 2023

This folder rebuilds the county-day weather features (Dataset X) for the outage risk model. It fixes the issues in the Dec 8, 2026 training-data audit. The old file `../features/california_risk_model_data_dec2022_mar2023.csv` (v1) is left unchanged because the dashboard and the SR-99 game read it. The new outputs are `../features/dataset_x_v2_202212_202303.parquet` (and `.csv`), the validation window, and `../features/dataset_x_v2_2018-10_2025-12.parquet`, the full range (19.8 MB; see Full range below).

## What changed from v1

| Audit issue | v1 behaviour | v2 |
|---|---|---|
| Daily rain about 1/6 of the truth | Downloaded only 00/06/12/18 UTC and summed those 4 hourly values | All 24 hourly values per day |
| Rolling features reset every month | Computed inside each month folder | One continuous series per county, 30-day spin-up |
| API definition | Linear weights over 7 / 14 days | Exponential decay, `API_t = P_t + 0.85 * API_(t-1)` |
| Temperature anomaly used future data | Anomaly vs the county's mean inside the same window | Anomaly vs fixed 1991–2020 ERA5 monthly means, interpolated to day of year |
| `Dry_gap = 999` sentinel | 999 meant "no rain yet this month" | NaN until the first wet day, flagged by `dry_gap_censored` |
| `IVT_duration` placeholder | Set to 12 whenever any AR class existed | Hours per day with IVT ≥ 250, from hourly IVT |
| AR category | Peak IVT bins only | Ralph et al. (2019): peak bins, +1 if the event lasts ≥ 48 h, −1 if < 24 h |
| IVT calculation (not in audit) | Pressure levels with a fixed 100 hPa layer thickness | ERA5 vertically integrated vapour flux (`viwve`, `viwvn`) |
| One grid cell per county (not in audit) | Nearest cell to the county centroid | Area-weighted mean over Census 2023 county boundaries, plus the max over any touching cell |
| UTC days (not in audit) | Days ran 00–24 UTC | PST days (fixed UTC−8) |
| Wind units | m/s × 2.237 (labelled mph) | Same conversion, now documented: mph = m/s × 2.236936 |

Not yet rebuilt in v2: streamflow and gage height (USGS), snowpack, and the exposure modifiers (population, infrastructure, county area, agricultural share). Do not mix the v1 versions of those columns into v2, because they use UTC days and carry the audit's bugs.

## Day definition

Every day is a PST day: 00:00–24:00 PST = 08:00 UTC day D to 08:00 UTC day D+1, with no daylight saving.

- Accumulated and previous-hour fields (rain, runoff, gusts) use ERA5 stamps 09:00 UTC D through 08:00 UTC D+1, because a stamp at time t covers the hour ending at t.
- Instantaneous fields (wind, temperature, soil moisture, IVT) use stamps 08:00 UTC D through 07:00 UTC D+1.
- A day is kept only if all 24 hourly values are present.

To join outage labels, convert their timestamps to PST the same way. EAGLE-I times are UTC: subtract 8 hours, then take the date.

## Data dictionary

Source for every field: ERA5 hourly single levels, 0.25°. The validation months (Nov 2022 – Mar 2023) come from the Copernicus Climate Data Store; the other months come from the same data through Google Earth Engine (`ECMWF/ERA5/HOURLY`), with seven hours on three dates filled from Google's ARCO-ERA5 copy (see Full range). Grain: one row per county (58) per PST day.

| Column | Unit | Definition |
|---|---|---|
| `county_fips` | – | Census FIPS as an integer (6001 = Alameda) |
| `county_name` | – | Census county name (join key used by `outage-risk/risk_model_y.csv`) |
| `date_pst` | date | PST day |
| `precip_mm` | mm | Daily rain, area-weighted county mean |
| `precip_mm_cellmax` | mm | Daily rain in the wettest grid cell touching the county |
| `runoff_mm` | mm | Daily total runoff (surface + subsurface), county mean |
| `surface_runoff_mm` | mm | Daily surface runoff, county mean |
| `wind_gust_max_mph` | mph | Daily max 10 m gust per cell, county mean of those maxima |
| `wind_gust_max_mph_cellmax` | mph | Daily max 10 m gust over any touching cell |
| `wind_speed_max_mph` | mph | Daily max hourly 10 m wind speed per cell, county mean |
| `temp_mean_c` | °C | Daily mean 2 m temperature, county mean |
| `temp_max_c` | °C | Daily max hourly 2 m temperature per cell, county mean |
| `soil_moisture_vwc` | m³/m³ | Daily mean volumetric soil water, top layer (0–7 cm), county mean |
| `ivt_cellmax` | kg/m/s | Daily max IVT over any touching cell |
| `ivt_max_hourly` | kg/m/s | Daily max of the hourly county-mean IVT |
| `ivt_hours_ge250` | hours | Hours in the day with county-mean IVT ≥ 250 |
| `ar_rank` | 0–5 | Ralph et al. (2019) rank of the strongest AR event touching the day; 0 = no AR (or a weak AR under 24 h) |
| `precip_72h_mm` | mm | Rain over the last 3 PST days, including today |
| `wet_days_10` | days | Days with rain > 1 mm in the last 10 days |
| `ar_count_7d` | days | Days with any hour of IVT ≥ 250 in the last 7 days |
| `ar_count_14d` | days | Same, last 14 days |
| `api_k085_mm` | mm | Antecedent precipitation index, `P_t + 0.85 * API_(t-1)` |
| `dry_gap_days` | days | Days since the last day with rain > 1 mm; NaN until the first wet day |
| `dry_gap_censored` | 0/1 | 1 when `dry_gap_days` is NaN because no wet day has happened yet |
| `runoff_ratio` | – | `runoff_mm / precip_mm`, only on days with rain ≥ 1 mm (NaN otherwise) |
| `temp_anomaly_c` | °C | `temp_mean_c` minus the 1991–2020 ERA5 climatology for that county and day of year |

## Validation status (Dec 1, 2022 – Mar 31, 2023)

- 7,018 rows (58 counties × 121 days), the same shape as v1. No duplicate county-days, no sentinel values, no gaps.
- Every ERA5 month file has every hour (for example, 744 hours in March 2023) with no missing values.
- County weights match Census land areas: San Francisco 123 km² vs 121; Los Angeles 10,668 vs 10,516; San Bernardino 52,454 vs 51,976.
- San Francisco, Dec 31, 2022: v1 9.9 mm; v2 75.2 mm county mean, 83.3 mm wettest cell; downtown SF station about 139 mm. The remaining gap to the station is expected, because ERA5 averages rain over about 25 km grid cells.
- v1 vs v2 comparison and NOAA GHCN station checks (6 stations) done on Dec 20, 2026, in a report shared with Lena. Not done yet: automated tests and PRISM checks.

## Full range (Oct 1, 2018 – Dec 31, 2025)

Built Dec 20, 2026: `dataset_x_v2_2018-10_2025-12.parquet`, 153,642 rows (58 counties × 2,649 PST days), same 26 columns as the validation file. September 2018 is spin-up only and is not in the file (audit section 3.0). Weather only: hydrology and static features are left out for now.

Download: the Copernicus queue ran our requests one at a time, about 2.4 hours per month (8–9 days for the range). The same ERA5 data comes through Google Earth Engine in about 10 minutes, because Earth Engine cuts the California grid out on its side.

- Earth Engine vs Copernicus: same grid and timestamps, no time shift. Jan 1–3, 2023 within 0.005% for every variable; all of Feb 2023 within 0.012%.
- Earth Engine has blank `tp`, `ro`, `sro` and `fg10` for 00–06 UTC on May 1, 2022, Aug 1, 2022 and Feb 1, 2024. `fetch_era5_gee.py` fills exactly those 84 hour-variable slices from ARCO-ERA5 (matched Copernicus within 0.005%) and lists them in each file's `arco_filled` attribute.
- Earth Engine stores some zero-rain hours as tiny negatives (down to −2 × 10⁻⁹ m); `process_era5.py` clips rain and runoff at 0, as the Copernicus files already are.

Checks on the full file:
- No duplicate or missing county-days, no 999 values, no negative values outside the temperature columns. Blanks only in `dry_gap_days` (53 censored rows) and `runoff_ratio` (days with < 1 mm rain).
- `precip_72h_mm`, `wet_days_10`, `ar_count_7d`, `ar_count_14d` and the API recursion recompute to 100% over the continuous series.
- The Dec 2022 – Mar 2023 rows match the validation file; the largest differences are on Mar 31, 2023 (0.0003 mm rain, 0.016 kg/m/s IVT), whose early hours now come from Earth Engine.
- Statewide mean county rain by water year: WY2019 946 mm, WY2020 491, WY2021 347, WY2022 548, WY2023 1,022, WY2024 746, WY2025 681.
- NOAA GHCN-Daily, Oct 2018 – Dec 2025, daily correlation with the county mean: San Francisco 0.89, Sacramento 0.90, Los Angeles 0.93, Fresno 0.83, San Diego 0.82. San Francisco averages 552 mm/yr vs 544 at the station; counties that reach into foothills or mountains (Sacramento, Fresno, San Diego) run above their airport stations.

Where the file lives: `risk-model/data/features/dataset_x_v2_2018-10_2025-12.parquet`, and the same file (with a SHA-256 checksum) in the GitHub release [`dataset-x-v2-2018-10_2025-12`](https://github.com/Resilient-Supply-Chain/open-supply-chain-control-tower/releases/tag/dataset-x-v2-2018-10_2025-12). It is committed so that code can read it from the repo path; audit section 3.1 prefers large data outside git, so commit a rebuilt version only when it changes, to keep the repo small (each version adds about 20 MB to history).

## Known limitations and open questions

- ERA5 grid cells (about 25 km) smooth out local rain peaks, so county values sit below station records on the heaviest days.
- `runoff_ratio` can exceed 1 (max 14.9 in this window), when snowmelt or runoff from earlier rain exceeds the day's rain. Open question: cap it, or keep it and document it.
- `ar_count_7d` / `ar_count_14d` count any day with an hour of IVT ≥ 250, including weak AR days ranked 0. Open question: count only days with `ar_rank ≥ 1`?
- Four months is one storm season (a very wet one), so it supports a pilot baseline, not cross-year claims.

## How to run

Full range through Earth Engine (needs Earth Engine access on a Cloud project and a one-time `earthengine authenticate`):

```bash
.venv/bin/python fetch_climatology.py                                   # still from Copernicus (one request)
.venv/bin/python fetch_era5_gee.py 2018-09 2026-01 --project oact-era5  # ~10 minutes; last month = day 1 only
.venv/bin/python process_era5.py 2018-09 2025-12
.venv/bin/python build_features.py --keep-from 2018-10-01 --out dataset_x_v2_2018-10_2025-12.parquet
```

`fetch_era5_arco.py` downloads the same data from Google's public ARCO-ERA5 bucket with no account, but it has to download the whole globe each hour (about 1.4 TB for the full range), so it is only used to fill Earth Engine's blank hours.

Validation window through Copernicus:

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
# Needs a Copernicus CDS account and ~/.cdsapirc. Data goes to ./work/ (ignored by git),
# or set ETL_V2_WORKDIR=/path to put it elsewhere.

.venv/bin/python fetch_climatology.py                  # 1991-2020 temperature baseline (one request)
.venv/bin/python fetch_era5.py 2022-11 2023-04         # hourly ERA5; last month = day 1 only
.venv/bin/python process_era5.py 2022-11 2023-03       # daily county values per PST month
.venv/bin/python build_features.py --keep-from 2022-12-01 --out dataset_x_v2_202212_202303.parquet
```

- `fetch_era5.py` skips months already on disk and re-fetches a month whose file is too short. It waits and retries when Copernicus says the queue is full. `--workers N` sets how many months are submitted at once, but Copernicus has been running our requests one at a time, about 2.5 hours each.
- `process_era5.py` needs the next month's file for each month, for the last PST day's early hours.
- `build_features.py` needs at least 30 days before `--keep-from` as spin-up for the rolling features.

## Files

| File | Purpose |
|---|---|
| `config.py` | Paths, date span, ERA5 variable list, thresholds |
| `counties.py` | Census 2023 county boundaries (downloaded on first run) and grid-cell area weights |
| `fetch_era5.py` | Download hourly ERA5 from Copernicus CDS, one file per UTC month |
| `fetch_era5_gee.py` | Same output through Google Earth Engine (used for the full range) |
| `fetch_era5_arco.py` | Same output from Google's public ARCO-ERA5 bucket; used to fill Earth Engine's blank hours |
| `fetch_climatology.py` | Download ERA5 monthly means 1991–2020 and build the county temperature baseline |
| `process_era5.py` | Hourly grid → daily county values on PST days, plus hourly county IVT |
| `build_features.py` | Rolling and event features on one continuous series per county |

## Changelog

- 2026-12-13: Initial version (Hao He). Validation window Dec 2022 – Mar 2023 built and committed.
- 2026-12-20: Full range Oct 2018 – Dec 2025 built through Google Earth Engine, with ARCO-ERA5 filling blank hours; negative-rain clip in `process_era5.py` (Hao He).
- 2026-12-20: Full-range file committed to `../features/` and published as a GitHub release (Hao He).
