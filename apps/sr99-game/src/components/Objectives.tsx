/** The mission's scoring priorities: one row per objective, bar length = its weight in SCORING. */
import type { ReactElement } from 'react';
import { OBJECTIVES, SCORING, TEXT } from '../model/design';

const ICONS: Record<(typeof OBJECTIVES)[number]['id'], ReactElement> = {
  safety: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.3 7.5 9.5 4.4-1.2 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="m8.5 12 2.4 2.4 4.6-4.8" />
    </svg>
  ),
  delay: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  ),
  cost: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v18" />
      <path d="M16.5 7.5c-.6-1.5-2.3-2.5-4.5-2.5-2.6 0-4.5 1.4-4.5 3.4 0 4.6 9.3 2.4 9.3 7.2 0 2-2 3.4-4.8 3.4-2.4 0-4.2-1.1-4.8-2.8" />
    </svg>
  ),
};

export function Objectives() {
  return (
    <section className="objectives" aria-labelledby="objectives-title">
      <h2 id="objectives-title">Your decision-making objectives</h2>
      <p className="objectives-sub">Balance safety, delivery time and additional transportation costs.</p>
      <ul>
        {OBJECTIVES.map((o) => {
          const pct = Math.round(SCORING.weights[o.id] * 100);
          return (
            <li key={o.id} className={`objective ${o.id}`}>
              <span className="objective-icon">{ICONS[o.id]}</span>
              <div className="objective-body">
                <div className="objective-head">
                  <b>{o.label}</b>
                  <span className="objective-pct">{pct}%</span>
                </div>
                <small>{o.text}</small>
                <div className="objective-bar" role="meter" aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={pct} aria-label={`${o.label} weight`}>
                  <span style={{ width: `${pct}%` }} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="objectives-note">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>
        <span>{TEXT.objectivesNote}</span>
      </p>
    </section>
  );
}
