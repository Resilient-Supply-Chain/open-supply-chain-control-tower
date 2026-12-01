/**
 * The corridor map: real SR-99 and I-5 geometry (Caltrans postmile layer) drawn as SVG, so it
 * needs no map service, token or network and works offline. Shows the closure, the replay
 * report locations and the simulated truck.
 */
import { useMemo } from 'react';
import { SCENARIO } from '../data/scenario';
import { fitProjection, pathD, pointAtMeasure, sliceBetween } from '../model/geo';

export interface MapProps {
  /** Replay step index revealed so far (-1 = none). */
  revealedStep?: number;
  closureState?: 'hidden' | 'developing' | 'locked';
  truckMeasure?: number | null;
  truckOnI5?: boolean;
  truckStatus?: string;
  highlightI5?: boolean;
  caption?: string;
}

const W = 420;
const H = 560;

export function CorridorMap({
  revealedStep = -1,
  closureState = 'hidden',
  truckMeasure = null,
  truckOnI5 = false,
  truckStatus,
  highlightI5 = false,
  caption,
}: MapProps) {
  const { map, replay } = SCENARIO;
  const proj = useMemo(
    () => fitProjection([...map.sr99.coordinates, ...map.i5.coordinates], W, H, 28),
    [map],
  );
  const sr99 = useMemo(() => pathD(map.sr99.coordinates, proj), [map, proj]);
  const i5 = useMemo(() => pathD(map.i5.coordinates, proj), [map, proj]);
  const closure = useMemo(
    () => pathD(sliceBetween(map.sr99, map.closure_span.begin_abs_pm, map.closure_span.end_abs_pm), proj),
    [map, proj],
  );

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

        <path d={i5} className={`road i5 ${highlightI5 ? 'highlight' : ''}`} />
        <path d={sr99} className="road sr99-casing" />
        <path d={sr99} className="road sr99" />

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

        {replay.slice(0, revealedStep + 1).map((s, i) => {
          const [x, y] = proj.project(pointAtMeasure(map.sr99, s.abs_pm));
          const current = i === revealedStep;
          return (
            <g key={s.id} className={`report ${s.kind} ${current ? 'current' : ''}`}>
              {current && <circle cx={x} cy={y} r={14} className="pulse" />}
              <circle cx={x + (i % 2 ? 7 : -7)} cy={y} r={current ? 6 : 4} />
            </g>
          );
        })}

        {truckXY && (
          <g className="truck" style={{ transform: `translate(${truckXY[0]}px, ${truckXY[1]}px)` }}>
            <circle r={13} className="truck-halo" />
            <rect x={-9} y={-6} width={13} height={12} rx={2} className="trailer" />
            <rect x={4} y={-5} width={6} height={10} rx={1.5} className="cab" />
            {truckStatus && <text x={16} y={4} className="truck-label">{truckStatus}</text>}
          </g>
        )}

        <text x={proj.project(map.i5.coordinates[Math.floor(map.i5.coordinates.length * 0.45)])[0] - 10}
          y={proj.project(map.i5.coordinates[Math.floor(map.i5.coordinates.length * 0.45)])[1]}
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
        <text x={W - 10} y={H - 10} textAnchor="end" className="map-note">
          Caltrans road geometry · schematic, not for navigation
        </text>
      </svg>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
