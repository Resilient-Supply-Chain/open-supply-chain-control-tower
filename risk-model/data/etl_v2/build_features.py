#!/usr/bin/env python3
"""Daily county weather features on one continuous series (no monthly resets).

Reads interim/daily_YYYYMM.parquet and interim/ivt_hourly_YYYYMM.parquet for every month
present, concatenates them per county, then computes rolling features. Rows earlier than
--keep-from are dropped after computing, so the first 30 days serve as spin-up.

Fixes vs v1 (audit section in brackets):
  [1.2] rolling windows run on the continuous series; no month/year segmentation
  [1.3] API is an exponential decay with k = 0.85, documented here
  [2.2] AR duration from hourly IVT; AR category per Ralph et al. (2019)
  [1.5] temperature anomaly vs fixed 1991-2020 ERA5 monthly climatology (if available)
  Dry_gap: NaN until the first wet day (no 999 sentinel); dry_gap_censored flags it.

Usage: python build_features.py --keep-from 2022-12-01 --out dataset_x_v2_202212_202303.parquet
"""
import argparse
import glob

import numpy as np
import pandas as pd

from config import AR_IVT_THRESHOLD, INTERIM, PROCESSED, WET_DAY_MM

API_K = 0.85  # daily decay factor: API_t = P_t + k * API_{t-1}


def load_interim():
    daily = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(str(INTERIM / "daily_*.parquet")))],
                      ignore_index=True)
    daily["date_pst"] = pd.to_datetime(daily["date_pst"])
    daily = daily.sort_values(["county_fips", "date_pst"]).reset_index(drop=True)
    hourly = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(str(INTERIM / "ivt_hourly_*.parquet")))])
    hourly = hourly.sort_index()
    hourly = hourly[~hourly.index.duplicated()]
    return daily, hourly


def check_continuous(daily: pd.DataFrame) -> None:
    for fips, g in daily.groupby("county_fips"):
        gaps = g["date_pst"].diff().dropna()
        if not (gaps == pd.Timedelta(days=1)).all():
            raise SystemExit(f"county {fips}: daily series has gaps; process the missing months first")


def ar_features(hourly: pd.DataFrame) -> pd.DataFrame:
    """Per county-PST-day: hours with IVT >= 250, max hourly IVT, and the Ralph AR rank of
    the strongest AR event overlapping the day (0 = no AR)."""
    out = []
    pst_day = (pd.DatetimeIndex(hourly.index) - pd.Timedelta(hours=8)).floor("D")
    for col in hourly.columns:
        ivt = hourly[col].to_numpy()
        on = ivt >= AR_IVT_THRESHOLD
        rank_hour = np.zeros(len(ivt), dtype=int)
        # events = runs of consecutive AR hours
        edges = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
        for s, e in zip(edges[::2], edges[1::2]):
            peak, dur = ivt[s:e].max(), e - s
            base = 1 + int(min(peak, 1249.999) >= 500) + int(peak >= 750) + int(peak >= 1000) + int(peak >= 1250)
            rank = base + (1 if dur >= 48 else -1 if dur < 24 else 0)
            rank_hour[s:e] = min(5, rank)   # rank 0 = weak AR shorter than 24 h at <500
        df = pd.DataFrame({"date_pst": pst_day, "on": on, "ivt": ivt, "rank": rank_hour})
        g = df.groupby("date_pst").agg(ivt_hours_ge250=("on", "sum"), ivt_max_hourly=("ivt", "max"),
                                       ar_rank=("rank", "max"))
        g["county_fips"] = int(col)
        out.append(g.reset_index())
    return pd.concat(out, ignore_index=True)


def rolling_features(g: pd.DataFrame) -> pd.DataFrame:
    p = g["precip_mm"]
    g["precip_72h_mm"] = p.rolling(3, min_periods=3).sum()
    g["wet_day"] = (p > WET_DAY_MM).astype(float).where(p.notna())
    g["wet_days_10"] = g["wet_day"].rolling(10, min_periods=10).sum()
    g["ar_day"] = (g["ivt_hours_ge250"] > 0).astype(float)
    g["ar_count_7d"] = g["ar_day"].rolling(7, min_periods=7).sum()
    g["ar_count_14d"] = g["ar_day"].rolling(14, min_periods=14).sum()
    api = np.full(len(p), np.nan)
    prev = 0.0
    for i, v in enumerate(p.to_numpy()):
        prev = v + API_K * prev if np.isfinite(v) else np.nan
        api[i] = prev
        if not np.isfinite(prev):
            prev = 0.0
    g["api_k085_mm"] = api
    # days since the last wet day; NaN (censored) until the first wet day in the series
    last, gap = None, []
    for i, w in enumerate(g["wet_day"].to_numpy()):
        if w == 1:
            last = i
        gap.append(np.nan if last is None else i - last)
    g["dry_gap_days"] = gap
    g["dry_gap_censored"] = g["dry_gap_days"].isna().astype(int)
    g["runoff_ratio"] = (g["runoff_mm"] / p).where(p >= WET_DAY_MM)
    return g


def temp_anomaly(df: pd.DataFrame) -> pd.DataFrame:
    clim_path = INTERIM / "t2m_climatology_1991_2020.parquet"
    if not clim_path.exists():
        df["temp_anomaly_c"] = np.nan
        print("note: no 1991-2020 climatology yet (run fetch_climatology.py); temp_anomaly_c left NaN")
        return df
    clim = pd.read_parquet(clim_path)  # county_fips, month, t2m_clim_c
    # day-of-year climatology by linear interpolation between mid-month values
    out = []
    for fips, g in df.groupby("county_fips"):
        c = clim[clim.county_fips == fips].set_index("month")["t2m_clim_c"]
        mids = pd.DatetimeIndex([pd.Timestamp(2001, m, 15) for m in range(1, 13)])
        doy_m = np.r_[mids.day_of_year - 365, mids.day_of_year, mids.day_of_year + 365]
        val_m = np.r_[c.values, c.values, c.values]
        g = g.copy()
        g["temp_clim_c"] = np.interp(g["date_pst"].dt.day_of_year, doy_m, val_m)
        g["temp_anomaly_c"] = g["temp_mean_c"] - g["temp_clim_c"]
        out.append(g.drop(columns="temp_clim_c"))
    return pd.concat(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep-from", required=True, help="first PST day to keep (after spin-up)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    daily, hourly = load_interim()
    check_continuous(daily)
    ar = ar_features(hourly)
    df = daily.merge(ar, on=["county_fips", "date_pst"], how="left", validate="one_to_one")
    # explicit loop: newer pandas drops the grouping column inside groupby().apply
    df = pd.concat([rolling_features(g.copy()) for _, g in df.groupby("county_fips")], ignore_index=True)
    df = temp_anomaly(df)
    first = df["date_pst"].min()
    keep = pd.Timestamp(a.keep_from)
    if (keep - first).days < 30:
        raise SystemExit(f"need >= 30 days of spin-up before {keep.date()}, have {(keep - first).days}")
    df = df[df["date_pst"] >= keep].drop(columns=["wet_day", "ar_day"])
    df = df.sort_values(["county_fips", "date_pst"]).reset_index(drop=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    df.to_parquet(PROCESSED / a.out, index=False)
    print(f"wrote {a.out}: {len(df):,} rows, {df.county_fips.nunique()} counties, "
          f"{df.date_pst.min().date()} .. {df.date_pst.max().date()}, {df.shape[1]} columns")


if __name__ == "__main__":
    main()
