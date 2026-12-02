// Dashboard client. Leaflet is loaded as a global (`L`) from /vendor/leaflet.
//
// Everything shown comes from the files built by scripts/build-site.mjs:
//   - outage likelihood per county-day from the OACT risk model,
//   - the observed conditions that were the model's inputs (ERA5, USGS),
// The recommended action is a fixed rule on the likelihood (see RULES).

interface Observations {
    ar_category: string | null; ivt_max: number | null;
    rain_72h_pct: number | null; rain_72h_dry: boolean;
    wind_gust_max: number | null; streamflow_pct: number | null; flood_stage: boolean;
    ar_days_7d: number | null; wet_days_10d: number | null;
}
interface Hindsight { outage: boolean; customers: number | null; model_customers: number | null; }
interface CountyDay {
    county: string; date: string; risk_score: number; has_score: boolean; rank: number;
    hazards: string[]; obs: Observations | null; hindsight: Hindsight;
}
interface HighwayRun { county: string | null; coords: [number, number][]; }
interface Highway { id: string; name: string; type: string; counties: string[]; runs: HighwayRun[]; }
interface DateList {
    dates: string[]; default: string; counties: number;
    thresholds: { high: number; moderate: number; wind_gust_mph: number; streamflow_pct: number; heavy_rain_pct: number; strong_ar: string };
}
type Level = 'high' | 'moderate' | 'low';

// Base map: OpenStreetMap standard tiles. Free and keyless under the OSM tile
// usage policy (https://operations.osmfoundation.org/policies/tiles/), which
// requires the attribution below. index.html greys the tiles so the risk
// colours stand out. For heavy traffic, point TILE_URL at a dedicated provider.
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

let HIGH = 0.8;
let MODERATE = 0.3;
let COUNTY_COUNT = 58;

function getRiskLevel(score: number): Level {
    if (score > HIGH) return 'high';
    if (score > MODERATE) return 'moderate';
    return 'low';
}
function getRiskColor(level: string): string {
    switch (level) {
        case 'high': return 'rgba(220, 38, 38, 0.35)';
        case 'moderate': return 'rgba(230, 160, 0, 0.3)';
        default: return 'rgba(34, 139, 34, 0.25)';
    }
}
function getStrokeColor(level: string): string {
    switch (level) {
        case 'high': return '#dc2626';
        case 'moderate': return '#ca8a04';
        default: return '#16a34a';
    }
}
function textClass(level: Level): string {
    return level === 'high' ? 'text-red' : level === 'moderate' ? 'text-yellow' : 'text-green';
}
function n(v: number | null, unit = ''): string { return v === null ? 'n/a' : `${v.toLocaleString('en-US')}${unit}`; }

// Dates in the data are calendar days ("2023-01-07"). Format in UTC so viewers
// west of UTC do not see the previous day.
function fmtDay(value: string): string {
    if (!value) return 'N/A';
    const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    if (isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// Stable decision ID for a county/day/score, so the audit trail is reproducible.
function decisionId(r: CountyDay): string {
    const s = `${r.county}|${r.date}|${r.risk_score}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return '#' + String(100000 + (h % 900000));
}

// ---------------- Decision rule ----------------

const RULES: Record<Level, { action: string; label: string; text: (county: string) => string }> = {
    high: {
        action: 'reroute', label: 'REROUTE',
        text: c => `Reroute freight away from ${c}; check backup power.`,
    },
    moderate: {
        action: 'stage', label: 'STAGE',
        text: c => `Stage crews and backup power for ${c}; re-check before dispatch.`,
    },
    low: {
        action: 'hold', label: 'HOLD',
        text: c => `Normal operations in ${c}.`,
    },
};
function ruleText(): string {
    return `>${HIGH} reroute · ${MODERATE}–${HIGH} stage · ≤${MODERATE} hold`;
}

function leadingHazard(r: CountyDay): string {
    return r.hazards[0] || 'None above display thresholds';
}
// Rain is shown relative to the replay period, not in mm (see build-site.mjs).
function rainText(o: Observations | null): string {
    if (!o || o.rain_72h_pct === null) return 'n/a';
    if (o.rain_72h_dry) return 'None';
    return `${ordinal(o.rain_72h_pct)} pct`;
}
function ordinal(v: number): string {
    const s = v % 100 >= 11 && v % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[v % 10] || 'th';
    return `${v}${s}`;
}

// ---------------- Evidence chain ----------------

interface EvidenceCard { icon: string; step: string; title: string; body: string; source: string; cls?: string; }

function getEvidenceCards(r: CountyDay): EvidenceCard[] {
    const level = getRiskLevel(r.risk_score);
    const o = r.obs;
    const day = fmtDay(r.date);
    const cards: EvidenceCard[] = [];

    if (o) {
        cards.push({
            icon: '🌧️', step: 'Detect', title: 'Atmospheric forcing',
            body: `${o.ar_category ? `${o.ar_category} atmospheric river` : 'No atmospheric river'}; IVT ${n(o.ivt_max)} kg/m/s. ` +
                (o.rain_72h_dry ? 'No rain in the last 72 h.' : `72-h rain at the ${rainText(o)} of Dec–Mar.`),
            source: `ERA5 reanalysis, ${day}`,
        });
        cards.push({
            icon: '🌊', step: 'Detect', title: 'Wind & water',
            body: `Max gust ${n(o.wind_gust_max, ' mph')}. Streamflow at ${o.streamflow_pct === null ? 'n/a' : ordinal(o.streamflow_pct)} percentile` +
                `${o.flood_stage ? '; a river gauge is above flood stage' : ''}. ` +
                `${n(o.ar_days_7d)} AR days in the last 7.`,
            source: `ERA5, USGS NWIS, ${day}`,
        });
    } else {
        cards.push({ icon: '🌧️', step: 'Detect', title: 'Observations', body: 'No observations for this county-day.', source: day });
    }

    cards.push({
        icon: '⚠️', step: 'Analyze', title: 'Leading hazards',
        body: r.hazards.length
            ? r.hazards.slice(0, 2).join('; ') + (r.hazards.length > 2 ? `; +${r.hazards.length - 2} more` : '') + '.'
            : 'No hazard above the display thresholds.',
        source: 'Derived from the observations above',
        cls: r.hazards.length ? 'warn' : '',
    });
    cards.push({
        icon: '📈', step: 'Analyze', title: 'Outage likelihood',
        body: r.has_score
            ? `Model score ${r.risk_score.toFixed(2)} → ${level.toUpperCase()}. Rank ${r.rank} of ${COUNTY_COUNT} counties this day.`
            : 'No model score for this county-day.',
        source: 'OACT outage risk model (logistic regression)',
        cls: level === 'high' ? 'warn' : '',
    });
    cards.push({
        icon: '🧭', step: 'Recommend', title: `Action: ${RULES[level].label}`,
        body: RULES[level].text(`${r.county} County`),
        source: `Rule: ${ruleText()}`,
        cls: 'decision',
    });
    return cards;
}

function updateEvidencePanel(r: CountyDay) {
    const container = document.getElementById('evidence-cards');
    if (container) {
        container.innerHTML = getEvidenceCards(r).map(c =>
            `<div class="ev-card ${c.cls || ''}">
                <div class="ev-step">${c.step}</div>
                <div class="ev-head"><div class="ev-icon">${c.icon}</div><div class="ev-title">${c.title}</div></div>
                <div class="ev-body">${c.body}</div>
                <div class="ev-source">${c.source}</div>
            </div>`
        ).join('');
    }

    const level = getRiskLevel(r.risk_score);
    const auditList = document.getElementById('audit-list');
    if (auditList) {
        auditList.innerHTML = `
            <div class="audit-row"><span class="audit-label">Region:</span> <span>${r.county} County</span></div>
            <div class="audit-row"><span class="audit-label">Event date:</span> <span>${fmtDay(r.date)}</span></div>
            <div class="audit-row"><span class="audit-label">Risk level:</span> <span style="color:${getStrokeColor(level)};font-weight:600">${level.toUpperCase()} (${r.risk_score.toFixed(2)})</span></div>
            <div class="audit-row"><span class="audit-label">Leading hazard:</span> <span>${leadingHazard(r)}</span></div>
            <div class="audit-row"><span class="audit-label">Model:</span> <span>OACT outage risk model (logistic regression)</span></div>
            <div class="audit-row"><span class="audit-label">Data:</span> <span>ERA5 · USGS NWIS</span></div>
            <div class="audit-row"><span class="audit-label">Decision ID:</span> <span>${decisionId(r)}</span></div>
        `;
    }
}

// ---------------- Right panel ----------------

function setScoreRing(score: number, level: Level) {
    const scoreInt = Math.round(score * 100);
    const circumference = 2 * Math.PI * 34; // r=34
    const offset = circumference - (circumference * scoreInt / 100);
    const ringCircle = document.querySelector('.score-ring circle:nth-child(2)') as SVGCircleElement | null;
    if (ringCircle) {
        ringCircle.setAttribute('stroke-dashoffset', String(offset));
        ringCircle.setAttribute('stroke', getStrokeColor(level));
    }
    const scoreNum = document.getElementById('score-num');
    const scoreLevel = document.getElementById('score-level');
    if (scoreNum) scoreNum.textContent = String(scoreInt);
    if (scoreLevel) {
        const labels: Record<Level, string> = { high: 'CRITICAL RISK', moderate: 'ELEVATED RISK', low: 'NOMINAL' };
        scoreLevel.textContent = labels[level];
        scoreLevel.className = 'score-level ' + (level === 'high' ? 'critical' : level);
    }
    document.querySelectorAll('.action-btn').forEach(btn => {
        btn.classList.toggle('active', (btn as HTMLElement).dataset.action === RULES[level].action);
    });
}

function setRecommendation(hazard: string, narrative: string) {
    const hz = document.getElementById('primary-route');
    const nar = document.getElementById('rec-narrative');
    if (hz) hz.textContent = hazard;
    if (nar) nar.textContent = narrative;
}

function updateRightPanel(r: CountyDay) {
    const level = getRiskLevel(r.risk_score);
    setScoreRing(r.risk_score, level);
    setRecommendation(
        leadingHazard(r),
        RULES[level].text(`${r.county} County`),
    );

    const detail = document.getElementById('county-detail');
    const cName = document.getElementById('county-name');
    const cStats = document.getElementById('county-stats');
    const o = r.obs;
    if (detail && cName && cStats) {
        detail.style.display = 'block';
        cName.textContent = `${r.county} County`;
        cStats.innerHTML = `
            <div class="stat-row"><span class="stat-label">Outage likelihood</span><span>${r.risk_score.toFixed(2)}</span></div>
            <div class="stat-row"><span class="stat-label">Level</span><span class="${textClass(level)}">${level.toUpperCase()}</span></div>
            <div class="stat-row"><span class="stat-label">Rank this day</span><span>${r.rank} / ${COUNTY_COUNT}</span></div>
            <div class="stat-row"><span class="stat-label">Atmospheric river</span><span>${o?.ar_category ?? 'None'}</span></div>
            <div class="stat-row"><span class="stat-label">Max gust</span><span>${n(o?.wind_gust_max ?? null, ' mph')}</span></div>
            <div class="stat-row"><span class="stat-label">Rain (72 h)</span><span>${rainText(o)}</span></div>
        `;
    }

    updateEvidencePanel(r);
}

// ---------------- Map ----------------

// Roughly the extent of California, so the whole state fits any screen size.
const CA_BOUNDS: L.LatLngBoundsExpression = [[32.5, -124.5], [42.0, -114.1]];

let map: L.Map | null = null;
let overlay: L.LayerGroup | null = null;
let countyGeo: any = null;
let highways: Highway[] = [];

function ensureMap(): L.Map {
    if (map) return map;
    map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 4, maxZoom: 12, zoomSnap: 0.25 })
        .fitBounds(CA_BOUNDS, { padding: [8, 8] });
    L.control.zoom({ position: 'topleft' }).addTo(map);
    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map);
    map.attributionControl.addAttribution('Highways: <a href="https://gisdata-caltrans.opendata.arcgis.com/">Caltrans</a>');
    map.createPane('highways');
    map.getPane('highways')!.style.zIndex = '450';
    overlay = L.layerGroup().addTo(map);
    return map;
}

function drawRisks(records: CountyDay[]) {
    const m = ensureMap();
    overlay!.clearLayers();
    const byCounty = new Map(records.map(r => [r.county, r]));

    // --- County polygons ---
    L.geoJSON(countyGeo, {
        style: (feature) => {
            const r = byCounty.get(feature!.properties.name);
            const level = r ? getRiskLevel(r.risk_score) : 'low';
            return { color: getStrokeColor(level), opacity: 0.6, weight: 1, fillColor: getRiskColor(level), fillOpacity: 0.3 };
        },
        onEachFeature: (feature, layer) => {
            const name: string = feature.properties.name;
            const r = byCounty.get(name);
            const path = layer as L.Path;
            path.on('mouseover', () => path.setStyle({ fillOpacity: 0.5, weight: 2 }));
            path.on('mouseout', () => path.setStyle({ fillOpacity: 0.3, weight: 1 }));
            path.on('click', (e: L.LeafletMouseEvent) => {
                if (r) updateRightPanel(r);
                const level = r ? getRiskLevel(r.risk_score) : 'low';
                const content = r
                    ? `<div class="info-window">
                        <h4>${name} County</h4>
                        <p><strong>Risk:</strong> ${level.toUpperCase()} (${r.risk_score.toFixed(2)})</p>
                        <p><strong>Leading hazard:</strong> ${leadingHazard(r)}</p>
                       </div>`
                    : `<div class="info-window"><h4>${name} County</h4><p>No data</p></div>`;
                L.popup().setLatLng(e.latlng).setContent(content).openOn(m);
            });
        },
    }).addTo(overlay!);

    // --- Highways (Caltrans geometry, one run per county) ---
    for (const hwy of highways) {
        const along = hwy.counties.map(c => byCounty.get(c)).filter((r): r is CountyDay => !!r);
        const worst = along.reduce<CountyDay | null>((a, r) => (!a || r.risk_score > a.risk_score ? r : a), null);
        const overallLevel = getRiskLevel(worst?.risk_score ?? 0);

        for (const run of hwy.runs) {
            const r = run.county ? byCounty.get(run.county) : undefined;
            const segLevel = getRiskLevel(r?.risk_score ?? 0);
            const segColor = getStrokeColor(segLevel);

            L.polyline(run.coords, { color: '#ffffff', opacity: 0.7, weight: 6, pane: 'highways', interactive: false }).addTo(overlay!);
            const line = L.polyline(run.coords, { color: segColor, opacity: 0.9, weight: 3, pane: 'highways' }).addTo(overlay!);
            line.on('mouseover', () => line.setStyle({ weight: 5.5, opacity: 1 }));
            line.on('mouseout', () => line.setStyle({ weight: 3, opacity: 0.9 }));
            line.on('click', (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e);
                const content = `<div class="info-window">
                    <h4>${hwy.name}</h4>
                    <p><strong>This segment:</strong> ${run.county ?? 'n/a'} County, <span style="color:${segColor}">${segLevel.toUpperCase()}</span></p>
                    <p><strong>Whole route:</strong> <span style="color:${getStrokeColor(overallLevel)}">${overallLevel.toUpperCase()}</span></p>
                </div>`;
                L.popup().setLatLng(e.latlng).setContent(content).openOn(m);
                updateHighwayPanel(hwy, along, worst);
            });
        }

        // Label at the middle vertex of the route
        const all = hwy.runs.flatMap(r => r.coords);
        const mid = all[Math.floor(all.length / 2)];
        if (mid) {
            L.marker(mid, {
                icon: L.divIcon({ className: 'hwy-label-icon', html: `<div class="hwy-label">${hwy.id}</div>`, iconSize: undefined }),
                interactive: false,
                keyboard: false,
            }).addTo(overlay!);
        }
    }
}

function updateHighwayPanel(hwy: Highway, along: CountyDay[], worst: CountyDay | null) {
    const level = getRiskLevel(worst?.risk_score ?? 0);
    setScoreRing(worst?.risk_score ?? 0, level);
    setRecommendation(
        worst ? `${leadingHazard(worst)} (${worst.county})` : 'n/a',
        worst ? RULES[level].text(`the ${hwy.id} corridor through ${worst.county} County`) : '',
    );

    const detail = document.getElementById('county-detail');
    const cName = document.getElementById('county-name');
    const cStats = document.getElementById('county-stats');
    if (detail && cName && cStats) {
        detail.style.display = 'block';
        cName.textContent = `${hwy.name} — counties along the route`;
        cStats.innerHTML = along.map(r => {
            const lvl = getRiskLevel(r.risk_score);
            return `<div class="stat-row"><span class="stat-label">${r.county}</span><span class="${textClass(lvl)}">${lvl.toUpperCase()} (${r.risk_score.toFixed(2)})</span></div>`;
        }).join('');
    }
    if (worst) updateEvidencePanel(worst);
}

// ---------------- Data loading ----------------

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json() as Promise<T>;
}

async function init() {
    const slider = document.getElementById('event-slider') as HTMLInputElement | null;
    const prevBtn = document.getElementById('date-prev') as HTMLButtonElement | null;
    const nextBtn = document.getElementById('date-next') as HTMLButtonElement | null;
    const dateInput = document.getElementById('event-date-input') as HTMLInputElement | null;
    const dateHint = document.getElementById('event-date-hint');

    try {
        const [geo, hw] = await Promise.all([
            getJson<any>('/ca-counties.geojson'),
            getJson<{ highways: Highway[] }>('/data/highways.json'),
        ]);
        countyGeo = geo;
        highways = hw.highways;
    } catch (e) {
        console.error('Failed to load map layers:', e);
        countyGeo = { type: 'FeatureCollection', features: [] };
    }

    // Each date change bumps the token; a slower, older response is dropped
    // instead of overwriting the newer one.
    let loadToken = 0;
    async function loadForDate(date: string) {
        const token = ++loadToken;
        try {
            const records = await getJson<CountyDay[]>(`/data/risks/${encodeURIComponent(date)}.json`);
            if (token !== loadToken) return;
            map?.closePopup();
            drawRisks(records);
            // Default selection: the county with the highest likelihood that day.
            const top = records.find(r => r.rank === 1);
            if (top) updateRightPanel(top);
        } catch (error) {
            console.error('Failed to load application data:', error);
        }
    }

    let dates: string[] = [];
    let defaultDate = '';
    try {
        const list = await getJson<DateList>('/data/dates.json');
        dates = list.dates;
        defaultDate = dates.includes(list.default) ? list.default : (dates[0] || '');
        HIGH = list.thresholds.high;
        MODERATE = list.thresholds.moderate;
        COUNTY_COUNT = list.counties;
    } catch (e) {
        console.error('Failed to load date list:', e);
    }
    if (!dates.length || !slider) return;

    // Date control: a slider over the replay window, previous/next-day buttons
    // and a date field for typing or picking a day. The controls update
    // immediately; the map reloads after a short pause while the slider is
    // being dragged.
    let reloadTimer: number | undefined;
    function setHint(text: string) {
        if (dateHint) dateHint.textContent = text;
        dateInput?.classList.toggle('invalid', text !== '');
    }
    function showIndex(i: number, immediate: boolean) {
        const idx = Math.max(0, Math.min(dates.length - 1, i));
        slider!.value = String(idx);
        if (dateInput) dateInput.value = dates[idx];
        slider!.setAttribute('aria-valuetext', fmtDay(dates[idx]));
        if (prevBtn) prevBtn.disabled = idx === 0;
        if (nextBtn) nextBtn.disabled = idx === dates.length - 1;
        window.clearTimeout(reloadTimer);
        if (immediate) loadForDate(dates[idx]);
        else reloadTimer = window.setTimeout(() => loadForDate(dates[idx]), 150);
    }

    slider.min = '0';
    slider.max = String(dates.length - 1);
    slider.addEventListener('input', () => { setHint(''); showIndex(Number(slider.value), false); });
    prevBtn?.addEventListener('click', () => { setHint(''); showIndex(Number(slider.value) - 1, true); });
    nextBtn?.addEventListener('click', () => { setHint(''); showIndex(Number(slider.value) + 1, true); });

    if (dateInput) {
        dateInput.min = dates[0];
        dateInput.max = dates[dates.length - 1];
        // `change` fires once a complete date has been typed or picked.
        dateInput.addEventListener('change', () => {
            const v = dateInput.value;
            if (!v) return;
            const idx = dates.indexOf(v);
            if (idx >= 0) {
                setHint('');
                showIndex(idx, true);
                return;
            }
            // Outside the replay window (or a gap): jump to the nearest available day.
            const nearest = v < dates[0] ? 0 : v > dates[dates.length - 1] ? dates.length - 1
                : dates.findIndex(d => d > v);
            showIndex(nearest, true);
            setHint(`Data covers ${fmtDay(dates[0])} – ${fmtDay(dates[dates.length - 1])}`);
        });
    }

    showIndex(dates.indexOf(defaultDate), true);
}

window.addEventListener('DOMContentLoaded', init);
