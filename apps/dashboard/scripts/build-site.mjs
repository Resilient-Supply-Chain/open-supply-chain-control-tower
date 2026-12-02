// Assembles the static site in ./site from public/, the compiled client and the
// repository data files. Run after `tsc` (see `npm run build`).
//
// The output is a plain static folder: any static host (Vercel, GitHub Pages,
// S3) can serve it, and `node dist/server.js` serves the same folder locally or
// in Docker.
//
// Data inputs, relative to the repository root:
//   data/input/registered_provider/OSCCT_risk_model/power_outage/dec2022_mar2023/
//     OSCCT_risk_predict_model.csv   per county-day: model outage likelihood
//                                    (predicted_risk_score), observed outage
//                                    flag and customers (EAGLE-I), and the
//                                    conditional-impact estimate where an
//                                    outage was observed
//   Asset_Data_Team/risk_model/california_risk_model_data_dec2022_mar2023.csv
//                                    per county-day model inputs (ERA5, USGS)
//   data/input/highways_caltrans.geojson   Caltrans SHN road geometry
//   public/ca-counties.geojson       county boundaries
//
// Outputs:
//   site/data/dates.json           replay window, default day, display thresholds
//   site/data/risks/<date>.json    one record per county for that day
//   site/data/highways.json        each highway split into runs by county

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
// apps/dashboard/scripts -> repository root. In the Docker build stage the app
// lives at /app and the data files are copied under /repo (OACT_REPO_ROOT).
const repoRoot = process.env.OACT_REPO_ROOT || path.resolve(appDir, '../..');
const siteDir = path.join(appDir, 'site');

const PREDICTIONS_CSV = path.join(
    repoRoot,
    'data/input/registered_provider/OSCCT_risk_model/power_outage/dec2022_mar2023/OSCCT_risk_predict_model.csv'
);
const FEATURES_CSV = path.join(repoRoot, 'Asset_Data_Team/risk_model/california_risk_model_data_dec2022_mar2023.csv');
const HIGHWAYS = path.join(repoRoot, 'data/input/highways_caltrans.geojson');
const COUNTIES = path.join(appDir, 'public/ca-counties.geojson');
const DEFAULT_DATE = '2023-01-07';

// Thresholds used to name a county-day's leading hazard. They label the
// observed conditions for the reader; they are not model parameters.
const WIND_GUST_MPH = 40;     // infrastructure stress per the feature guideline
const STREAMFLOW_PCT = 90;    // "high flow" per the feature guideline
const STRONG_AR = 3;          // AR3+ on the Ralph scale

// ---------------- helpers ----------------

function readCsv(file) {
    const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/).filter(l => l.trim());
    const header = lines[0].split(',');
    return lines.slice(1).map(line => {
        const cols = line.split(',');
        const row = {};
        header.forEach((h, i) => { row[h] = cols[i] ?? ''; });
        return row;
    });
}
function num(v) {
    if (v === undefined || v === '' || v === 'nan' || v === 'NaN') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}
function round(v, digits) {
    if (v === null) return null;
    const f = 10 ** digits;
    return Math.round(v * f) / f;
}
function percentile(values, p) {
    const s = values.filter(v => v !== null).sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}
function copyDir(src, dest) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dest, entry.name);
        if (entry.isDirectory()) copyDir(s, d);
        else fs.copyFileSync(s, d);
    }
}
function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value));
}

// Point-in-polygon over county outer rings ([lng, lat]).
function pointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

// ---------------- assemble static files ----------------

fs.rmSync(siteDir, { recursive: true, force: true });
copyDir(path.join(appDir, 'public'), siteDir);

fs.mkdirSync(path.join(siteDir, 'js'), { recursive: true });
fs.copyFileSync(path.join(appDir, 'dist/client.js'), path.join(siteDir, 'js/client.js'));

// Leaflet is served from the site itself, so the page needs no third-party
// script CDN (map tiles still come from the tile provider).
const leafletDist = path.join(appDir, 'node_modules/leaflet/dist');
const vendorDir = path.join(siteDir, 'vendor/leaflet');
fs.mkdirSync(vendorDir, { recursive: true });
fs.copyFileSync(path.join(leafletDist, 'leaflet.js'), path.join(vendorDir, 'leaflet.js'));
fs.copyFileSync(path.join(leafletDist, 'leaflet.css'), path.join(vendorDir, 'leaflet.css'));
copyDir(path.join(leafletDist, 'images'), path.join(vendorDir, 'images'));

// ---------------- counties ----------------

const countyGeo = JSON.parse(fs.readFileSync(COUNTIES, 'utf-8'));
const counties = countyGeo.features.map(f => {
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    return { name: f.properties.name, rings: polys.map(p => p[0]) };
});
const countyNames = counties.map(c => c.name).sort();

function countyAt(lng, lat) {
    for (const c of counties) if (c.rings.some(r => pointInRing(lng, lat, r))) return c.name;
    return null;
}

// ---------------- per county-day records ----------------

const key = (county, date) => `${county}|${date}`;

const predictions = new Map();
for (const r of readCsv(PREDICTIONS_CSV)) predictions.set(key(r.county_name, r.date), r);

const features = new Map();
for (const r of readCsv(FEATURES_CSV)) features.set(key(r.county_name, r.date), r);

// Rainfall is shown only relative to the replay period (percentile of all
// county-day 72-h totals), not in mm: the ERA5 totals in the features file look
// far lower than gauge totals for the same storms and are being checked by the
// data team.
const HEAVY_RAIN_PCT = 95;
const precip72 = [...features.values()].map(r => num(r.Precip_72h)).filter(v => v !== null).sort((a, b) => a - b);
const HEAVY_RAIN_72H = percentile(precip72, HEAVY_RAIN_PCT / 100);
function rainPct(v) {
    // Share of county-days in the period with a 72-h total at or below v.
    if (v === null) return null;
    let lo = 0, hi = precip72.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (precip72[mid] <= v) lo = mid + 1; else hi = mid; }
    // Capped at 99 so the wettest day reads "99th", not "100th".
    return Math.min(99, Math.round((100 * lo) / precip72.length));
}
function ordinal(v) {
    const s = v % 100 >= 11 && v % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[v % 10] || 'th';
    return `${v}${s}`;
}

function hazards(f) {
    // Observed conditions above the display thresholds, strongest first.
    const out = [];
    if (!f) return out;
    const ar = f.AR_category && /^AR(\d)$/.exec(f.AR_category);
    if (num(f.Flood_stage_exceed) === 1) out.push('River gauge above flood stage');
    if ((num(f.Wind_gust_max) ?? 0) >= WIND_GUST_MPH) out.push(`Damaging wind gusts (${Math.round(num(f.Wind_gust_max))} mph)`);
    if (ar && Number(ar[1]) >= STRONG_AR) out.push(`Strong atmospheric river (${f.AR_category})`);
    if ((num(f.Precip_72h) ?? 0) >= HEAVY_RAIN_72H && (num(f.Precip_72h) ?? 0) > 0) out.push(`Heavy 72-h rain (top ${100 - HEAVY_RAIN_PCT}% of the period)`);
    if ((num(f.Streamflow_pct) ?? 0) >= STREAMFLOW_PCT) out.push(`High streamflow (${ordinal(Math.round(num(f.Streamflow_pct)))} pct)`);
    if (ar && Number(ar[1]) < STRONG_AR) out.push(`Atmospheric river (${f.AR_category})`);
    return out;
}

const dates = [...new Set([...predictions.values()].map(r => r.date))].sort();

for (const date of dates) {
    const records = countyNames.map(county => {
        const p = predictions.get(key(county, date));
        const f = features.get(key(county, date));
        const score = p ? num(p.predicted_risk_score) : null;
        const outage = p ? num(p['risk score']) === 1 : false;
        return {
            county,
            date,
            risk_score: score === null ? 0 : round(score, 2),
            has_score: score !== null,
            hazards: hazards(f),
            obs: f ? {
                ar_category: f.AR_category || null,
                ivt_max: round(num(f.IVT_max), 0),          // kg/m/s, ERA5
                // 72-h rain as a percentile of the period; null = no data, 0 rain -> rain_72h_dry
                rain_72h_pct: rainPct(num(f.Precip_72h)),
                rain_72h_dry: num(f.Precip_72h) === 0,
                wind_gust_max: round(num(f.Wind_gust_max), 0), // mph, ERA5
                streamflow_pct: round(num(f.Streamflow_pct), 0), // USGS NWIS
                flood_stage: num(f.Flood_stage_exceed) === 1,    // USGS gauge
                ar_days_7d: num(f.AR_count_7d),
                wet_days_10d: num(f.Wet_days_10),
            } : null,
            // Hindsight: what EAGLE-I recorded for this county-day. Not shown in
            // the page for now; kept so a hindsight view can be added back. The
            // impact model was only run on county-days with a recorded outage.
            hindsight: {
                outage,
                customers: outage ? round(num(p.actual_total_customers), 0) : null,
                model_customers: outage ? round(num(p.pred_total_customers_xgb), 0) : null,
            },
        };
    });
    // Rank by likelihood within the day (1 = highest).
    [...records].sort((a, b) => b.risk_score - a.risk_score).forEach((r, i) => { r.rank = i + 1; });
    writeJson(path.join(siteDir, 'data/risks', `${date}.json`), records);
}

writeJson(path.join(siteDir, 'data/dates.json'), {
    dates,
    default: dates.includes(DEFAULT_DATE) ? DEFAULT_DATE : dates[0],
    counties: countyNames.length,
    thresholds: {
        high: 0.8, moderate: 0.3,
        wind_gust_mph: WIND_GUST_MPH, streamflow_pct: STREAMFLOW_PCT,
        heavy_rain_pct: HEAVY_RAIN_PCT, strong_ar: `AR${STRONG_AR}`,
    },
});

// ---------------- highways split by county ----------------

const hwyGeo = JSON.parse(fs.readFileSync(HIGHWAYS, 'utf-8'));
const highways = hwyGeo.features.map(f => {
    const runs = [];
    for (const line of f.geometry.coordinates) {
        let run = null;
        for (const [lng, lat] of line) {
            const county = countyAt(lng, lat) ?? run?.county ?? null;
            if (!run || county !== run.county) {
                // Share the boundary vertex so consecutive runs stay connected.
                const start = run ? [run.coords[run.coords.length - 1]] : [];
                if (run && run.coords.length > 1) runs.push(run);
                run = { county, coords: start };
            }
            run.coords.push([lat, lng]);
        }
        if (run && run.coords.length > 1) runs.push(run);
    }
    const order = [];
    for (const r of runs) if (r.county && !order.includes(r.county)) order.push(r.county);
    return { id: f.properties.id, name: f.properties.name, type: f.properties.type, counties: order, runs };
});
writeJson(path.join(siteDir, 'data/highways.json'), { source: hwyGeo.source, highways });

console.log(`site/ assembled: ${dates.length} dates, ${countyNames.length} counties, ${highways.length} highways ` +
    `(heavy rain = top ${100 - HEAVY_RAIN_PCT}% of 72-h totals).`);
