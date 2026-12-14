#!/usr/bin/env python3
"""Fixed 1991-2020 temperature climatology per county and calendar month.

Uses ERA5 monthly means of 2 m temperature (small download), area-weighted to counties
with the same weights as the daily data. Replaces v1's "subtract this county's mean
within the current month" baseline, which used future information (audit 1.5).
"""
import glob
import shutil
import zipfile

import cdsapi
import pandas as pd
import xarray as xr

from config import AREA, CLIMATOLOGY_YEARS, ERA5_RAW, INTERIM
from counties import grid_weights, load_counties

OUT_NC = ERA5_RAW / "era5_t2m_monthly_1991_2020.nc"


def main():
    if not OUT_NC.exists():
        tmp = ERA5_RAW / "_tmp_clim"
        tmp.mkdir(parents=True, exist_ok=True)
        z = tmp / "d.zip"
        cdsapi.Client(quiet=True, progress=False).retrieve("reanalysis-era5-single-levels-monthly-means", {
            "product_type": ["monthly_averaged_reanalysis"], "variable": ["2m_temperature"],
            "year": [str(y) for y in range(CLIMATOLOGY_YEARS[0], CLIMATOLOGY_YEARS[1] + 1)],
            "month": [f"{m:02d}" for m in range(1, 13)], "time": ["00:00"], "area": AREA,
            "data_format": "netcdf", "download_format": "unarchived"}, str(z))
        parts = sorted(glob.glob(str(tmp / "*.nc"))) if not zipfile.is_zipfile(z) else None
        if parts is None:
            zipfile.ZipFile(z).extractall(tmp)
            parts = sorted(glob.glob(str(tmp / "*.nc")))
        xr.open_dataset(parts[0] if parts else z).load().to_netcdf(OUT_NC)
        shutil.rmtree(tmp)
    ds = xr.open_dataset(OUT_NC).sortby("latitude")
    t = ds["t2m"] - 273.15
    clim = t.groupby("valid_time.month").mean("valid_time")  # (month, lat, lon)
    counties = load_counties()
    w = grid_weights(ds.latitude.values, ds.longitude.values, counties)
    rows = []
    for fips, wt in w.items():
        for m in range(1, 13):
            v = clim.sel(month=m).values
            rows.append({"county_fips": fips, "month": m, "t2m_clim_c": float((v * wt).sum() / wt.sum())})
    INTERIM.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(rows).to_parquet(INTERIM / "t2m_climatology_1991_2020.parquet", index=False)
    print(f"climatology: {len(rows)} county-months")


if __name__ == "__main__":
    main()
