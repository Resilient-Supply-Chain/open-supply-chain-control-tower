"""Download real road geometry for the dashboard's corridor overlay.

Source: Caltrans State Highway Network, postmiles at 0.1-mile spacing
(SHN_Postmiles_Tenth, gisdata.dot.ca.gov). For each route the script keeps one
travel direction of the mainline (no suffix routes), orders the points by
odometer, splits the line where the route has a gap, simplifies it, and writes
apps/dashboard/data/highways_caltrans.geojson.

Run from anywhere (stdlib only, needs network):
    python apps/dashboard/tools/fetch_caltrans_highways.py
The output is committed, so builds never need the network.
"""

import json
import math
import os
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(REPO, "apps", "dashboard", "data", "highways_caltrans.geojson")
URL = ("https://gisdata.dot.ca.gov/arcgis/rest/services/CHhighway/"
       "SHN_Postmiles_Tenth/FeatureServer/0/query")

# id, route number, display name, type, travel direction to keep
ROUTES = [
    ("I-5", 5, "Interstate 5", "interstate", "NB"),
    ("US-101", 101, "US Route 101", "us_route", "NB"),
    ("I-80", 80, "Interstate 80", "interstate", "EB"),
    ("CA-99", 99, "California State Route 99", "state_route", "NB"),
    ("I-10", 10, "Interstate 10", "interstate", "EB"),
    ("I-15", 15, "Interstate 15", "interstate", "NB"),
    ("CA-68", 68, "California State Route 68", "state_route", "EB"),
    ("CA-1", 1, "California State Route 1 (Pacific Coast Highway)", "state_route", "NB"),
]

GAP_MILES = 1.0        # odometer jump that starts a new line part
JUMP_KM = 2.0          # spatial jump between consecutive postmiles that does the same
TOLERANCE_KM = 0.25    # Douglas-Peucker tolerance


def query(params):
    q = urllib.parse.urlencode({**params, "f": "json"})
    req = urllib.request.Request(f"{URL}?{q}", headers={"User-Agent": "oact-dashboard-data/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def fetch_route(route, direction):
    where = (f"Route={route} AND (RteSuffix IS NULL OR RteSuffix='') "
             f"AND Direction='{direction}' AND AlignCode LIKE 'Right%'")
    rows, offset = [], 0
    while True:
        d = query({
            "where": where, "outFields": "Odometer,County", "returnGeometry": "true",
            "outSR": "4326", "orderByFields": "Odometer", "resultOffset": offset,
            "resultRecordCount": 2000,
        })
        feats = d.get("features", [])
        rows += [(f["attributes"]["Odometer"], f["geometry"]["x"], f["geometry"]["y"]) for f in feats]
        if not d.get("exceededTransferLimit") and len(feats) < 2000:
            break
        offset += len(feats)
    rows = sorted({r[0]: r for r in rows if r[0] is not None}.values())
    return rows


def km(a, b):
    # equirectangular distance, fine at this scale
    x = math.radians(b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    y = math.radians(b[1] - a[1])
    return 6371 * math.hypot(x, y)


def point_seg_km(p, a, b):
    if a == b:
        return km(p, a)
    # project in a local flat frame around a
    kx = 111.32 * math.cos(math.radians(a[1]))
    ky = 110.57
    ax, ay = 0.0, 0.0
    bx, by = (b[0] - a[0]) * kx, (b[1] - a[1]) * ky
    px, py = (p[0] - a[0]) * kx, (p[1] - a[1]) * ky
    t = max(0.0, min(1.0, (px * bx + py * by) / (bx * bx + by * by)))
    return math.hypot(px - t * bx, py - t * by)


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = 0.0, None
        for k in range(i + 1, j):
            d = point_seg_km(pts[k], pts[i], pts[j])
            if d > best:
                best, idx = d, k
        if idx is not None and best > tol:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    return [p for p, k in zip(pts, keep) if k]


def main():
    features = []
    for rid, route, name, rtype, direction in ROUTES:
        rows = fetch_route(route, direction)
        parts, cur, last = [], [], None
        prev = None
        for odo, x, y in rows:
            pt = (round(x, 5), round(y, 5))
            # Postmiles are 0.1 mi apart; a large odometer or spatial jump is a
            # gap in the route (e.g. unconstructed or relinquished sections).
            if last is not None and (odo - last > GAP_MILES or km(prev, pt) > JUMP_KM):
                if len(cur) > 1:
                    parts.append(cur)
                cur = []
            cur.append(pt)
            last, prev = odo, pt
        if len(cur) > 1:
            parts.append(cur)
        lines = [simplify(p, TOLERANCE_KM) for p in parts]
        lines = [[list(pt) for pt in line] for line in lines if len(line) > 1]
        n = sum(len(line) for line in lines)
        print(f"{rid}: {len(rows)} postmiles -> {len(lines)} part(s), {n} vertices")
        features.append({
            "type": "Feature",
            "properties": {"id": rid, "name": name, "type": rtype, "route": route},
            "geometry": {"type": "MultiLineString", "coordinates": lines},
        })
    out = {
        "type": "FeatureCollection",
        "source": "Caltrans State Highway Network, SHN_Postmiles_Tenth (gisdata.dot.ca.gov), "
                  "mainline, one travel direction, simplified to 0.25 km. Generated by "
                  "apps/dashboard/tools/fetch_caltrans_highways.py; do not edit by hand.",
        "features": features,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {os.path.relpath(OUT, REPO)} ({os.path.getsize(OUT) // 1024} KB)")


if __name__ == "__main__":
    main()
