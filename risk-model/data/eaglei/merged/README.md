# EAGLE-I merged outages — California subset (2014–2025)

One row = one continuous county-level outage. Columns:
`fips, state, county, start_time, duration` (hours), `min_customers, max_customers, mean_customers`.
No cause field.

## Sources

| Years | File | Source |
|---|---|---|
| 2014–2023 | `eaglei_outages_{year}_merged_CA.csv` | PNNL, "Event-correlated outage dataset in America", OEDI submission 6458, `Outage_Dataset_R1.zip` (2025-04-24), https://data.openei.org/submissions/6458 — CC BY 4.0. Rows with `state == "California"`, otherwise unchanged. |
| 2024–2025 | `eaglei_outages_{year}_merged_CA.csv` | Built by `../merge_eaglei_raw.py` from raw EAGLE-I (figshare 24237376: `eaglei_outages_2024.csv`, `eaglei_outages_2025.csv`). Raw files (~1.4 GB each) are kept outside git. |
| 2022, 2024, 2025 | `ca_county_customers.csv` | Customers per CA county from three ORNL sources: `mcc_2022` (`MCC.csv`), `total_customers_2024` (raw `eaglei_outages_2024.csv`, constant over the year) and `customers_fall_2025` + `type_2025` (modeled / collected / mixed) from `eaglei_county_customers_fall_2025.csv`. CA totals 15.74 M / 15.99 M / 15.95 M. |
| 2025 | `eaglei_county_customers_fall_2025.csv` | ORNL "EAGLE-I County Customer Dataset Fall 2025", DOI 10.13139/ORNLNCCS/3022751 (all US counties, copied unchanged). Built from 2023 EIA-861, 2021 HIFLD territories, 2021 LandScan and 2025 EAGLE-I outages. |
| 2022 | `MCC.csv` | figshare 24237376, all US counties (copied unchanged). |
| 2018–2022 | `coverage_history.csv`, `DQI.csv` | figshare 24237376: share of customers covered per state / data-quality index per FEMA region. |

## Merge rule (PNNL, reproduced)

15-minute records with `customers_out >= 200`; consecutive records (gap ≤ 15 min) in the same
county form one outage; `duration = last - first + 0.25 h`. Re-running the rule on raw 2023 reproduces
99.6 % of PNNL's 2023 California outages with identical start time and duration (precision 99.9 %;
min/max/mean customers match for ≥ 99.9 % of matched rows).

## Caveats

- **Coverage:** California counties present per year — 2014: 15 (Nov–Dec only), 2015: 17, 2016: 18,
  2017: 25, 2018: 57, 2019–2025: 58. Customer coverage in CA rose from 52 % to 91 % during 2018
  (`coverage_history.csv`). Use WY2019 onward for training.
- **Time zone:** undocumented. The Feb 4 2024 storm peaks at 2024-02-05 03:15 in the data
  (889 k customers statewide), i.e. 19:15 PST if the timestamps are UTC — consistent with
  reports of an evening peak. Treat as UTC until confirmed.
- **Glitches in raw data (not removed here):** customers_out above the county's total customers —
  7 rows in 2023, 7 in 2024, 211 in 2025 (e.g. Ventura at 337 % of customers on 2025-01-08); and
  one-interval spikes (≥ 10 k and > 5× both neighbours) — 21 / 14 / 51 rows. Cap at total customers
  and drop single-interval spikes before labelling.
- **Non-weather outages:** January 2025 (LA wildfires, Santa Ana winds, PSPS) produces the largest
  2025 values. Mask PSPS events (CPUC post-event reports) and wildfire outages before attributing
  outages to atmospheric rivers.
- **County customer counts:** Trinity is missing from `MCC.csv` (ORNL: no utility data for that
  county) and has only 733 customers in 2024, far below its real customer base, which is why Trinity
  shows customers_out > total customers. Sierra, Plumas, Calaveras and Tuolumne roughly double from
  2022 to 2024 (×1.6–2.6), most likely utility-coverage changes rather than growth. Percent-out labels
  for these small mountain counties are unreliable. Ventura matches (317,658 vs 319,506), confirming
  that its 1.08 M customers out on 2025-01-08 is a data error.
- **The three customer counts disagree for many counties** even though state totals agree within 2 %.
  27 of 58 counties differ by > 10 % between versions, e.g. San Francisco 209,753 (2022) / 209,610 (2024)
  / 416,742 (2025), Merced 56,077 / 58,327 / 109,942, Kern 395,015 / 394,336 / 336,066, Sierra
  2,072 / 5,444 / 2,876. "Collected" counts come from the utilities' own outage maps and cover only
  utilities EAGLE-I collects (Trinity: 1,290). Pick one denominator per county for all years and
  document why; switching version by year creates artificial jumps in percent-out.
