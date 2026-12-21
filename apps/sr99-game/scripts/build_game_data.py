#!/usr/bin/env python3
"""
Build src/data/scenario.json for the SR-99 serious game.

Everything the game shows about January 16, 2023 comes from this file, and this file comes
only from committed public data, so every number on screen can be traced:

  apps/sr99-game/data/raw/sr99_jan2023/
                                    PeMS hourly speed/flow, station metadata, CHP incidents,
                                    CHP flood/closure dispatcher log, Caltrans Truck AADT
  risk-model/data/features/         OACT Dataset X (ERA5 + USGS, county-day)
  Caltrans SHN postmile layer       SR-99 and I-5 road geometry (downloaded, then embedded)
  apps/sr99-game/data/raw/sr99_jan2023/*_i5_*.csv
                                    I-5 hourly speeds and CHP incidents on January 16 (the
                                    alternate route's real status that day)

The decision rules, outcomes and scores are game design, not data. They come from the
team's v0.3 prototype and live in src/model/design.ts, not here.

Usage (from the repository root):
  python apps/sr99-game/scripts/build_game_data.py
"""
import json
import os
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RAW = os.path.join(REPO, "apps", "sr99-game", "data", "raw", "sr99_jan2023")
DATASET_X = os.path.join(REPO, "risk-model", "data", "features",
                         "california_risk_model_data_dec2022_mar2023.csv")
OUT = os.path.join(HERE, "..", "src", "data", "scenario.json")
CALTRANS = ("https://gisdata.dot.ca.gov/arcgis/rest/services/CHhighway/"
            "SHN_Postmiles_Tenth/FeatureServer/0/query")

DAY = "2023-01-16"
SLICE = (236.0, 298.0)          # SR-99 absolute postmile window drawn on the map
WOODBRIDGE_NB = 1006610         # observed station at the closure (100% observed)
TURNER_NB = 1068610             # neighbouring station, 0% observed (PeMS estimate)
I5_PM = (468.0, 522.0)          # I-5 absolute postmiles alongside the SR-99 slice
I5_RELIABLE_PCT = 50            # an I-5 sensor counts as reliable if every hour is >= 50% observed

# Replay steps: (id, CHP dispatcher log detail_id, short summary). Times, incident IDs and
# locations are read from the log, not typed here. The summaries paraphrase the log entry.
REPLAY = [
    ("flood_report", 85509700, "Acampo–Peltier", "Flooding reported approaching the northbound highway"),
    ("closure_record", None, "Frontage Road", "Closure incident opened; extent not yet established"),
    ("shutdown_request", 85512166, "Mokelumne River area", "Officer requested to shut down northbound SR-99"),
    ("ramp_restriction", 85512585, "Frontage Road", "Highway still open; only the Frontage Rd exit closed"),
    ("turner_ramp", 85514577, "Turner Road", "Turner Road on-ramp to northbound closed"),
    ("beckman_ramp", 85514795, "Beckman Road", "Beckman Road on-ramp to northbound closed"),
    ("lane_lock", 85515174, "Turner Road", "Northbound lanes reported closed at Turner"),
]
# Later log entries shown only in the debrief (after the decision has been made).
LATER = [
    ("southbound_diversion", 85518328, "Peltier Road", "Southbound traffic diverted off the highway"),
    ("clear_message", 85520039, "Turner area", "Closure-clear message; reopening extent uncertain"),
    ("diversion_issue", 85521127, "Peltier Road", "Diverted driver reported unable to reach Lower Sacramento Rd"),
    ("continued_flooding", 85521314, "Peltier area", "Roadway flooding reported; signs up"),
]
# Named places on the SR-99 slice, by absolute postmile (from PeMS station names / CHP).
# Beckman Rd: CHP entries name a "Beckman" on-ramp to NB SR-99; OpenStreetMap's Beckman Road
# meets the NB on-ramp PeMS lists at abs PM 267.27 (38.1441, -121.2607), just north of Turner Rd.
LANDMARKS = [
    ("Turner Rd", 267.1), ("Beckman Rd", 267.3), ("Frontage Rd", 267.6),
    ("Woodbridge Rd", 268.2),
    ("Acampo Rd", 269.5), ("Peltier Rd", 270.3),
]
CITIES = [
    ("Stockton", 37.9577, -121.2908), ("Lodi", 38.1302, -121.2724),
    ("Galt", 38.2546, -121.2999), ("Elk Grove", 38.4088, -121.3716),
    ("Sacramento", 38.5816, -121.4944),
]


def fetch_points(where):
    rows, offset = [], 0
    while True:
        q = urllib.parse.urlencode({
            "where": where, "outFields": "Route,County,Odometer,Direction",
            "returnGeometry": "true", "outSR": "4326", "f": "json",
            "resultOffset": offset, "resultRecordCount": 2000, "orderByFields": "OBJECTID"})
        req = urllib.request.Request(f"{CALTRANS}?{q}", headers={"User-Agent": "Mozilla/5.0"})
        d = json.load(urllib.request.urlopen(req, timeout=120))
        feats = d.get("features", [])
        rows += [{**f["attributes"], "lon": f["geometry"]["x"], "lat": f["geometry"]["y"]} for f in feats]
        offset += len(feats)
        if not feats or not d.get("exceededTransferLimit"):
            break
    return pd.DataFrame(rows)


def polyline(df):
    df = df.sort_values("Odometer").drop_duplicates("Odometer")
    return {"measures": df["Odometer"].round(3).tolist(),
            "coordinates": df[["lon", "lat"]].round(5).values.tolist()}


def utc_naive(ts):
    """Source timestamps are local (PST) with no zone; keep them as written, ISO-formatted."""
    return pd.Timestamp(ts).strftime("%Y-%m-%dT%H:%M:%S")


def main():
    # --- road geometry -----------------------------------------------------------------
    sr99 = fetch_points("Route=99 AND Direction='NB'")
    sr99 = sr99[sr99["Odometer"].between(*SLICE)]
    i5 = fetch_points("Route=5 AND Direction='NB' AND County IN ('SJ','SAC')")
    lat_lo = sr99["lat"].min() - 0.02
    lat_hi = sr99["lat"].max() + 0.02
    i5 = i5[i5["lat"].between(lat_lo, lat_hi)]

    # --- PeMS observations ---------------------------------------------------------------
    hourly = pd.read_csv(os.path.join(RAW, "station_hour_sr99_lodi_acampo_2023-01-15_16.csv"))
    hourly = hourly[hourly["timestamp"].str.startswith(DAY)]
    meta = pd.read_csv(os.path.join(RAW, "station_metadata_sr99.csv")).set_index("ID")

    def series(station):
        s = hourly[hourly["station"] == station].sort_values("timestamp")
        return [{"hour": int(t[11:13]), "speed_mph": round(float(v), 1), "flow": int(f),
                 "pct_observed": float(p)}
                for t, v, f, p in zip(s["timestamp"], s["avg_speed"], s["total_flow"], s["pct_observed"])]

    noon = hourly[hourly["timestamp"] == f"{DAY} 12:00:00"].copy()
    noon = noon.merge(meta[["Name", "Abs_PM"]], left_on="station", right_index=True)
    detector_contrast = [{
        "station": int(r.station), "name": r.Name, "direction": r.direction,
        "abs_pm": round(float(r.Abs_PM), 3), "pct_observed": float(r.pct_observed),
        "speed_mph": round(float(r.avg_speed), 1), "flow": int(r.total_flow)}
        for r in noon.sort_values(["direction", "Abs_PM"]).itertuples()]

    # --- CHP dispatcher log ----------------------------------------------------------------
    incidents = pd.read_csv(os.path.join(RAW, "chp_incidents_sr99_2023-01-09_16.csv")).set_index("incident_id")
    detail = pd.read_csv(os.path.join(RAW, "chp_incident_detail_sr99_flood_closure_2023-01-09_16.csv"))
    detail = detail.set_index("detail_id")

    def step(eid, det, place, summary):
        if det is None:
            inc = incidents.loc[21409663]
            return {"id": eid, "kind": "chp", "time": utc_naive(inc["timestamp"]),
                    "incident_id": 21409663, "detail_id": None, "place": place, "summary": summary,
                    "abs_pm": float(inc["abs_postmile"]), "source_type": inc["description"]}
        row = detail.loc[det]
        inc_id = int(row["incident_id"])
        return {"id": eid, "kind": "chp", "time": utc_naive(row["timestamp"]),
                "incident_id": inc_id, "detail_id": int(det), "place": place, "summary": summary,
                "abs_pm": float(incidents.loc[inc_id, "abs_postmile"]), "source_type": "CHP dispatcher log"}

    replay = [step(*r) for r in REPLAY]
    obs = {r["hour"]: r for r in series(WOODBRIDGE_NB)}
    pems_step = {"id": "noon_speed", "kind": "pems", "time": f"{DAY}T12:00:00", "station": WOODBRIDGE_NB,
                 "place": "Woodbridge Rd OC", "abs_pm": round(float(meta.loc[WOODBRIDGE_NB, "Abs_PM"]), 3),
                 "summary": f"Reported hourly speed {obs[12]['speed_mph']} mph; flow {obs[12]['flow']} vehicles",
                 "speed_mph": obs[12]["speed_mph"], "flow": obs[12]["flow"],
                 "source_type": "PeMS station hour (hour label, not exact event time)"}
    replay.insert(1, pems_step)
    later = [step(*r) for r in LATER]
    prior_floods = incidents[(incidents["description"].str.startswith("FLOOD")) &
                             (incidents["timestamp"].str.startswith("2023-01-15")) &
                             (incidents["location"].str.contains("Woodbridge", na=False))]

    # --- weather context (Dataset X, San Joaquin) ----------------------------------------
    x = pd.read_csv(DATASET_X)
    sj = x[x["county_name"] == "San Joaquin"].sort_values("date")
    window = sj[(sj["date"] >= "2023-01-02") & (sj["date"] <= "2023-01-15")]
    sm15 = float(sj.loc[sj["date"] == "2023-01-15", "soil_moisture_mean"].iloc[0])
    prior = sj[(sj["date"] >= "2022-12-01") & (sj["date"] <= "2023-01-15")]["soil_moisture_mean"].dropna()
    full = sj["soil_moisture_mean"].dropna()

    # --- I-5 on the same day: was the alternate route open and moving? ------------------
    i5_meta = pd.read_csv(os.path.join(RAW, "station_metadata_i5.csv")).set_index("ID")
    i5_hour = pd.read_csv(os.path.join(RAW, "station_hour_i5_stockton_sacramento_2023-01-16.csv"))
    i5_hour = i5_hour.merge(i5_meta[["Name", "Abs_PM"]], left_on="station", right_index=True)
    nb = i5_hour[i5_hour["direction"] == "N"].copy()
    nb["hour"] = nb["timestamp"].str[11:13].astype(int)
    min_obs = nb.groupby("station")["pct_observed"].min()
    reliable = nb[nb["station"].isin(min_obs[min_obs >= I5_RELIABLE_PCT].index)]
    by_hour = reliable.groupby("hour").agg(median=("avg_speed", "median"), low=("avg_speed", "min"),
                                           n=("station", "nunique"))
    slow = reliable.sort_values("avg_speed").iloc[0]
    i5_chp = pd.read_csv(os.path.join(RAW, "chp_incidents_i5_stockton_sacramento_2023-01-16.csv"))
    i5_floods = i5_chp[i5_chp["description"].str.contains("FLOOD", na=False)]
    i5_status = {
        "day": DAY,
        "abs_pm_range": list(I5_PM),
        "stations_mainline": int(i5_hour["station"].nunique()),
        "stations_reporting": int(i5_hour.loc[i5_hour["pct_observed"] > 0, "station"].nunique()),
        "stations_reliable_nb": int(reliable["station"].nunique()),
        "reliable_rule": f"Northbound sensors with at least {I5_RELIABLE_PCT}% real readings in every hour",
        "nb_hourly": [{"hour": int(h), "median_speed_mph": round(float(r["median"]), 1),
                       "min_speed_mph": round(float(r["low"]), 1), "stations": int(r["n"])}
                      for h, r in by_hour.iterrows()],
        "slowest": {"station": int(slow["station"]), "name": slow["Name"].strip(),
                    "abs_pm": round(float(slow["Abs_PM"]), 3), "hour": int(slow["hour"]),
                    "speed_mph": round(float(slow["avg_speed"]), 1)},
        "chp_incidents": int(len(i5_chp)),
        "chp_closures": int(i5_chp["description"].str.contains("CLOSURE", na=False).sum()),
        "flood_reports": [{"incident_id": int(r.incident_id), "time": utc_naive(r.timestamp),
                           "location": r.location} for r in i5_floods.itertuples()],
        "note": "January 16, 2023 was Martin Luther King Jr. Day, so traffic may have been lighter "
                "than on a usual Monday.",
    }

    # --- freight context (Truck AADT 2024 file; 2023 row nearest the closure) ------------
    aadt = pd.read_csv(os.path.join(RAW, "truck_aadt_sr99_2021-2024.csv"))
    a23 = aadt[(aadt["YEAR"] == 2023) & aadt["abs_pm_est"].notna()].copy()
    a23["d"] = (a23["abs_pm_est"] - 268.2).abs()
    near = a23.sort_values("d").iloc[0]

    scenario = {
        "$comment": "Generated by scripts/build_game_data.py from committed OACT data and the "
                    "Caltrans SHN postmile layer. Do not edit by hand.",
        "scenario_id": "sr99_lodi_acampo_20230116",
        "time_note": "Source timestamps are as recorded (Pacific local time, no zone given). "
                     "PeMS times are hour labels.",
        "map": {
            "sr99": polyline(sr99), "i5": polyline(i5),
            "cities": [{"name": n, "lat": la, "lon": lo} for n, la, lo in CITIES],
            "landmarks": [{"name": n, "abs_pm": m} for n, m in LANDMARKS],
            "closure_span": {"begin_abs_pm": 267.0, "end_abs_pm": 270.3,
                             "note": "Turner Rd to Peltier Rd, northbound; from CHP report locations"},
        },
        "replay": replay,
        "later_reports": later,
        "observations": {"woodbridge_nb": series(WOODBRIDGE_NB), "turner_nb": series(TURNER_NB)},
        "detector_contrast_noon": detector_contrast,
        "weather": {
            "county": "San Joaquin",
            "ar_days": int(window["AR_category"].notna().sum()), "window_days": int(len(window)),
            "prior_flood_reports": [{"incident_id": int(i), "time": utc_naive(r["timestamp"]),
                                     "location": r["location"]} for i, r in prior_floods.iterrows()],
            "soil_moisture_jan15": round(sm15, 4),
            "soil_moisture_pct_prior_window": round(100 * float((prior <= sm15).mean()), 2),
            "soil_moisture_prior_n": int(len(prior)),
            "soil_moisture_pct_full_period": round(100 * float((full <= sm15).mean()), 2),
            "soil_moisture_full_n": int(len(full)),
            # Share of days strictly drier than January 15 (January 15 itself not counted);
            # this is what "wetter than about N%" in the game means.
            "soil_moisture_wetter_than_pct_prior_window": round(100 * float((prior < sm15).mean()), 2),
            "soil_moisture_wetter_than_pct_full_period": round(100 * float((full < sm15).mean()), 2),
        },
        "i5_status": i5_status,
        "freight": {"year": 2023, "location": near["DESCRIPTION"], "abs_pm": round(float(near["abs_pm_est"]), 2),
                    "truck_aadt": int(near["TOT_TRK_AADT"]), "truck_share_pct": float(near["TRK_PERCENT_TOT"]),
                    "note": "Annual estimate, not a count of trucks affected by the flood"},
        "sources": [
            "apps/sr99-game/data/raw/sr99_jan2023/station_hour_sr99_lodi_acampo_2023-01-15_16.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/station_metadata_sr99.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/chp_incidents_sr99_2023-01-09_16.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/chp_incident_detail_sr99_flood_closure_2023-01-09_16.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/truck_aadt_sr99_2021-2024.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/station_metadata_i5.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/station_hour_i5_stockton_sacramento_2023-01-16.csv",
            "apps/sr99-game/data/raw/sr99_jan2023/chp_incidents_i5_stockton_sacramento_2023-01-16.csv",
            "risk-model/data/features/california_risk_model_data_dec2022_mar2023.csv",
            "Caltrans SHN Postmiles Tenth (gisdata.dot.ca.gov), SR-99 and I-5 geometry",
            "Mokelumne River: © OpenStreetMap contributors (ODbL 1.0), openstreetmap.org/copyright",
        ],
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as fh:
        json.dump(scenario, fh, indent=1)
    print(f"wrote {os.path.relpath(OUT, REPO)}: SR-99 {len(scenario['map']['sr99']['measures'])} pts, "
          f"I-5 {len(scenario['map']['i5']['measures'])} pts, {len(replay)} replay steps, "
          f"{len(later)} later reports")
    for s in replay:
        print(f"  {s['time'][11:16]}  {s['id']:18s} {s['summary']}")
    i = scenario["i5_status"]
    at15 = next(h for h in i["nb_hourly"] if h["hour"] == 15)
    print(f"  I-5: {i['chp_incidents']} CHP incidents, {i['chp_closures']} closures, "
          f"{i['stations_reliable_nb']} reliable NB sensors, median {at15['median_speed_mph']} mph at 15:00, "
          f"slowest {i['slowest']['speed_mph']} mph at {i['slowest']['name']} {i['slowest']['hour']}:00")
    w = scenario["weather"]
    print(f"  weather: {w['ar_days']}/{w['window_days']} AR days, soil moisture "
          f"{w['soil_moisture_pct_prior_window']} pct (n={w['soil_moisture_prior_n']})")


if __name__ == "__main__":
    main()
