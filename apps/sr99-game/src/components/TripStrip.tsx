/**
 * The truck's whole trip up SR-99, Bakersfield to Sacramento, as a strip. The corridor map only
 * covers the last stretch, so for most of the replay the truck is south of it; this strip shows
 * it moving at every step. Town positions are Caltrans absolute postmiles (src/data/trip.json).
 */
import trip from '../data/trip.json';
import { SCENARIO } from '../data/scenario';
import { TRUCK } from '../model/truck';
import { TruckIcon } from './CorridorMap';

const W = 400;
const LO = -22;   // a little of I-5 south of where SR-99 begins
const HI = 306;   // just past Sacramento
const Y = 30;
const x = (pm: number) => 14 + ((Math.max(LO, Math.min(HI, pm)) - LO) / (HI - LO)) * (W - 28);

/** Labels alternate above and below the line so neighbours don't collide. */
const BELOW = new Set(['Tulare', 'Merced', 'Modesto', 'Lodi']);
const SHOWN = new Set(['Bakersfield', 'Tulare', 'Fresno', 'Merced', 'Modesto', 'Lodi', 'Sacramento']);

export function TripStrip({ measure, staging, closureState }: {
  measure: number;
  /** The plan stops at the staging area south of the closure. */
  staging: boolean;
  closureState: 'hidden' | 'developing' | 'locked';
}) {
  const span = SCENARIO.map.closure_span;
  const target = staging ? TRUCK.stagingMeasure : span.begin_abs_pm;
  const togo = Math.max(0, target - measure);
  const parked = staging && togo < 0.05;
  const where = (() => {
    if (parked) return 'Parked at the staging area, south Stockton';
    if (measure < 0) return 'On I-5, south of Bakersfield';
    const near = trip.towns.reduce((a, b) => (Math.abs(b.abs_pm - measure) < Math.abs(a.abs_pm - measure) ? b : a));
    if (Math.abs(near.abs_pm - measure) <= 8) return `Near ${near.name}`;
    const south = [...trip.towns].reverse().find((t) => t.abs_pm < measure);
    const north = trip.towns.find((t) => t.abs_pm > measure);
    return south && north ? `Between ${south.name} and ${north.name}` : 'On SR-99';
  })();
  const tx = x(measure);
  return (
    <figure className="trip">
      <figcaption>
        <span>Your truck’s trip</span>
        <b>{parked ? where : `${where} · ${Math.round(togo)} mi to ${staging ? 'the staging area' : 'Lodi–Acampo'}`}</b>
      </figcaption>
      <svg viewBox={`0 0 ${W} 62`} role="img"
        aria-label={`Trip strip: ${where}, about ${Math.round(togo)} miles to ${staging ? 'the staging area' : 'the Lodi–Acampo closure area'}`}>
        <line x1={x(LO)} y1={Y} x2={x(0)} y2={Y} className="trip-i5" />
        <line x1={x(0)} y1={Y} x2={x(HI)} y2={Y} className="trip-road" />
        {trip.towns.filter((t) => SHOWN.has(t.name)).map((t) => {
          const below = BELOW.has(t.name);
          return (
            <g key={t.name} className={`trip-town ${t.name === 'Lodi' ? 'key' : ''}`}>
              <circle cx={x(t.abs_pm)} cy={Y} r={2.6} />
              <text x={x(t.abs_pm)} y={below ? Y + 20 : Y - 9}
                textAnchor={t.name === 'Sacramento' ? 'end' : 'middle'} dx={t.name === 'Sacramento' ? 8 : 0}>{t.name}</text>
            </g>
          );
        })}
        {closureState !== 'hidden' && (
          <line x1={x(span.begin_abs_pm)} y1={Y - 6} x2={x(span.begin_abs_pm)} y2={Y + 6} className={`trip-closure ${closureState}`} />
        )}
        {/* The covered road: a full dotted line revealed up to the truck, so it grows smoothly. */}
        <clipPath id="trip-covered">
          <rect x={x(LO)} y={0} width={W} height={60} className="trip-covered"
            style={{ transform: `scaleX(${(tx - x(LO)) / W})`, transformOrigin: `${x(LO)}px 0` }} />
        </clipPath>
        <line x1={x(LO)} y1={Y} x2={x(HI)} y2={Y} className="trip-trail" clipPath="url(#trip-covered)" />
        {staging && (
          <g className="trip-staging">
            <rect x={x(TRUCK.stagingMeasure) - 5} y={Y - 5} width={10} height={10} rx={2} />
            <text x={x(TRUCK.stagingMeasure)} y={Y + 3.5} textAnchor="middle">P</text>
          </g>
        )}
        <g className="trip-truck" style={{ transform: `translate(${tx}px, ${Y}px) scale(0.8)` }}>
          <TruckIcon />
        </g>
      </svg>
    </figure>
  );
}
