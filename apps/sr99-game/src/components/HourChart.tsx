/** Hourly line or bar chart of Jan 16 PeMS observations, drawn as SVG. */
import type { HourObs } from '../data/scenario';

interface Series {
  data: HourObs[];
  label: string;
  className: string;
  dashed?: boolean;
}

export function HourChart({
  series, field, max, title, bars = false, marks = [],
}: {
  series: Series[];
  field: 'speed_mph' | 'flow';
  max: number;
  title: string;
  bars?: boolean;
  marks?: number[];
}) {
  const W = 540, H = 210, L = 54, R = 16, T = 26, B = 34;
  const x = (h: number) => L + (h / 23) * (W - L - R);
  const y = (v: number) => T + (1 - Math.min(v, max) / max) * (H - T - B);
  return (
    <figure className="chart-figure">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`${title} by hour, January 16, 2023`}>
        <text x={L} y={14} className="chart-title">{title}</text>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(max * t)} y2={y(max * t)} className="grid" />
            <text x={L - 6} y={y(max * t) + 4} textAnchor="end" className="tick">{Math.round(max * t)}</text>
          </g>
        ))}
        {[0, 4, 8, 12, 16, 20, 23].map((h) => (
          <text key={h} x={x(h)} y={H - 10} textAnchor="middle" className="tick">{String(h).padStart(2, '0')}:00</text>
        ))}
        {series.map((s) => bars
          ? s.data.map((o) => (
            <rect key={o.hour} x={x(o.hour) - 7} y={y(o[field])} width={14} height={H - B - y(o[field])}
              className={`bar ${s.className}`} />
          ))
          : (
            <path key={s.label} className={`line ${s.className} ${s.dashed ? 'dashed' : ''}`}
              d={s.data.map((o, i) => `${i ? 'L' : 'M'}${x(o.hour)},${y(o[field])}`).join(' ')} />
          ))}
        {marks.map((h) => {
          const o = series[0].data.find((d) => d.hour === h);
          return o ? <circle key={h} cx={x(h)} cy={y(o[field])} r={4.5} className={`mark ${series[0].className}`} /> : null;
        })}
      </svg>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.label}><i className={`${s.className} ${s.dashed ? 'dashed' : ''}`} />{s.label}</span>
          ))}
        </div>
      )}
    </figure>
  );
}
