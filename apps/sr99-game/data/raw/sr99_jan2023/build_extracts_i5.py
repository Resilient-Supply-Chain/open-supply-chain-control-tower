#!/usr/bin/env python3
"""
Build the I-5 / January 16, 2023 extracts in this folder from raw Caltrans PeMS
Data Clearinghouse downloads. They back the game's I-5 alternate route: was I-5 open
and moving while SR-99 was closed at Lodi-Acampo?

Uses the same hand-downloaded raw files as build_extracts.py (no TMG file needed):

  Station Metadata    : D3, D10              -> d03_text_meta_*.txt, d10_text_meta_*.txt
  Station Hour        : D3, D10, Jan 2023    -> d03_text_station_hour_2023_01.txt.gz, ...
  CHP Incidents Month : statewide, Jan 2023  -> all_text_chp_incidents_month_2023_01.txt.gz

Usage:
  python build_extracts_i5.py --raw-dir /path/to/downloaded/files

Outputs (written next to this script):
  station_metadata_i5.csv                          I-5 stations, Stockton to Sacramento
  station_hour_i5_stockton_sacramento_2023-01-16.csv  hourly mainline rows for January 16
  chp_incidents_i5_stockton_sacramento_2023-01-16.csv CHP incidents on that stretch that day

No CHP detail log is published for I-5: no I-5 flood or closure incident needed one.

Changelog
2026-12-13: @haoheh - Initial version.
"""
import argparse
import os

import pandas as pd

from build_extracts import CHP_COLS, STATION_HOUR_COLS, find

OUT = os.path.dirname(os.path.abspath(__file__))
FWY = 5
DAY = "2023-01-16"
# I-5 absolute postmiles alongside the game map's SR-99 slice (Stockton to Sacramento).
I5_PM = (468.0, 522.0)


def main(raw_dir):
    # 1. Station metadata for the stretch (D3 and D10 only; tab-delimited with header)
    meta = pd.concat([pd.read_csv(f, sep="\t") for f in
                      find(raw_dir, "d03_text_meta_*.txt") + find(raw_dir, "d10_text_meta_*.txt")],
                     ignore_index=True)
    meta5 = meta[(meta["Fwy"] == FWY) & meta["Abs_PM"].between(*I5_PM)]
    meta5 = meta5.drop_duplicates("ID", keep="last").sort_values(["Dir", "Abs_PM"])
    meta5.to_csv(os.path.join(OUT, "station_metadata_i5.csv"), index=False)
    ml_ids = set(meta5.loc[meta5["Type"] == "ML", "ID"])

    # 2. Station hour, mainline only, January 16
    files = find(raw_dir, "d03_text_station_hour_2023_01.txt.gz") + \
        find(raw_dir, "d10_text_station_hour_2023_01.txt.gz")
    sh = pd.concat([pd.read_csv(f, header=None, usecols=list(STATION_HOUR_COLS), compression="gzip")
                    .rename(columns=STATION_HOUR_COLS) for f in files], ignore_index=True)
    sh["timestamp"] = pd.to_datetime(sh["timestamp"], format="%m/%d/%Y %H:%M:%S")
    day = sh[(sh["freeway"] == FWY) & (sh["lane_type"] == "ML") & sh["station"].isin(ml_ids) &
             (sh["timestamp"].dt.strftime("%Y-%m-%d") == DAY)]
    day.sort_values(["station", "timestamp"]).to_csv(
        os.path.join(OUT, "station_hour_i5_stockton_sacramento_2023-01-16.csv"), index=False)

    # 3. CHP incidents on the stretch that day
    chp = pd.read_csv(find(raw_dir, "all_text_chp_incidents_month_2023_01.txt.gz")[0],
                      header=None, names=CHP_COLS, compression="gzip")
    chp["timestamp"] = pd.to_datetime(chp["timestamp"], format="%m/%d/%Y %H:%M:%S")
    c5 = chp[(chp["freeway"].astype(str) == str(FWY)) &
             (chp["timestamp"].dt.strftime("%Y-%m-%d") == DAY) &
             chp["abs_postmile"].between(*I5_PM)]
    c5.sort_values("timestamp").to_csv(
        os.path.join(OUT, "chp_incidents_i5_stockton_sacramento_2023-01-16.csv"), index=False)

    for name, df in [("station_metadata_i5.csv", meta5),
                     ("station_hour_i5_stockton_sacramento_2023-01-16.csv", day),
                     ("chp_incidents_i5_stockton_sacramento_2023-01-16.csv", c5)]:
        print(f"{name:55s} {len(df):>7,} rows")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir", required=True, help="Folder containing the raw PeMS downloads")
    main(ap.parse_args().raw_dir)
