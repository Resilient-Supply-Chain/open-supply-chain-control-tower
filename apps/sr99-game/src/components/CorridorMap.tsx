/**
 * The corridor map: real SR-99 and I-5 geometry (Caltrans postmile layer) drawn as SVG, so it
 * needs no map service, token or network and works offline. Shows the closure, the replay
 * report locations and the simulated truck.
 */
import { useMemo, type KeyboardEvent } from 'react';
import { SCENARIO } from '../data/scenario';
import river from '../data/mokelumne.json';
import { fitProjection, pathD, pointAtMeasure, sliceBetween } from '../model/geo';

export interface MapProps {
  /** Replay step index revealed so far (-1 = none). */
  revealedStep?: number;
  closureState?: 'hidden' | 'developing' | 'locked';
  truckMeasure?: number | null;
  truckOnI5?: boolean;
  truckStatus?: string;
  highlightI5?: boolean;
  /** Mark I-5's slowest observed point on January 16 (debrief only). */
  i5Evidence?: boolean;
  caption?: string;
  /** Zoomed inset of the closure area with labelled markers (default: when steps are shown). */
  showDetail?: boolean;
  /** Show the "Steps 3-8 share one CHP log" note under the legend (the replay shows it once elsewhere). */
  logNote?: boolean;
  /** Draw the stretch of SR-99 the truck has covered, from this postmile to its current spot. */
  trailFrom?: number | null;
  /** The road ahead of the truck is closed: ring the truck in red. */
  truckAlert?: boolean;
  /** Makes report markers clickable; called with the 0-based replay step to show. */
  onSelectStep?: (step: number) => void;
  /** Mark the plan's staging area (absolute postmile) with a "P". */
  stagingMeasure?: number | null;
}

type Group = { abs_pm: number; kind: string; place: string; steps: number[] };

/**
 * Props that make a report marker act as a button: click or Enter shows that report. A marker
 * that groups several steps cycles through them, starting from the newest.
 */
function markerProps(g: Group, current: number, onSelect?: (step: number) => void) {
  if (!onSelect) return {};
  const i = g.steps.indexOf(current);
  const next = i > 0 ? g.steps[i - 1] : g.steps[g.steps.length - 1];
  const go = () => onSelect(next - 1);
  const label = g.steps.length > 1 ? `steps ${g.steps[0]} to ${g.steps[g.steps.length - 1]}` : `step ${g.steps[0]}`;
  return {
    role: 'button', tabIndex: 0, 'aria-label': `Show ${label}: ${g.place}`,
    onClick: go,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } },
  };
}

function badgeText(steps: number[]): string {
  return steps.length === 1 ? String(steps[0]) : `${steps[0]}–${steps[steps.length - 1]}`;
}

/** Step-number marker: a circle for one step, a pill for a range such as 3–7. */
function Badge({ cx, cy, steps }: { cx: number; cy: number; steps: number[] }) {
  const t = badgeText(steps);
  return (
    <>
      {steps.length > 1
        ? <rect x={cx - 15} y={cy - 10} width={30} height={20} rx={10} />
        : <circle cx={cx} cy={cy} r={10} />}
      <text x={cx} y={cy + 4} textAnchor="middle" className="badge">{t}</text>
    </>
  );
}

/** The simulated truck: a round pin with a side-view truck, used on the map and in the legend. */
export function TruckIcon() {
  return (
    <>
      <circle r={13} className="truck-pin" />
      <g className="truck-glyph">
        <rect x={-8.5} y={-6} width={10.5} height={9} rx={1.2} />
        <path d="M3 -3h3.6l2.9 3.4v3.1H3z" />
        <circle cx={-4.6} cy={4.4} r={2.3} />
        <circle cx={5.2} cy={4.4} r={2.3} />
      </g>
    </>
  );
}

const LINE_H = 13;

/**
 * Place labels next to their targets (y, top to bottom) without overlapping: neighbours that would
 * collide are merged into a block centred on their targets' average. Returns each label's top y.
 */
export function spreadLabels(targets: number[], heights: number[], min: number, max: number): number[] {
  let blocks = targets.map((t, i) => ({ idx: [i], h: heights[i], top: t - heights[i] / 2 }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 1; i < blocks.length; i++) {
      const a = blocks[i - 1], b = blocks[i];
      if (a.top + a.h > b.top) {
        const idx = [...a.idx, ...b.idx];
        const h = a.h + b.h;
        const centre = idx.reduce((sum, k) => sum + targets[k], 0) / idx.length;
        blocks.splice(i - 1, 2, { idx, h, top: centre - h / 2 });
        merged = true;
        break;
      }
    }
  }
  blocks = blocks.map((b) => ({ ...b, top: Math.min(Math.max(b.top, min), max - b.h) }));
  const tops: number[] = [];
  for (const b of blocks) {
    let y = b.top;
    for (const k of b.idx) { tops[k] = y; y += heights[k]; }
  }
  return tops;
}

/** Mokelumne River centreline (OpenStreetMap, ODbL), crossing SR-99 between Turner and Woodbridge Rd. */
const RIVER = river.coordinates as [number, number][];

/** Zoomed inset of the Lodi-Acampo closure area, where the report markers separate. */
function Detail({ groups, current, state, onSelect }: { groups: Group[]; current: number; state: string; onSelect?: (step: number) => void }) {
  const { map } = SCENARIO;
  const X = 4, Y = 300, IW = 174, IH = 220;
  const sub = sliceBetween(map.sr99, 265.6, 271.2);
  const p = fitProjection(sub, IW, IH - 24, 30);
  const at = (m: number) => p.project(pointAtMeasure(map.sr99, m));
  const span = sliceBetween(map.sr99, map.closure_span.begin_abs_pm, map.closure_span.end_abs_pm);
  return (
    <g className="detail" transform={`translate(${X}, ${Y})`}>
      <rect width={IW} height={IH} rx={8} className="detail-bg" />
      <clipPath id="detail-clip"><rect width={IW} height={IH} rx={8} /></clipPath>
      <g clipPath="url(#detail-clip)">
        <path d={pathD(RIVER, p)} transform="translate(32, 22)" className="river" />
      </g>
      <text x={8} y={15} className="detail-title">Closure area (zoomed)</text>
      {/* Shift the road right of centre so labels on its left (e.g. Woodbridge Rd) stay inside. */}
      <g transform="translate(32, 22)">
      <path d={pathD(sub, p)} className="road sr99-casing" />
      <path d={pathD(sub, p)} className="road sr99" />
      {state !== 'hidden' && <path d={pathD(span, p)} className={`detail-span ${state}`} />}
      {(() => {
        // Several named places sit within a mile of each other, so labels are spread out and
        // joined to their exact spot by a short leader. Long names wrap onto two lines.
        const items = map.landmarks
          .map((l) => ({ name: l.name, xy: at(l.abs_pm), lines: l.name.length > 13 ? l.name.split(/ (?=\S+$)/) : [l.name] }))
          .sort((a, b) => a.xy[1] - b.xy[1]);
        const tops = spreadLabels(items.map((it) => it.xy[1]), items.map((it) => it.lines.length * LINE_H), 4, IH - 30);
        return items.map((it, i) => {
          const [x, y] = it.xy;
          const mid = tops[i] + (it.lines.length * LINE_H) / 2;
          const river = /River/.test(it.name);
          return (
            <g key={it.name} className={`detail-landmark-g ${river ? 'river' : ''}`}>
              <line x1={x - 2} y1={y} x2={x - 9} y2={mid} className="detail-leader" />
              <text x={x - 11} y={tops[i] + LINE_H - 3} textAnchor="end" className="detail-landmark">
                {it.lines.map((t, j) => <tspan key={t} x={x - 11} dy={j === 0 ? 0 : LINE_H}>{t}</tspan>)}
              </text>
            </g>
          );
        });
      })()}
      {groups.map((g) => {
        const [x, y] = at(g.abs_pm);
        const on = g.steps.includes(current);
        const dx = g.kind === 'pems' ? 40 : 18;
        return (
          <g key={g.abs_pm} className={`report ${g.kind} ${on ? 'current' : ''} ${onSelect ? 'clickable' : ''}`}
            {...markerProps(g, current, onSelect)}>
            <title>{`${g.place} · ${g.steps.length > 1 ? 'steps' : 'step'} ${g.steps.join(', ')}`}</title>
            <line x1={x} y1={y} x2={x + dx} y2={y} className="leader" />
            <Badge cx={x + dx} cy={y} steps={g.steps} />
          </g>
        );
      })}
      </g>
    </g>
  );
}

const W = 460;
const H = 560;
/** Roads are fitted to a 420-wide frame and shifted right, leaving room on the left for the inset. */
const FIT_W = 420;
const SHIFT_X = W - FIT_W;

export function CorridorMap({
  revealedStep = -1,
  closureState = 'hidden',
  truckMeasure = null,
  truckOnI5 = false,
  truckStatus,
  highlightI5 = false,
  i5Evidence = false,
  caption,
  showDetail = revealedStep >= 0,
  logNote = true,
  trailFrom = null,
  truckAlert = false,
  onSelectStep,
  stagingMeasure = null,
}: MapProps) {
  const { map, replay } = SCENARIO;
  const proj = useMemo(() => {
    const p = fitProjection([...map.sr99.coordinates, ...map.i5.coordinates], FIT_W, H, 28);
    return { ...p, width: W, project: (c: [number, number]): [number, number] => {
      const [x, y] = p.project(c);
      return [x + SHIFT_X, y];
    } };
  },
    [map],
  );
  const sr99 = useMemo(() => pathD(map.sr99.coordinates, proj), [map, proj]);
  const i5 = useMemo(() => pathD(map.i5.coordinates, proj), [map, proj]);
  const closure = useMemo(
    () => pathD(sliceBetween(map.sr99, map.closure_span.begin_abs_pm, map.closure_span.end_abs_pm), proj),
    [map, proj],
  );

  // Revealed steps grouped by mapped location. Steps 3-8 share one CHP incident, which has a
  // single reported location, so they appear as one numbered marker rather than invented points.
  const groups = useMemo(() => {
    const byPm = new Map<number, Group>();
    replay.slice(0, revealedStep + 1).forEach((st, i) => {
      const g = byPm.get(st.abs_pm) ?? { abs_pm: st.abs_pm, kind: st.kind, place: st.place, steps: [] };
      g.steps.push(i + 1);
      byPm.set(st.abs_pm, g);
    });
    return [...byPm.values()].sort((a, b) => b.abs_pm - a.abs_pm);
  }, [replay, revealedStep]);

  const trail = trailFrom !== null && truckMeasure !== null && !truckOnI5 && truckMeasure - trailFrom > 0.2
    ? pathD(sliceBetween(map.sr99, trailFrom, truckMeasure), proj)
    : null;

  const truckXY = truckMeasure === null
    ? null
    : proj.project(truckOnI5
      ? i5Near(pointAtMeasure(map.sr99, truckMeasure))
      : pointAtMeasure(map.sr99, truckMeasure));

  function i5Near(p: [number, number]): [number, number] {
    let best = map.i5.coordinates[0];
    let d = Infinity;
    for (const c of map.i5.coordinates) {
      const dd = (c[1] - p[1]) ** 2;
      if (dd < d) { d = dd; best = c; }
    }
    return best;
  }

  return (
    <figure className="map-figure">
      <svg className="corridor-map" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label="SR-99 and I-5 between Stockton and Sacramento, with the Lodi–Acampo closure">
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <pattern id="rain" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(18)">
            <line x1="0" y1="0" x2="0" y2="7" className="rain-line" />
          </pattern>
        </defs>
        <rect width={W} height={H} className="map-bg" />
        <rect width={W} height={H} fill="url(#rain)" className="rain-layer" />

        <path d={pathD(RIVER, proj)} className="river" />
        <path d={i5} className={`road i5 ${highlightI5 ? 'highlight' : ''}`} />
        <path d={sr99} className="road sr99-casing" />
        <path d={sr99} className="road sr99" />

        {trail && <path key={trail} d={trail} className="truck-trail" />}
        {stagingMeasure !== null && (() => {
          const [sx, sy] = proj.project(pointAtMeasure(map.sr99, stagingMeasure));
          return (
            <g className="staging-mark">
              {/* Left of the road: the truck's label sits on the right. */}
              <line x1={sx} y1={sy} x2={sx - 16} y2={sy} />
              <rect x={sx - 32} y={sy - 8} width={16} height={16} rx={3} />
              <text x={sx - 24} y={sy + 4.5} textAnchor="middle">P</text>
            </g>
          );
        })()}
        {closureState !== 'hidden' && (
          <path d={closure} className={`closure ${closureState}`} filter="url(#glow)" />
        )}

        {map.cities.map((c) => {
          const [x, y] = proj.project([c.lon, c.lat]);
          return (
            <g key={c.name} className="city">
              <circle cx={x} cy={y} r={3.5} />
              <text x={x - 8} y={y + 4} textAnchor="end">{c.name}</text>
            </g>
          );
        })}

        {showDetail && groups.length > 0 && (() => {
          const [x1, y1] = proj.project(pointAtMeasure(map.sr99, 271.2));
          const [x2, y2] = proj.project(pointAtMeasure(map.sr99, 265.6));
          const bx = Math.min(x1, x2) - 9, by = Math.min(y1, y2) - 4;
          return (
            <g className="zoom-box">
              <rect x={bx} y={by} width={Math.abs(x2 - x1) + 18} height={Math.abs(y2 - y1) + 8} rx={4} />
              <line x1={bx} y1={by + Math.abs(y2 - y1) + 8} x2={150} y2={300} />
            </g>
          );
        })()}
        {!showDetail && groups.map((g) => {
          const [x, y] = proj.project(pointAtMeasure(map.sr99, g.abs_pm));
          const current = g.steps.includes(revealedStep + 1);
          const dx = g.kind === 'pems' ? 14 : -14;
          return (
            <g key={g.abs_pm} className={`report ${g.kind} ${current ? 'current' : ''} ${onSelectStep ? 'clickable' : ''}`}
              {...markerProps(g, revealedStep + 1, onSelectStep)}>
              <title>{`${g.place} · ${g.steps.length > 1 ? 'steps' : 'step'} ${g.steps.join(', ')}`}</title>
              {current && <circle cx={x + dx} cy={y} r={16} className="pulse" />}
              <line x1={x} y1={y} x2={x + dx} y2={y} className="leader" />
              <Badge cx={x + dx} cy={y} steps={g.steps} />
            </g>
          );
        })}
        {(() => {
          // River name at the river's west end, in the open area west of I-5 (the closure area
          // is already crowded), drawn above the roads so nothing covers it.
          const [x, y] = proj.project(RIVER[RIVER.length - 1]);
          return <text x={x - 6} y={y + 4} textAnchor="end" className="river-label">Mokelumne River</text>;
        })()}
        {showDetail && groups.length > 0 && <Detail groups={groups} current={revealedStep + 1} state={closureState} onSelect={onSelectStep} />}

        {truckXY && (
          <g className={`truck ${truckAlert ? 'closure-ahead' : ''}`} style={{ transform: `translate(${truckXY[0]}px, ${truckXY[1]}px)` }}>
            {truckAlert && <circle r={13} className="truck-ring" />}
            <TruckIcon />
            {/* Near the right edge, put the label on the left so it isn't cut off. */}
            {truckStatus && (truckXY[0] > W - 140
              ? <text x={-17} y={5} textAnchor="end" className="truck-label">{truckStatus}</text>
              : <text x={17} y={5} className="truck-label">{truckStatus}</text>)}
          </g>
        )}

        {i5Evidence && (() => {
          const slow = SCENARIO.i5_status.slowest;
          const [x, y] = proj.project(pointAtMeasure(map.i5, slow.abs_pm));
          return (
            <g className="i5-slow">
              <title>{`I-5 northbound at ${slow.name.replace(/^5NB at /, '')}: ${slow.speed_mph} mph at ${slow.hour}:00, the slowest reliable I-5 reading that day`}</title>
              <circle cx={x} cy={y} r={5} />
              <text x={x - 9} y={y + 4} textAnchor="end">{`${Math.round(slow.speed_mph)} mph at ${slow.hour}:00`}</text>
            </g>
          );
        })()}
        <text x={proj.project(map.i5.coordinates[Math.floor(map.i5.coordinates.length * 0.78)])[0] - 10}
          y={proj.project(map.i5.coordinates[Math.floor(map.i5.coordinates.length * 0.78)])[1]}
          className="shield" textAnchor="end">I-5</text>
        {(() => {
          const [x, y] = proj.project(pointAtMeasure(map.sr99, 243));
          return <text x={x + 12} y={y} className="shield sr99-shield">SR-99</text>;
        })()}
        {closureState !== 'hidden' && (() => {
          const [x, y] = proj.project(pointAtMeasure(map.sr99, (map.closure_span.begin_abs_pm + map.closure_span.end_abs_pm) / 2));
          return (
            <g className={`closure-label ${closureState}`}>
              <line x1={x + 6} y1={y} x2={x + 34} y2={y} />
              <text x={x + 38} y={y - 2}>{closureState === 'locked' ? 'NB lanes closed' : 'Closure developing'}</text>
              <text x={x + 38} y={y + 12} className="sub">Turner – Peltier Rd</text>
            </g>
          );
        })()}
      </svg>
      <div className="map-side">
      <ul className="map-legend" aria-label="Map legend">
        <li><i className="lg sr99" />SR-99</li>
        <li><i className="lg i5" />I-5 (alternate)</li>
        {i5Evidence && <li><i className="lg dot i5-slow" />Slowest I-5 reading that day</li>}
        {closureState !== 'hidden' && (
          <li><i className={`lg closure ${closureState}`} />
            {closureState === 'locked' ? 'Northbound lanes closed' : 'Closure developing'}, Turner–Peltier Rd</li>
        )}
        {revealedStep >= 0 && (
          <li><i className="lg dot chp" />CHP report, numbered by replay step</li>
        )}
        {revealedStep >= 1 && (
          <li><i className="lg dot pems" />PeMS speed sensor</li>
        )}
        {stagingMeasure !== null && <li><i className="lg staging">P</i>Staging area (your plan)</li>}
        {truckMeasure !== null && (
          <li><svg className="lg-icon" viewBox="-14 -14 28 28" aria-hidden="true"><TruckIcon /></svg>Simulated truck</li>
        )}
        <li><i className="lg city" />City</li>
      </ul>
      {logNote && revealedStep >= 2 && (
        <p className="map-note-text">
          Steps 3–8 are entries in one CHP incident log, mapped at that incident's reported location.
          The places they name (Turner Rd, Beckman Rd, Mokelumne River) are in the entry text.
        </p>
      )}
      {caption && <figcaption>{caption}</figcaption>}
      </div>
    </figure>
  );
}
