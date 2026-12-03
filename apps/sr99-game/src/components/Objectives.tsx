/** The mission's scoring priorities: one row per objective, bar length = its weight in SCORING. */
import { OBJECTIVES, SCORING, TEXT } from '../model/design';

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
              <div className="objective-body">
                <div className="objective-head">
                  <b>{o.label}</b>
                  <span className="objective-pct">{pct}%</span>
                </div>
                <div className="objective-bar" role="meter" aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={pct} aria-label={`${o.label} weight`}>
                  <span style={{ width: `${pct}%` }} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="objectives-note">{TEXT.objectivesNote}</p>
    </section>
  );
}
