"""County weights on the ERA5 0.25-degree grid.

Replaces v1's "nearest grid cell to the county centroid". For every California county
(Census 2023 cartographic boundaries, 58 counties) each grid cell gets the fraction of its
area inside the county, estimated by sampling a 10x10 sub-grid in each cell. Counties then
get an area-weighted mean and a max over cells with any coverage.
"""
import io
import urllib.request
import zipfile

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from config import BOUNDARIES

CENSUS_URL = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_500k.zip"
SHP = BOUNDARIES / "cb_2023_us_county_500k.shp"
SUB = 10  # sub-samples per cell side


def load_counties() -> gpd.GeoDataFrame:
    if not SHP.exists():
        BOUNDARIES.mkdir(parents=True, exist_ok=True)
        data = urllib.request.urlopen(urllib.request.Request(CENSUS_URL, headers={"User-Agent": "Mozilla/5.0"}),
                                      timeout=120).read()
        zipfile.ZipFile(io.BytesIO(data)).extractall(BOUNDARIES)
    gdf = gpd.read_file(SHP)
    ca = gdf[gdf["STATEFP"] == "06"].to_crs(4326).copy()
    ca["county_fips"] = ("06" + ca["COUNTYFP"]).astype(int)
    ca["county_name"] = ca["NAME"]
    ca["land_area_km2"] = ca["ALAND"] / 1e6
    return ca[["county_fips", "county_name", "land_area_km2", "geometry"]].sort_values("county_fips").reset_index(drop=True)


def grid_weights(lats: np.ndarray, lons: np.ndarray, counties: gpd.GeoDataFrame) -> dict[int, np.ndarray]:
    """{county_fips: weight array (nlat, nlon), values = fraction of cell inside county}."""
    dlat = abs(lats[1] - lats[0])
    dlon = abs(lons[1] - lons[0])
    off = (np.arange(SUB) + 0.5) / SUB - 0.5
    la = (lats[:, None] + off[None, :] * dlat).ravel()         # nlat*SUB
    lo = (lons[:, None] + off[None, :] * dlon).ravel()         # nlon*SUB
    LA, LO = np.meshgrid(la, lo, indexing="ij")
    out = {}
    for row in counties.itertuples():
        geom = row.geometry
        minx, miny, maxx, maxy = geom.bounds
        inside = np.zeros(LA.shape, dtype=bool)
        sel = (LO >= minx) & (LO <= maxx) & (LA >= miny) & (LA <= maxy)
        if sel.any():
            inside[sel] = shapely.contains_xy(geom, LO[sel], LA[sel])
        frac = inside.reshape(len(lats), SUB, len(lons), SUB).mean(axis=(1, 3))
        if frac.sum() == 0:  # tiny county: fall back to the cell containing its centroid
            c = geom.representative_point()
            frac[np.argmin(abs(lats - c.y)), np.argmin(abs(lons - c.x))] = 1.0
        out[int(row.county_fips)] = frac
    return out


def county_table() -> pd.DataFrame:
    return load_counties().drop(columns="geometry")
