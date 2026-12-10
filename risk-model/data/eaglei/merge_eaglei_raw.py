"""Merge raw EAGLE-I 15-minute county outage records into PNNL-style outage events.

Reproduces PNNL's `eaglei_outages_{year}_merged.csv` (OEDI submission 6458):
  * keep 15-minute records with customers_out >= 200
  * consecutive records (no gap > 15 min) in the same county form one outage
  * duration (hours) = last record - first record + 0.25
Checked against PNNL 2023 for California: 99.6% of PNNL outages reproduced with
identical start time and duration (precision 99.9%).

Usage:
    python merge_eaglei_raw.py RAW_CSV OUT_CSV [--state California]

RAW_CSV is a raw EAGLE-I file (figshare 24237376 / ORNL), columns
fips_code, county, state, customers_out (or "sum" in 2023), run_start_time[, total_customers].
"""
import argparse

import pandas as pd

THRESHOLD = 200      # customers out
STEP = pd.Timedelta(minutes=15)


def load(path, state=None, chunksize=2_000_000):
    parts = []
    for ch in pd.read_csv(path, chunksize=chunksize, dtype={"fips_code": str}):
        if state:
            ch = ch[ch.state == state]
        parts.append(ch)
    df = pd.concat(parts, ignore_index=True)
    if "sum" in df.columns:  # 2023 file names the count column "sum"
        df = df.rename(columns={"sum": "customers_out"})
    return df


def merge(df):
    df = df.copy()
    # a few timestamps are off by a minute (e.g. 00:31); snap to the 15-min grid
    df["t"] = pd.to_datetime(df.run_start_time).dt.floor("15min")
    df["fips"] = df.fips_code.astype(int)
    df = (df.groupby(["fips", "t"], as_index=False)
            .agg(state=("state", "first"), county=("county", "first"),
                 customers_out=("customers_out", "max")))
    df = df[df.customers_out >= THRESHOLD].sort_values(["fips", "t"])
    new = df.fips.ne(df.fips.shift()) | (df.t - df.t.shift() > STEP)
    df["g"] = new.cumsum()
    out = df.groupby("g").agg(
        fips=("fips", "first"), state=("state", "first"), county=("county", "first"),
        start_time=("t", "min"), end=("t", "max"),
        min_customers=("customers_out", "min"), max_customers=("customers_out", "max"),
        mean_customers=("customers_out", "mean"))
    out["duration"] = (out.end - out.start_time).dt.total_seconds() / 3600 + 0.25
    cols = ["fips", "state", "county", "start_time", "duration",
            "min_customers", "max_customers", "mean_customers"]
    return out[cols].reset_index(drop=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("raw_csv")
    ap.add_argument("out_csv")
    ap.add_argument("--state", default="California")
    a = ap.parse_args()
    merged = merge(load(a.raw_csv, a.state))
    merged.to_csv(a.out_csv, index=False)
    print(f"{a.out_csv}: {len(merged)} outages, {merged.fips.nunique()} counties")


if __name__ == "__main__":
    main()
