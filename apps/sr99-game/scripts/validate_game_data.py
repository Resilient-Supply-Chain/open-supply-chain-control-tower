"""
Independent check of the SR-99 game's data: recompute every historical number the game shows
straight from the committed raw files, with the standard library only (no pandas, no code shared
with build_game_data.py), and compare with src/data/scenario.json and the UI's own wording.

  python apps/sr99-game/scripts/validate_game_data.py

Prints one line per check (PASS / FAIL) and the CHP log text behind each replay summary, so a
person can judge the paraphrase. Exits 1 if any check fails.
"""
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RAW = os.path.join(REPO, "apps", "sr99-game", "data", "raw", "sr99_jan2023")
SCEN = json.load(open(os.path.join(HERE, "..", "src", "data", "scenario.json"), encoding="utf-8"))
WEATHER = os.path.join(REPO, "risk-model", "data", "features", "california_risk_model_data_dec2022_mar2023.csv")

fails = 0


def check(name, got, want, tol=0.0):
    global fails
    ok = (abs(float(got) - float(want)) <= tol) if isinstance(want, (int, float)) and not isinstance(want, bool) else got == want
    fails += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {name}: game={want!r} raw={got!r}")


def rows(name):
    with open(os.path.join(RAW, name), encoding="utf-8") as f:
        return list(csv.DictReader(f))


def iso(ts):
    """CHP detail uses MM/DD/YYYY HH:MM:SS; incidents use YYYY-MM-DD HH:MM:SS."""
    if "/" in ts[:5]:
        m, d, rest = ts.split("/", 2)
        y, t = rest.split(" ")
        return f"{y}-{m}-{d}T{t}"
    return ts.replace(" ", "T")


incidents = {r["incident_id"]: r for r in rows("chp_incidents_sr99_2023-01-09_16.csv")}
detail = {r["detail_id"]: r for r in rows("chp_incident_detail_sr99_flood_closure_2023-01-09_16.csv")}
hourly = rows("station_hour_sr99_lodi_acampo_2023-01-15_16.csv")
meta = {r["ID"]: r for r in rows("station_metadata_sr99.csv")}

print("== Replay and later CHP reports (time, incident, location)")
for st in SCEN["replay"] + SCEN["later_reports"]:
    if st["kind"] != "chp":
        continue
    inc = incidents[str(st["incident_id"])]
    if st["detail_id"]:
        d = detail[str(st["detail_id"])]
        check(f"{st['id']} time", iso(d["timestamp"]), st["time"])
        check(f"{st['id']} incident", d["incident_id"], str(st["incident_id"]))
        print(f"      log text: {d['entry'][:160]}")
    else:
        check(f"{st['id']} time (incident opened)", iso(inc["timestamp"]), st["time"])
        print(f"      incident: {inc['description']} · {inc['location']}")
    check(f"{st['id']} abs postmile", float(inc["abs_postmile"]), st["abs_pm"], 0.001)
    print(f"      summary shown: {st['summary']}")

print("\n== PeMS hourly series, January 16 (both stations, 24 hours)")
day = [r for r in hourly if r["timestamp"].startswith("2023-01-16")]
for key, station in (("woodbridge_nb", "1006610"), ("turner_nb", "1068610")):
    raw = sorted((r for r in day if r["station"] == station), key=lambda r: r["timestamp"])
    game = SCEN["observations"][key]
    check(f"{key} hours", len(raw), len(game))
    bad = [g["hour"] for g, r in zip(game, raw)
           if int(r["timestamp"][11:13]) != g["hour"] or abs(float(r["avg_speed"]) - g["speed_mph"]) > 0.051
           or int(float(r["total_flow"])) != g["flow"] or float(r["pct_observed"]) != g["pct_observed"]]
    check(f"{key} every hour matches (speed, flow, % observed)", bad, [])

pems = next(s for s in SCEN["replay"] if s["kind"] == "pems")
noon = next(r for r in day if r["station"] == "1006610" and r["timestamp"].endswith("12:00:00"))
check("replay step 2 speed at noon", round(float(noon["avg_speed"]), 1), pems["speed_mph"], 0.001)
check("replay step 2 flow at noon", int(float(noon["total_flow"])), pems["flow"])
check("replay step 2 station postmile", round(float(meta["1006610"]["Abs_PM"]), 3), pems["abs_pm"], 0.001)
check("Woodbridge NB station is 100% observed at noon", float(noon["pct_observed"]), 100.0)

print("\n== Noon detector table (debrief)")
noon_rows = [r for r in day if r["timestamp"].endswith("12:00:00")]
check("stations at noon", len(noon_rows), len(SCEN["detector_contrast_noon"]))
for g in SCEN["detector_contrast_noon"]:
    r = next(x for x in noon_rows if x["station"] == str(g["station"]))
    m = meta[str(g["station"])]
    same = (m["Name"] == g["name"] and r["direction"] == g["direction"]
            and abs(float(m["Abs_PM"]) - g["abs_pm"]) < 0.001 and float(r["pct_observed"]) == g["pct_observed"]
            and abs(float(r["avg_speed"]) - g["speed_mph"]) < 0.051 and int(float(r["total_flow"])) == g["flow"])
    check(f"station {g['station']} ({g['name']})", same, True)
zero = sum(1 for g in SCEN["detector_contrast_noon"] if g["pct_observed"] == 0)
print(f"      -> {zero} of {len(noon_rows)} stations had 0% observed at noon (debrief says the same count)")

print("\n== Debrief sentences")
wb = {g["hour"]: g for g in SCEN["observations"]["woodbridge_nb"]}
print(f"      'At 17:00 the speed read {wb[17]['speed_mph']} mph, but only {wb[17]['flow']} vehicles passed'")
lo = min(wb.values(), key=lambda g: g["speed_mph"])
print(f"      lowest Woodbridge NB hour: {lo['hour']}:00 at {lo['speed_mph']} mph; "
      f"same hour Jan 15: {next(float(r['avg_speed']) for r in hourly if r['station'] == '1006610' and r['timestamp'] == '2023-01-15 %02d:00:00' % lo['hour'])} mph")

print("\n== Prior flooding reports (OACT card: 'flooding reports at the Woodbridge Rd off-ramp on January 15')")
prior = [r for r in incidents.values() if r["description"].startswith("FLOOD")
         and r["timestamp"].startswith("2023-01-15") and "Woodbridge" in r["location"]]
check("count", len(prior), len(SCEN["weather"]["prior_flood_reports"]))
for r in prior:
    print(f"      {r['incident_id']} {r['timestamp']} {r['description']} · {r['location']}")

print("\n== Weather context (ERA5-derived county-day data, San Joaquin)")
with open(WEATHER, encoding="utf-8") as f:
    sj = sorted((r for r in csv.DictReader(f) if r["county_name"] == "San Joaquin"), key=lambda r: r["date"])
w = SCEN["weather"]
win = [r for r in sj if "2023-01-02" <= r["date"] <= "2023-01-15"]
check("window days (Jan 2-15)", len(win), w["window_days"])
check("days with an AR category", sum(1 for r in win if r["AR_category"]), w["ar_days"])
print("      AR days by category: " + ", ".join(f"{r['date'][5:]}={r['AR_category'] or '-'}({float(r['IVT_max']):.0f})" for r in win))
sm15 = float(next(r for r in sj if r["date"] == "2023-01-15")["soil_moisture_mean"])
check("soil moisture Jan 15", round(sm15, 3), w["soil_moisture_jan15"], 0.0005)
prior_sm = [float(r["soil_moisture_mean"]) for r in sj if "2022-12-01" <= r["date"] <= "2023-01-15" and r["soil_moisture_mean"]]
full_sm = [float(r["soil_moisture_mean"]) for r in sj if r["soil_moisture_mean"]]
check("prior-window n", len(prior_sm), w["soil_moisture_prior_n"])
check("prior-window percentile", round(100 * sum(v <= sm15 for v in prior_sm) / len(prior_sm), 2), w["soil_moisture_pct_prior_window"], 0.01)
check("full-period n", len(full_sm), w["soil_moisture_full_n"])
check("full-period percentile", round(100 * sum(v <= sm15 for v in full_sm) / len(full_sm), 2), w["soil_moisture_pct_full_period"], 0.01)
check("prior-window wetter-than share (Jan 15 not counted; shown in the game)",
      round(100 * sum(v < sm15 for v in prior_sm) / len(prior_sm), 2), w["soil_moisture_wetter_than_pct_prior_window"], 0.01)
check("full-period wetter-than share (Jan 15 not counted; shown in the game)",
      round(100 * sum(v < sm15 for v in full_sm) / len(full_sm), 2), w["soil_moisture_wetter_than_pct_full_period"], 0.01)

print("\n== Freight context (Caltrans Truck AADT)")
fr = SCEN["freight"]
aadt = [r for r in rows("truck_aadt_sr99_2021-2024.csv") if r["YEAR"] == "2023" and r["abs_pm_est"]]
near = min(aadt, key=lambda r: abs(float(r["abs_pm_est"]) - 268.2))
check("nearest 2023 count location", near["DESCRIPTION"], fr["location"])
check("truck AADT", int(near["TOT_TRK_AADT"]), fr["truck_aadt"])
check("truck share %", float(near["TRK_PERCENT_TOT"]), fr["truck_share_pct"], 0.001)
print(f"      count year code: EST_YEAR={near['EST_YEAR']} EST_CODE={near['EST_CODE']} (E = estimated, V = verified count)")

print("\n== Map landmarks vs PeMS station names (absolute postmile)")
for lm in SCEN["map"]["landmarks"]:
    word = lm["name"].split()[0]
    hits = sorted({(round(float(m["Abs_PM"]), 2), m["Name"]) for m in meta.values()
                   if word.lower() in m["Name"].lower() and 265 < float(m["Abs_PM"]) < 272})
    print(f"      {lm['name']:<14} game {lm['abs_pm']:<6}  PeMS: " + ("; ".join(f"{p} {n}" for p, n in hits[:3]) or "none"))

print("\n== I-5 on January 16 (alternate route; debrief panel and I-5 ending wording)")
i5 = SCEN["i5_status"]
i5_meta = {r["ID"]: r for r in rows("station_metadata_i5.csv")}
i5_hour = rows("station_hour_i5_stockton_sacramento_2023-01-16.csv")
i5_chp = rows("chp_incidents_i5_stockton_sacramento_2023-01-16.csv")
check("I-5 mainline sensors on the stretch", len({r["station"] for r in i5_hour}), i5["stations_mainline"])
check("I-5 sensors with any real readings", len({r["station"] for r in i5_hour if float(r["pct_observed"]) > 0}),
      i5["stations_reporting"])
nb = [r for r in i5_hour if r["direction"] == "N"]
by_station = {}
for r in nb:
    by_station.setdefault(r["station"], []).append(r)
reliable = {k for k, v in by_station.items() if len(v) == 24 and min(float(x["pct_observed"]) for x in v) >= 50}
check("reliable NB sensors (>= 50% observed every hour)", len(reliable), i5["stations_reliable_nb"])
bad = []
for h in i5["nb_hourly"]:
    sp = sorted(float(r["avg_speed"]) for r in nb if r["station"] in reliable and int(r["timestamp"][11:13]) == h["hour"])
    med = (sp[len(sp) // 2] if len(sp) % 2 else (sp[len(sp) // 2 - 1] + sp[len(sp) // 2]) / 2)
    if abs(med - h["median_speed_mph"]) > 0.051 or abs(sp[0] - h["min_speed_mph"]) > 0.051 or len(sp) != h["stations"]:
        bad.append(h["hour"])
check("I-5 NB median and minimum speed every hour", bad, [])
slow = min((r for r in nb if r["station"] in reliable), key=lambda r: float(r["avg_speed"]))
check("slowest reliable NB reading (station)", int(slow["station"]), i5["slowest"]["station"])
check("slowest reliable NB reading (mph)", round(float(slow["avg_speed"]), 1), i5["slowest"]["speed_mph"], 0.001)
check("slowest reading postmile", round(float(i5_meta[slow["station"]]["Abs_PM"]), 3), i5["slowest"]["abs_pm"], 0.001)
check("CHP incidents on I-5 that day", len(i5_chp), i5["chp_incidents"])
check("CHP closures on I-5 that day", sum("CLOSURE" in r["description"] for r in i5_chp), i5["chp_closures"])
check("I-5 flooding reports", [r["location"] for r in i5_chp if "FLOOD" in r["description"]],
      [f["location"] for f in i5["flood_reports"]])
for r in i5_chp:
    print(f"      {r['timestamp'][11:16]} {r['description']:<32} {r['location']}")

span = SCEN["map"]["closure_span"]
print(f"\n== Closure span on the map: abs PM {span['begin_abs_pm']}-{span['end_abs_pm']}")
print(f"\n{'ALL CHECKS PASSED' if not fails else f'{fails} CHECK(S) FAILED'}")
sys.exit(1 if fails else 0)
