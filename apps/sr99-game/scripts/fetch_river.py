"""Fetch the Mokelumne River centreline near SR-99 / I-5 from OpenStreetMap (Overpass API).

Writes src/data/mokelumne.json: the river's ways joined into one line, clipped to the game
map's longitude range and simplified (Douglas-Peucker) for drawing. Data © OpenStreetMap
contributors, ODbL 1.0. Run: python scripts/fetch_river.py [saved_overpass_response.json]
(Overpass is often busy; a saved response of the same query can be passed instead.)
"""
import json
import pathlib
import sys
import urllib.parse
import urllib.request

OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "data" / "mokelumne.json"
QUERY = ('[out:json][timeout:50];way["waterway"="river"]["name"="Mokelumne River"]'
         '(38.0,-121.55,38.30,-121.15);out geom;')
LON_RANGE = (-121.53, -121.11)  # the game map's extent (I-5 west edge to SR-99 east edge)
TOLERANCE = 0.0012  # degrees, about one screen pixel on the map


def join(ways):
    lines = [[(p["lon"], p["lat"]) for p in w["geometry"]] for w in ways]
    line = lines.pop(0)
    while lines:
        for i, l in enumerate(lines):
            if l[0] == line[-1]:
                line += l[1:]
            elif l[-1] == line[0]:
                line = l[:-1] + line
            else:
                continue
            lines.pop(i)
            break
        else:
            raise SystemExit("river ways do not connect")
    return line


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    norm = (dx * dx + dy * dy) ** 0.5 or 1e-12
    dists = [abs(dy * (x - x1) - dx * (y - y1)) / norm for x, y in pts[1:-1]]
    i = max(range(len(dists)), key=dists.__getitem__)
    if dists[i] <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: i + 2], tol)[:-1] + simplify(pts[i + 1:], tol)


def main():
    if len(sys.argv) > 1:
        ways = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))["elements"]
    else:
        ways = fetch()
    line = [p for p in join(ways) if LON_RANGE[0] <= p[0] <= LON_RANGE[1]]
    write(line)


def fetch():
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": QUERY}).encode(),
        headers={"User-Agent": "oact-sr99-game"},
    )
    return json.load(urllib.request.urlopen(req, timeout=90))["elements"]


def write(line):
    line = [[round(x, 5), round(y, 5)] for x, y in simplify(line, TOLERANCE)]
    OUT.write_text(json.dumps({
        "name": "Mokelumne River",
        "source": "OpenStreetMap waterway=river 'Mokelumne River' via Overpass API",
        "license": "© OpenStreetMap contributors, ODbL 1.0",
        "coordinates": line,
    }, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(line)} points)")


if __name__ == "__main__":
    main()
