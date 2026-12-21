#!/usr/bin/env python3
"""Download hourly ERA5 for California through Google Earth Engine (no CDS queue, small download).

Same output as fetch_era5.py (one file per UTC month, data/raw/era5/era5_YYYYMM.nc, same
variable names, grid and time axis), so process_era5.py works on either.

Earth Engine cuts the California box out on Google's servers and returns only the native
0.25 deg ERA5 cells we use (39 x 43), so each day is ~1.6 MB instead of ~530 MB of global
fields (ARCO path). County weighting stays in our own code (counties.py), unchanged.

Collection: ECMWF/ERA5/HOURLY (C3S ERA5 single levels, 1940 -> present).
Needs: Earth Engine access on a Cloud project (default: oact-era5) and a saved sign-in
(`earthengine authenticate`).

Usage:
  python fetch_era5_gee.py 2018-09 2026-01                # inclusive month range
  python fetch_era5_gee.py 2018-09 2026-01 --threads 8 --project oact-era5
The END month is fetched for day 1 only (PST spill-over), as in fetch_era5.py; add
--full-last-month to fetch all of it. Complete months already on disk are skipped.

Changelog
2026-12-20: @haoheh - Initial version.
2026-12-20: @haoheh - Fill Earth Engine's blank accumulated-field hours from ARCO-ERA5 (logged per file).
"""
import argparse
import io
import time
from concurrent.futures import ThreadPoolExecutor

import ee
import numpy as np
import pandas as pd
import xarray as xr

from config import AREA, ERA5_RAW
from fetch_era5 import log, month_path, on_disk

COLLECTION = "ECMWF/ERA5/HOURLY"
# CDS short name (what fetch_era5.py writes) -> Earth Engine band, units
VARS = {
    "tp": ("total_precipitation", "m"),
    "ro": ("runoff", "m"),
    "sro": ("surface_runoff", "m"),
    "u10": ("u_component_of_wind_10m", "m s**-1"),
    "v10": ("v_component_of_wind_10m", "m s**-1"),
    "t2m": ("temperature_2m", "K"),
    "swvl1": ("volumetric_soil_water_layer_1", "m**3 m**-3"),
    "viwve": ("vertical_integral_of_eastward_water_vapour_flux", "kg m**-1 s**-1"),
    "viwvn": ("vertical_integral_of_northward_water_vapour_flux", "kg m**-1 s**-1"),
    "fg10": ("wind_gust_since_previous_post_processing_10m", "m s**-1"),
}
RES = 0.25


def grid():
    """Cell centres of the CDS/ARCO California box: lat 42.0..32.5 (N->S), lon -124.5..-114.0."""
    north, west, south, east = AREA
    lat0 = np.floor(north / RES) * RES          # 42.0
    lon0 = np.ceil(west / RES) * RES            # -124.5
    lats = np.arange(lat0, south - 1e-9, -RES)
    lons = np.arange(lon0, east + 1e-9, RES)
    return lats, lons


def fetch_day(day: pd.Timestamp, lats, lons, tries: int = 6) -> np.ndarray:
    """Return array (24, nvar, nlat, nlon) for the 24 UTC hours of `day`."""
    bands = [b for b, _ in VARS.values()]
    ic = (ee.ImageCollection(COLLECTION)
          .filterDate(day.strftime("%Y-%m-%d"), (day + pd.Timedelta(days=1)).strftime("%Y-%m-%d"))
          .select(bands))
    img = ic.toBands()  # bands named <system:index>_<band>, e.g. 20230101T00_total_precipitation
    req = {
        "expression": img,
        "fileFormat": "NPY",
        "grid": {
            "dimensions": {"width": len(lons), "height": len(lats)},
            "affineTransform": {"scaleX": RES, "shearX": 0, "translateX": float(lons[0] - RES / 2),
                                "shearY": 0, "scaleY": -RES, "translateY": float(lats[0] + RES / 2)},
            "crsCode": "EPSG:4326",
        },
    }
    for i in range(tries):
        try:
            raw = ee.data.computePixels(req)
            break
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 ** i * 3)
    # 240 named fields make a large .npy header; allow it (pickle stays disabled).
    arr = np.load(io.BytesIO(raw), max_header_size=1_000_000)  # structured (nlat, nlon), one field per band
    names = arr.dtype.names
    hours = sorted({n.split("_", 1)[0] for n in names})
    want = [(day + pd.Timedelta(hours=h)).strftime("%Y%m%dT%H") for h in range(24)]
    if hours != want:
        raise RuntimeError(f"{day.date()}: expected 24 hourly images, got {len(hours)}")
    out = np.empty((24, len(VARS), len(lats), len(lons)), np.float32)
    for h, stamp in enumerate(want):
        for k, (band, _) in enumerate(VARS.values()):
            out[h, k] = arr[f"{stamp}_{band}"]
    return out


_ARCO = None


def fill_from_arco(stack: np.ndarray, times: pd.DatetimeIndex, lats, lons) -> list[str]:
    """Earth Engine's ECMWF/ERA5/HOURLY has blank accumulated fields (tp, ro, sro, fg10) for
    some hours (seen: 00-06 UTC on the 1st of 2022-05, 2022-08, 2024-02). Fill exactly those
    (hour, variable) slices from ARCO-ERA5, which matched CDS to <0.005% in our check.
    Returns a list of 'var@YYYY-MM-DDTHH' strings that were filled."""
    global _ARCO
    holes = [(i, k) for i in range(stack.shape[0]) for k in range(stack.shape[1])
             if np.isnan(stack[i, k]).any()]
    if not holes:
        return []
    import fetch_era5_arco as arco
    if _ARCO is None:
        _ARCO = arco.Store()
    if not (np.allclose(_ARCO.lat, lats) and np.allclose(_ARCO.lon, lons)):
        raise RuntimeError("ARCO grid differs from the Earth Engine grid; cannot fill")
    names = list(VARS)
    epoch = arco.EPOCH
    filled = []
    for i, k in holes:
        h = int((times[i] - epoch) // pd.Timedelta(hours=1))
        stack[i, k] = _ARCO.field(arco.VARS[names[k]], h)
        filled.append(f"{names[k]}@{times[i]:%Y-%m-%dT%H}")
    return filled


def fetch_month(pool, ym: str, last_day: int | None, lats, lons) -> str:
    if on_disk(ym, last_day):
        return f"skip {ym} (exists)"
    t0 = time.time()
    start = pd.Timestamp(ym + "-01")
    ndays = pd.Period(ym).days_in_month if last_day is None else last_day
    days = [start + pd.Timedelta(days=d) for d in range(ndays)]
    parts = list(pool.map(lambda d: fetch_day(d, lats, lons), days))
    stack = np.concatenate(parts, axis=0)  # (hours, nvar, nlat, nlon)
    times = pd.date_range(start, periods=stack.shape[0], freq="h")
    filled = fill_from_arco(stack, times, lats, lons)
    if np.isnan(stack).any():
        bad = {s: int(np.isnan(stack[:, k]).sum()) for k, s in enumerate(VARS) if np.isnan(stack[:, k]).any()}
        raise RuntimeError(f"{ym}: missing values in {bad}")
    ds = xr.Dataset(
        {s: (("valid_time", "latitude", "longitude"), stack[:, k], {"units": u, "ee_band": b})
         for k, (s, (b, u)) in enumerate(VARS.items())},
        coords={"valid_time": times, "latitude": lats, "longitude": lons},
        attrs={"source": f"Google Earth Engine {COLLECTION}",
               "note": "Same layout as fetch_era5.py (CDS) output",
               "arco_filled": "; ".join(filled) if filled else "none"},
    )
    out = month_path(ym)
    partial = out.with_suffix(".nc.partial")
    ds.to_netcdf(partial, encoding={v: {"zlib": True, "complevel": 4} for v in ds.data_vars})
    partial.replace(out)
    note = f"; filled from ARCO: {', '.join(filled)}" if filled else ""
    return f"done {ym}: {out.name} {dict(ds.sizes)} in {(time.time() - t0) / 60:.1f} min{note}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("start")
    ap.add_argument("end")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--project", default="oact-era5")
    ap.add_argument("--full-last-month", action="store_true")
    args = ap.parse_args()
    ee.Initialize(project=args.project)
    ERA5_RAW.mkdir(parents=True, exist_ok=True)
    lats, lons = grid()
    months = [str(p) for p in pd.period_range(args.start, args.end, freq="M")]

    def last_day(ym):
        return 1 if (ym == args.end and len(months) > 1 and not args.full_last_month) else None

    todo = [m for m in months if not on_disk(m, last_day(m))]
    log(f"Earth Engine {COLLECTION}, project {args.project}, grid {len(lats)}x{len(lons)}; "
        f"{len(months)} months requested, {len(months) - len(todo)} on disk, {len(todo)} to fetch")
    failed = []
    # Requests run in the pool; files are written from this thread only (HDF5 is not thread-safe).
    with ThreadPoolExecutor(max_workers=args.threads) as pool:
        for k, ym in enumerate(todo, 1):
            try:
                log(f"[{k}/{len(todo)}] {fetch_month(pool, ym, last_day(ym), lats, lons)}")
            except Exception as e:  # keep going; re-run the same command to retry
                failed.append(ym)
                log(f"[{k}/{len(todo)}] FAILED {ym}: {type(e).__name__}: {e}")
    if failed:
        log(f"{len(failed)} months failed: {', '.join(failed)}. Re-run the same command to retry them.")
        raise SystemExit(1)
    log("all months on disk")
