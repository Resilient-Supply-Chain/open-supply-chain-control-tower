#!/usr/bin/env python3
"""Download hourly ERA5 single-level data, one file per UTC month, all 24 hours.

v1 bug fixed here: v1 requested only 00/06/12/18 UTC and summed those 4 hourly
accumulations as "daily" rain (about 1/6 of the true total).

Usage:
  python fetch_era5.py 2018-09 2026-01              # inclusive month range
  python fetch_era5.py 2018-09 2026-01 --workers 6  # months queued at CDS at once (default 4)
The END month is fetched for day 1 only (it just supplies the 00-08 UTC hours of the last
PST day). Add --full-last-month to fetch the whole END month instead.
Already-downloaded months are skipped, so a failed or interrupted run can simply be re-run.
Needs ~/.cdsapirc (Copernicus CDS).

Changelog
2026-12-12: @haoheh - Initial version (one month at a time).
2026-12-13: @haoheh - Submit several months in parallel (--workers) so CDS queue waits overlap;
            a failed month no longer stops the run; progress lines flush to the log immediately;
            wait and resubmit when CDS rejects a request because the per-dataset queue is full;
            re-fetch a month whose file is shorter than needed (e.g. a day-1-only spill-over month);
            serialize netCDF file I/O across threads (HDF5 is not thread-safe).
"""
import argparse
import glob
import shutil
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

import cdsapi
import pandas as pd
import xarray as xr

from config import AREA, ERA5_RAW, ERA5_VARIABLES

IO_LOCK = threading.Lock()  # HDF5/netCDF is not thread-safe: only one thread reads/writes files at a time
QUEUE_FULL_WAIT_S = 600   # wait 10 min when CDS says the queue is full
QUEUE_FULL_RETRIES = 200  # ~33 h of waiting before giving up on a month


def log(msg: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}", flush=True)


def month_path(ym: str):
    return ERA5_RAW / f"era5_{ym.replace('-', '')}.nc"


def on_disk(ym: str, last_day: int | None = None) -> bool:
    """True only if the month file exists AND has every hour this run needs.
    A day-1-only file (PST spill-over from an earlier, shorter run) is not enough for a full month."""
    out = month_path(ym)
    if not out.exists():
        return False
    ndays = pd.Period(ym).days_in_month if last_day is None else last_day
    with IO_LOCK, xr.open_dataset(out) as ds:
        tname = "valid_time" if "valid_time" in ds.dims else "time"
        return ds.sizes[tname] >= ndays * 24


def fetch_month(ym: str, last_day: int | None = None) -> str:
    out = month_path(ym)
    if on_disk(ym, last_day):
        return f"skip {ym} (exists)"
    # One client per thread; cdsapi clients are not shared across threads.
    client = cdsapi.Client(quiet=True, progress=False)
    year, month = ym.split("-")
    ndays = pd.Period(ym).days_in_month if last_day is None else last_day
    tmp = ERA5_RAW / f"_tmp_{year}{month}"
    if tmp.exists():
        shutil.rmtree(tmp)  # leftovers from an interrupted run
    tmp.mkdir(parents=True)
    zpath = tmp / "download.zip"
    request = {
        "product_type": ["reanalysis"],
        "variable": ERA5_VARIABLES,
        "year": [year], "month": [month],
        "day": [f"{d:02d}" for d in range(1, ndays + 1)],
        "time": [f"{h:02d}:00" for h in range(24)],
        "area": AREA,
        "data_format": "netcdf", "download_format": "unarchived",
    }
    # CDS caps queued requests per user per dataset and rejects the extras.
    # On that rejection, wait and resubmit instead of failing the month.
    for attempt in range(1, QUEUE_FULL_RETRIES + 1):
        log(f"submit {ym}" + (f" (retry {attempt - 1})" if attempt > 1 else ""))
        try:
            client.retrieve("reanalysis-era5-single-levels", request, str(zpath))
            break
        except Exception as e:
            if "Maximum number queued requests" not in str(e) or attempt == QUEUE_FULL_RETRIES:
                raise
            log(f"queue full for {ym}; waiting {QUEUE_FULL_WAIT_S // 60} min")
            time.sleep(QUEUE_FULL_WAIT_S)
    with IO_LOCK:
        return _merge_and_save(ym, tmp, zpath, out)


def _merge_and_save(ym, tmp, zpath, out) -> str:
    if zipfile.is_zipfile(zpath):
        zipfile.ZipFile(zpath).extractall(tmp)
        parts = sorted(glob.glob(str(tmp / "*.nc")))
    else:
        parts = [str(zpath)]
    ds = xr.merge([xr.open_dataset(p).drop_vars(["number", "expver"], errors="ignore") for p in parts],
                  compat="override")
    # Write to a temp name first so a crash never leaves a half-written month that would be skipped later.
    partial = out.with_suffix(".nc.partial")
    ds.load().to_netcdf(partial, encoding={v: {"zlib": True, "complevel": 4} for v in ds.data_vars})
    sizes = dict(ds.sizes)
    ds.close()
    partial.replace(out)  # overwrites a shorter earlier file, if any
    shutil.rmtree(tmp)
    return f"done {ym}: {out.name} {sizes}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("start")
    ap.add_argument("end")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--full-last-month", action="store_true")
    args = ap.parse_args()
    ERA5_RAW.mkdir(parents=True, exist_ok=True)
    months = [str(p) for p in pd.period_range(args.start, args.end, freq="M")]

    def last_day(ym: str):
        # The final month is only needed for the first hours of its first day (PST spill-over).
        return 1 if (ym == args.end and len(months) > 1 and not args.full_last_month) else None

    todo = [m for m in months if not on_disk(m, last_day(m))]
    log(f"{len(months)} months requested, {len(months) - len(todo)} already on disk, "
        f"{len(todo)} to fetch with {args.workers} in parallel")
    failed = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_month, m, last_day(m)): m for m in todo}
        for i, fut in enumerate(as_completed(futures), 1):
            ym = futures[fut]
            try:
                log(f"[{i}/{len(todo)}] {fut.result()}")
            except Exception as e:  # keep going; re-run the same command to retry
                failed.append(ym)
                log(f"[{i}/{len(todo)}] FAILED {ym}: {type(e).__name__}: {e}")
    if failed:
        log(f"{len(failed)} months failed: {', '.join(sorted(failed))}. Re-run the same command to retry them.")
        raise SystemExit(1)
    log("all months on disk")
