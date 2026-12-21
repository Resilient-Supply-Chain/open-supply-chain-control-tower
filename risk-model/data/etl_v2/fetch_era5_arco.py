#!/usr/bin/env python3
"""Download hourly ERA5 for California from Google's public ARCO-ERA5 copy (no CDS queue).

Same output as fetch_era5.py (one file per UTC month, data/raw/era5/era5_YYYYMM.nc, same
variable names, units, grid and time axis), so process_era5.py works on either.

Why: the Copernicus CDS queue runs our requests one at a time, about 2.4 h each, so 84 months
took ~8-9 days. ARCO-ERA5 (gs://gcp-public-data-arco-era5, Google Research / ECMWF ERA5, public,
no login) has no queue. Each stored chunk is one hour of the whole globe for one variable, so we
download the global field and keep the California box; speed is limited by the network
(~45-50 MB/s measured, ~22 MB per hour of data for our 10 variables).

Source store: ar/full_37-1h-0p25deg-chunk-1.zarr-v3 (0.25 deg, hourly, 1940 -> 2026-09-30 final ERA5).
Read with plain HTTPS + numcodecs (no zarr/gcsfs version coupling).

Usage:
  python fetch_era5_arco.py 2018-09 2026-01            # inclusive month range
  python fetch_era5_arco.py 2018-09 2026-01 --threads 48
The END month is fetched for day 1 only (PST spill-over), as in fetch_era5.py; add
--full-last-month to fetch all of it. Complete months already on disk are skipped.

Changelog
2026-12-20: @haoheh - Initial version.
"""
import argparse
import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import numcodecs
import numpy as np
import pandas as pd
import xarray as xr

from config import AREA, ERA5_RAW
from fetch_era5 import log, month_path, on_disk

BASE = ("https://storage.googleapis.com/gcp-public-data-arco-era5/ar/"
        "full_37-1h-0p25deg-chunk-1.zarr-v3/")
EPOCH = pd.Timestamp("1900-01-01")
# CDS short name (what fetch_era5.py writes) -> ARCO variable name
VARS = {
    "tp": "total_precipitation",
    "ro": "runoff",
    "sro": "surface_runoff",
    "u10": "10m_u_component_of_wind",
    "v10": "10m_v_component_of_wind",
    "t2m": "2m_temperature",
    "swvl1": "volumetric_soil_water_layer_1",
    "viwve": "vertical_integral_of_eastward_water_vapour_flux",
    "viwvn": "vertical_integral_of_northward_water_vapour_flux",
    "fg10": "10m_wind_gust_since_previous_post_processing",
}


def http_get(url: str, tries: int = 6) -> bytes:
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 ** i)


class Store:
    def __init__(self):
        self.meta = json.loads(http_get(BASE + ".zmetadata"))["metadata"]
        self.codecs = {v: numcodecs.get_codec(self.meta[f"{v}/.zarray"]["compressor"])
                       for v in list(VARS.values()) + ["latitude", "longitude", "time"]}
        lat = self.decode("latitude", "0", np.float32)
        lon = self.decode("longitude", "0", np.float32)
        north, west, south, east = AREA
        lon180 = np.where(lon > 180, lon - 360, lon)
        self.rows = np.where((lat <= north + 1e-6) & (lat >= south - 1e-6))[0]
        self.cols = np.where((lon180 >= west - 1e-6) & (lon180 <= east + 1e-6))[0]
        self.lat = lat[self.rows].astype("float64")
        self.lon = lon180[self.cols].astype("float64")
        self.shape = tuple(self.meta[f"{VARS['tp']}/.zarray"]["shape"][1:])
        self.time_chunk = self.meta["time/.zarray"]["chunks"][0]

    def decode(self, var, key, dtype):
        return np.frombuffer(self.codecs[var].decode(http_get(f"{BASE}{var}/{key}")), dtype=dtype)

    def check_time_index(self, hours):
        """The store's time axis is hours since 1900-01-01 with index == value; confirm it."""
        for h in (hours[0], hours[-1]):
            c = h // self.time_chunk
            t = self.decode("time", str(c), np.int64)
            if int(t[h - c * self.time_chunk]) != h:
                raise SystemExit(f"ARCO time index mismatch at hour {h}")

    def field(self, var, h):
        a = self.decode(var, f"{h}.0.0", np.float32).reshape(self.shape)
        return a[np.ix_(self.rows, self.cols)]


def fetch_month(store: Store, pool: ThreadPoolExecutor, ym: str, last_day: int | None) -> str:
    if on_disk(ym, last_day):
        return f"skip {ym} (exists)"
    start = pd.Timestamp(ym + "-01")
    ndays = pd.Period(ym).days_in_month if last_day is None else last_day
    times = pd.date_range(start, periods=ndays * 24, freq="h")
    hours = ((times - EPOCH) // pd.Timedelta(hours=1)).astype(int).tolist()
    store.check_time_index(hours)
    jobs = [(s, v, i, h) for s, v in VARS.items() for i, h in enumerate(hours)]
    data = {s: np.empty((len(hours), len(store.rows), len(store.cols)), np.float32) for s in VARS}
    t0 = time.time()
    for (s, _, i, _), arr in zip(jobs, pool.map(lambda j: store.field(j[1], j[3]), jobs)):
        data[s][i] = arr
    mb = len(jobs) * 2.2  # ~2.2 MB per global chunk on average
    ds = xr.Dataset(
        {s: (("valid_time", "latitude", "longitude"), data[s],
             {"units": store.meta[f"{v}/.zattrs"].get("units", ""),
              "long_name": store.meta[f"{v}/.zattrs"].get("long_name", v)})
         for s, v in VARS.items()},
        coords={"valid_time": times, "latitude": store.lat, "longitude": store.lon},
        attrs={"source": "ARCO-ERA5 " + BASE, "note": "Same layout as fetch_era5.py (CDS) output"},
    )
    n_nan = {s: int(np.isnan(data[s]).sum()) for s in VARS if np.isnan(data[s]).any()}
    if n_nan:
        raise RuntimeError(f"{ym}: missing values in {n_nan}")
    out = month_path(ym)
    partial = out.with_suffix(".nc.partial")
    ds.to_netcdf(partial, encoding={v: {"zlib": True, "complevel": 4} for v in ds.data_vars})
    partial.replace(out)
    dt = time.time() - t0
    return f"done {ym}: {out.name} {dict(ds.sizes)} in {dt / 60:.1f} min (~{mb / dt:.0f} MB/s)"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("start")
    ap.add_argument("end")
    ap.add_argument("--threads", type=int, default=48)
    ap.add_argument("--full-last-month", action="store_true")
    args = ap.parse_args()
    ERA5_RAW.mkdir(parents=True, exist_ok=True)
    months = [str(p) for p in pd.period_range(args.start, args.end, freq="M")]

    def last_day(ym):
        return 1 if (ym == args.end and len(months) > 1 and not args.full_last_month) else None

    store = Store()
    log(f"ARCO grid: {len(store.lat)} lat x {len(store.lon)} lon "
        f"({store.lat.max()}..{store.lat.min()}, {store.lon.min()}..{store.lon.max()})")
    todo = [m for m in months if not on_disk(m, last_day(m))]
    log(f"{len(months)} months requested, {len(months) - len(todo)} already on disk, {len(todo)} to fetch")
    failed = []
    # Network reads run in the pool; each month is written from this thread only (HDF5 is not
    # thread-safe, which caused harmless-looking errors when fetch_era5.py wrote in parallel).
    with ThreadPoolExecutor(max_workers=args.threads) as pool:
        for k, ym in enumerate(todo, 1):
            try:
                log(f"[{k}/{len(todo)}] {fetch_month(store, pool, ym, last_day(ym))}")
            except Exception as e:  # keep going; re-run the same command to retry
                failed.append(ym)
                log(f"[{k}/{len(todo)}] FAILED {ym}: {type(e).__name__}: {e}")
    if failed:
        log(f"{len(failed)} months failed: {', '.join(failed)}. Re-run the same command to retry them.")
        raise SystemExit(1)
    log("all months on disk")
