/**
 * Small illustrations and animations that make the game feel like a game: the storm scene, the
 * decision clock, the debrief's outcome stamp, count-up score, objective bars and the two-mode
 * pair. All decorative; none of them changes the rules or the numbers.
 */
import { useEffect, useState } from 'react';
import { OUTCOMES, SIMULATION, STAMPS, type Mode, type OutcomeId } from '../model/design';
import { score } from '../model/score';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts from 0 up to `value` over `ms`, or shows it at once when motion is reduced. */
export function CountUp({ value, ms = 900 }: { value: number; ms?: number }) {
  const [n, setN] = useState(() => (reducedMotion() ? value : 0));
  useEffect(() => {
    if (reducedMotion()) { setN(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const f = Math.min(1, (t - t0) / ms);
      setN(Math.round(value * (1 - (1 - f) ** 3)));
      if (f < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{n}</>;
}

const STAMP_ICONS = {
  barrier: (
    <>
      <rect x="3" y="7" width="18" height="6" rx="1" />
      <path d="M7 7 4 13M12 7l-3 6M17 7l-3 6M21 9l-2 4" />
      <path d="M6 13v7M18 13v7" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.3 7.5 9.5 4.4-1.2 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="m8.5 12 2.4 2.4 4.6-4.8" />
    </>
  ),
  fork: (
    <>
      <path d="M7 21v-8c0-3 2-5 5-5h7" />
      <path d="m16 5 3 3-3 3" />
      <path d="M7 13V3" />
    </>
  ),
} as const;

/** A rubber-stamp badge for an ending; it lands with a thump when it first appears. */
export function OutcomeStamp({ outcome, small = false }: { outcome: OutcomeId; small?: boolean }) {
  const st = STAMPS[outcome];
  return (
    <div className={`stamp ${st.tone} ${small ? 'small' : ''}`} role="img" aria-label={`Ending: ${st.title}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{STAMP_ICONS[st.icon]}</svg>
      <span>{st.title}</span>
    </div>
  );
}

/** One objective's 0-100 result as a bar that fills when the debrief opens. */
export function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="score-bar">
      <div className="score-bar-head"><span>{label}</span><b><CountUp value={value} />/100</b></div>
      <div className="objective-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={`${label} score`}>
        <span style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

const MODE_SHORT: Record<Mode, string> = { standard: 'Standard Information Mode', oact: 'OACT Enhanced Mode' };

/**
 * The two modes side by side: this run, and the latest run in the other mode (same alternate-route
 * setting). An empty slot invites the player to complete the pair.
 */
export function RunPair({ mode, outcome, other }: { mode: Mode; outcome: OutcomeId; other: OutcomeId | null }) {
  const slots: { m: Mode; o: OutcomeId | null; current: boolean }[] = (['standard', 'oact'] as const).map((m) => (
    m === mode ? { m, o: outcome, current: true } : { m, o: other, current: false }
  ));
  const both = other !== null;
  const diff = both ? score(OUTCOMES[outcome]) - score(OUTCOMES[other]) : 0;
  const oactDiff = mode === 'oact' ? diff : -diff;
  return (
    <div className="run-pair-wrap">
      <h3>Your runs, side by side</h3>
      <div className="run-pair">
        {slots.map(({ m, o, current }) => (
          <div key={m} className={`run-card ${current ? 'current' : ''} ${o ? '' : 'empty'}`}>
            <small>{MODE_SHORT[m]}{current ? ' · this run' : ''}</small>
            {o ? (
              <>
                <OutcomeStamp outcome={o} small />
                <b className="run-score">{score(OUTCOMES[o])}<span>/100</span></b>
                <span className="run-label">{OUTCOMES[o].label}</span>
              </>
            ) : (
              <span className="run-empty">Not played yet. Play this mode next to complete the pair.</span>
            )}
          </div>
        ))}
      </div>
      {both && (
        <p className="note">
          {oactDiff === 0
            ? 'Both modes scored the same.'
            : `OACT Enhanced Mode scored ${Math.abs(oactDiff)} points ${oactDiff > 0 ? 'higher' : 'lower'}.`}
        </p>
      )}
    </div>
  );
}

/** The storm before the decision: clouds, rain, lightning, high water and a truck on the road. */
export function WeatherScene() {
  return (
    <svg className="weather-scene" viewBox="0 0 600 120" preserveAspectRatio="xMidYMid slice" role="img"
      aria-label="Illustration: storm clouds and heavy rain over a highway with a truck">
      <defs>
        <linearGradient id="ws-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b1d2b" />
          <stop offset="1" stopColor="#173447" />
        </linearGradient>
        <pattern id="ws-rain" width="12" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(16)">
          <line x1="0" y1="0" x2="0" y2="8" className="ws-drop" />
        </pattern>
      </defs>
      <rect width="600" height="120" fill="url(#ws-sky)" />
      <path className="ws-bolt" d="M402 18 392 44h9l-8 24 20-32h-10l8-18z" />
      <g className="ws-clouds">
        <g className="ws-cloud a"><ellipse cx="90" cy="26" rx="60" ry="16" /><ellipse cx="130" cy="18" rx="36" ry="14" /><ellipse cx="60" cy="20" rx="28" ry="11" /></g>
        <g className="ws-cloud b"><ellipse cx="330" cy="22" rx="70" ry="17" /><ellipse cx="370" cy="13" rx="40" ry="14" /><ellipse cx="300" cy="14" rx="30" ry="11" /></g>
        <g className="ws-cloud c"><ellipse cx="520" cy="28" rx="64" ry="15" /><ellipse cx="548" cy="18" rx="34" ry="13" /></g>
      </g>
      <rect y="30" width="600" height="90" fill="url(#ws-rain)" className="ws-rain" />
      <path className="ws-hills" d="M0 86 C80 70 140 78 210 84 S360 70 430 80 540 74 600 82 V120 H0Z" />
      <path className="ws-water" d="M0 104 q15 -4 30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 V120 H0Z" />
      <rect className="ws-road" y="90" width="600" height="10" />
      <line className="ws-lane" x1="0" y1="95" x2="600" y2="95" />
      <g className="ws-truck">
        <rect x="-26" y="-14" width="22" height="12" rx="1.5" className="ws-box" />
        <path d="M-3 -10h7l5 5v3h-12z" className="ws-cab" />
        <circle cx="-20" cy="-1" r="3" className="ws-wheel" />
        <circle cx="4" cy="-1" r="3" className="ws-wheel" />
      </g>
    </svg>
  );
}

/** Planning clock: an analog clock at 7:30 am and how long until the planned 3:30 pm passage. */
export function DecisionClock() {
  const [ph, pm] = SIMULATION.planningClock.split(':').map(Number);
  const [qh, qm] = SIMULATION.plannedPassageClock.split(':').map(Number);
  const hoursLeft = (qh * 60 + qm - (ph * 60 + pm)) / 60;
  const hourDeg = ((ph % 12) + pm / 60) * 30;
  const minDeg = pm * 6;
  const fmt = (h: number, m: number) => `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  return (
    <div className="decision-clock">
      <svg viewBox="-20 -20 40 40" aria-hidden="true">
        <circle r="18" className="dc-face" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1="0" y1="-15" x2="0" y2={i % 3 === 0 ? -12 : -13.5} transform={`rotate(${i * 30})`} className="dc-tick" />
        ))}
        <line x1="0" y1="2" x2="0" y2="-9" transform={`rotate(${hourDeg})`} className="dc-hour" />
        <line x1="0" y1="3" x2="0" y2="-13" transform={`rotate(${minDeg})`} className="dc-min" />
        <line x1="0" y1="4" x2="0" y2="-14" className="dc-sec" />
        <circle r="1.6" className="dc-pin" />
      </svg>
      <div className="dc-text">
        <div className="dc-row"><span>Now <b>{fmt(ph, pm)}</b></span><span>Planned passage <b>{fmt(qh, qm)}</b></span></div>
        <div className="dc-bar"><span /></div>
        <small>{hoursLeft} hours until your truck is due to pass Lodi–Acampo.</small>
      </div>
    </div>
  );
}
