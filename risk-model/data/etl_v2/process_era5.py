#!/usr/bin/env python3
"""Hourly ERA5 grid -> daily county values on PST days (UTC-8, fixed).

PST day D covers 00:00-24:00 PST = 08:00 UTC D to 08:00 UTC D+1.
  * Accumulated / "previous hour" fields (tp, ro, sro, fg10): a value stamped t covers
    (t-1h, t], so day D sums (or maxes) the 24 stamps 09:00 UTC D ... 08:00 UTC D+1.
  * Instantaneous fields (u10, v10, t2m, swvl1, viwve, viwvn): stamps 08:00 UTC D ...
    07:00 UTC D+1.
Each month is processed together with the first day of the next month, so every PST
day uses exactly 24 hourly values.

County values: area-weighted mean over the county ("_mean") and the max over any grid
cell touching the county ("_cellmax"). IVT is also kept as an hourly county series
(interim/ivt_hourly_*.parquet) for AR duration.

Usage: python process_era5.py 2022-12 2023-03     # PST months to produce

Changelog
2026-12-12: @haoheh - Initial version.
2026-12-20: @haoheh - Clip tiny negative tp/ro/sro values (Earth Engine GRIB packing) to 0.
"""
import sys

import numpy as np
import pandas as pd
import xarray as xr

from config import ERA5_RAW, INTERIM, MS_TO_MPH, AR_IVT_THRESHOLD
from counties import grid_weights, load_counties

ACCUM = ["tp", "ro", "sro", "fg10"]
INSTANT = ["u10", "v10", "t2m", "swvl1", "viwve", "viwvn"]


def open_month_with_next(ym: str) -> xr.Dataset:
    p = pd.Period(ym, "M")
    files = [ERA5_RAW / f"era5_{p.strftime('%Y%m')}.nc", ERA5_RAW / f"era5_{(p + 1).strftime('%Y%m')}.nc"]
    missing = [f.name for f in files if not f.exists()]
    if missing:
        raise SystemExit(f"missing ERA5 files {missing}; run fetch_era5.py first")
    ds = xr.concat([xr.open_dataset(f) for f in files], dim="valid_time", data_vars="minimal", coords="minimal",
                   compat="override")
    ds = ds.sortby("valid_time").sortby("latitude")
    start = pd.Timestamp(p.start_time) + pd.Timedelta(hours=8)
    end = pd.Timestamp((p + 1).start_time) + pd.Timedelta(hours=9)
    return ds.sel(valid_time=slice(start, end - pd.Timedelta(seconds=1))).load()


def pst_day(times: np.ndarray, accum: bool) -> pd.DatetimeIndex:
    t = pd.DatetimeIndex(times)
    if accum:
        t = t - pd.Timedelta(hours=1)
    return (t - pd.Timedelta(hours=8)).floor("D")


def daily_grid(ds: xr.Dataset, ym: str) -> dict[str, xr.DataArray]:
    p = pd.Period(ym, "M")
    days = pd.date_range(p.start_time, p.end_time.normalize(), freq="D")
    out = {}

    def agg(da: xr.DataArray, accum: bool, how: str) -> xr.DataArray:
        d = da.assign_coords(pst=("valid_time", pst_day(da.valid_time.values, accum)))
        g = getattr(d.groupby("pst"), how)("valid_time")
        n = d.groupby("pst").count("valid_time").isel(latitude=0, longitude=0)
        g = g.where(n == 24)                      # only complete 24-hour PST days
        return g.reindex(pst=days)

    # Clip tiny negative accumulations (down to -2e-9 m) left by GRIB packing in the Earth Engine
    # copy; the CDS files already store these as 0, so clipping keeps both sources identical.
    out["precip_mm"] = agg(ds["tp"].clip(min=0) * 1000, True, "sum")
    out["runoff_mm"] = agg(ds["ro"].clip(min=0) * 1000, True, "sum")
    out["surface_runoff_mm"] = agg(ds["sro"].clip(min=0) * 1000, True, "sum")
    out["wind_gust_max_mph"] = agg(ds["fg10"] * MS_TO_MPH, True, "max")
    wind = np.sqrt(ds["u10"] ** 2 + ds["v10"] ** 2) * MS_TO_MPH
    out["wind_speed_max_mph"] = agg(wind, False, "max")
    out["temp_mean_c"] = agg(ds["t2m"] - 273.15, False, "mean")
    out["temp_max_c"] = agg(ds["t2m"] - 273.15, False, "max")
    out["soil_moisture_vwc"] = agg(ds["swvl1"], False, "mean")
    ivt = np.sqrt(ds["viwve"] ** 2 + ds["viwvn"] ** 2)
    out["ivt_cell_daily_max"] = agg(ivt, False, "max")
    return out


def county_reduce(grids: dict[str, xr.DataArray], weights: dict[int, np.ndarray], names: dict[int, str]) -> pd.DataFrame:
    rows = []
    days = pd.DatetimeIndex(next(iter(grids.values())).pst.values)
    for fips, w in weights.items():
        wsum = w.sum()
        touch = w > 0
        rec = {"county_fips": fips, "county_name": names[fips], "date_pst": days}
        for k, da in grids.items():
            v = da.values  # (day, lat, lon)
            valid = ~np.isnan(v)
            ww = np.where(valid, w[None], 0.0)
            mean = np.where(ww.sum((1, 2)) > 0, np.nansum(v * w[None], (1, 2)) / np.maximum(ww.sum((1, 2)), 1e-12), np.nan)
            cmax = np.nanmax(np.where(touch[None], v, np.nan), axis=(1, 2)) if np.isfinite(v[:, touch]).any() else np.nan
            if k == "ivt_cell_daily_max":
                rec["ivt_cellmax"] = cmax
            elif k in ("wind_gust_max_mph", "precip_mm"):
                rec[f"{k}"] = mean
                rec[f"{k}_cellmax"] = cmax
            else:
                rec[k] = mean
        rows.append(pd.DataFrame(rec))
        _ = wsum
    return pd.concat(rows, ignore_index=True)


def ivt_hourly(ds: xr.Dataset, weights: dict[int, np.ndarray]) -> pd.DataFrame:
    ivt = np.sqrt(ds["viwve"] ** 2 + ds["viwvn"] ** 2).values  # (time, lat, lon)
    times = pd.DatetimeIndex(ds.valid_time.values)
    cols = {}
    for fips, w in weights.items():
        cols[fips] = np.tensordot(ivt, w, axes=([1, 2], [0, 1])) / w.sum()
    df = pd.DataFrame(cols, index=times)
    df.index.name = "valid_time_utc"
    return df


def process_month(ym: str, counties, weights=None) -> pd.DataFrame:
    ds = open_month_with_next(ym)
    if weights is None:
        weights = grid_weights(ds.latitude.values, ds.longitude.values, counties)
    names = dict(zip(counties.county_fips, counties.county_name))
    daily = county_reduce(daily_grid(ds, ym), weights, names)
    hourly = ivt_hourly(ds, weights)
    # keep only instant stamps that belong to this month's PST days
    p = pd.Period(ym, "M")
    lo = pd.Timestamp(p.start_time) + pd.Timedelta(hours=8)
    hi = pd.Timestamp((p + 1).start_time) + pd.Timedelta(hours=8)
    hourly = hourly[(hourly.index >= lo) & (hourly.index < hi)]
    INTERIM.mkdir(parents=True, exist_ok=True)
    tag = p.strftime("%Y%m")
    daily.to_parquet(INTERIM / f"daily_{tag}.parquet", index=False)
    hourly.columns = hourly.columns.astype(str)
    hourly.to_parquet(INTERIM / f"ivt_hourly_{tag}.parquet")
    print(f"{ym}: {daily.date_pst.nunique()} PST days x {daily.county_fips.nunique()} counties")
    return daily


if __name__ == "__main__":
    counties = load_counties()
    weights = None
    for ym in [str(p) for p in pd.period_range(sys.argv[1], sys.argv[2], freq="M")]:
        process_month(ym, counties, weights)
    _ = AR_IVT_THRESHOLD
