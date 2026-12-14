# Dataset X v2: weather ETL

Owner: Hao He
Last Updated: 2026-12-13
Status: Validation window built (Dec 2022 – Mar 2023); full 2018-09 – 2025-12 pull paused

This folder rebuilds the county-day weather features (Dataset X) for the outage risk model. It fixes the issues in the Dec 8, 2026 training-data audit. The old file `../features/california_risk_model_data_dec2022_mar2023.csv` (v1) is left unchanged because the dashboard and the SR-99 game read it. The new output is `../features/dataset_x_v2_202212_202303.parquet` (and `.csv`).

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

Source for every field: ERA5 hourly single levels, 0.25°, Copernicus Climate Data Store. Grain: one row per county (58) per PST day.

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
- Not done yet: automated tests, a full v1 vs v2 comparison, and station spot checks for other storms (GHCN / PRISM).

## Known limitations and open questions

- ERA5 grid cells (about 25 km) smooth out local rain peaks, so county values sit below station records on the heaviest days.
- `runoff_ratio` can exceed 1 (max 14.9 in this window), when snowmelt or runoff from earlier rain exceeds the day's rain. Open question: cap it, or keep it and document it.
- `ar_count_7d` / `ar_count_14d` count any day with an hour of IVT ≥ 250, including weak AR days ranked 0. Open question: count only days with `ar_rank ≥ 1`?
- Four months is one storm season (a very wet one), so it supports a pilot baseline, not cross-year claims.

## How to run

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
| `fetch_era5.py` | Download hourly ERA5, one file per UTC month |
| `fetch_climatology.py` | Download ERA5 monthly means 1991–2020 and build the county temperature baseline |
| `process_era5.py` | Hourly grid → daily county values on PST days, plus hourly county IVT |
| `build_features.py` | Rolling and event features on one continuous series per county |

## Changelog

- 2026-12-13: Initial version (Hao He). Validation window Dec 2022 – Mar 2023 built and committed.
