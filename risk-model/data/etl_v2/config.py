"""Shared settings for the Dataset X v2 weather ETL.

Day definition: every "day" is a fixed-offset PST day (UTC-8, no daylight saving),
00:00-24:00 PST = 08:00 UTC to 08:00 UTC next day. Output date column: date_pst.
"""
import os
from pathlib import Path

# Working folder for downloads and intermediate files (large; never committed).
# Default: etl_v2/work/. Override with ETL_V2_WORKDIR=/some/path.
ROOT = Path(os.environ.get("ETL_V2_WORKDIR") or Path(__file__).resolve().parent / "work")
RAW = ROOT / "data" / "raw"
ERA5_RAW = RAW / "era5"
BOUNDARIES = RAW / "boundaries"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"

# Time span (Lena's audit, section 3.0)
SPINUP_START = "2018-09-01"     # rolling-feature spin-up only, not for training
TRAIN_START = "2018-10-01"      # WY2019
END = "2025-12-31"              # last PST day; needs ERA5 through 2026-01-01 08:00 UTC

PST_OFFSET_HOURS = 8            # PST = UTC - 8 (fixed)

# ERA5 download box (N, W, S, E), California plus a margin
AREA = [42.1, -124.6, 32.4, -114.0]

ERA5_VARIABLES = [
    "total_precipitation",                              # tp   (accum, m)
    "runoff",                                           # ro   (accum, m)
    "surface_runoff",                                   # sro  (accum, m)
    "10m_u_component_of_wind",                          # u10  (instant, m/s)
    "10m_v_component_of_wind",                          # v10  (instant, m/s)
    "10m_wind_gust_since_previous_post_processing",     # fg10 (max over previous hour, m/s)
    "2m_temperature",                                   # t2m  (instant, K)
    "volumetric_soil_water_layer_1",                    # swvl1 (instant, m3/m3, 0-7 cm)
    "vertical_integral_of_eastward_water_vapour_flux",  # viwve (instant, kg/m/s)
    "vertical_integral_of_northward_water_vapour_flux", # viwvn (instant, kg/m/s)
]

MS_TO_MPH = 2.236936
AR_IVT_THRESHOLD = 250.0        # kg/m/s
WET_DAY_MM = 1.0
CLIMATOLOGY_YEARS = (1991, 2020)
