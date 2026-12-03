/** The five screens. Each is a plain component driven by the reducer's state and dispatch. */
import type { Dispatch } from 'react';
import { createPortal } from 'react-dom';
import { CorridorMap } from '../components/CorridorMap';
import { HourChart } from '../components/HourChart';
import { SCENARIO, type HourObs } from '../data/scenario';
import {
  DASHBOARD_URL, INITIAL_CHOICES, isEligible, OUTCOMES, SIMULATION, tacticalChoices, TEXT,
  type ChoiceText, type OutcomeId,
} from '../model/design';
import { comparisonRun, newRunId, type Action, type GameState } from '../model/game';
import { score } from '../model/score';
import { truckAt, truckForOutcome } from '../model/truck';

type P = { s: GameState; dispatch: Dispatch<Action> };
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
const hhmm = (iso: string) => iso.slice(11, 16);
const MODE_LABEL = { standard: 'Standard information', oact: 'OACT enhanced' } as const;
/** "100% observed all day", or the range across the day's 24 hours if it varied. */
const coverage = (series: HourObs[]): string => {
  const v = series.map((o) => o.pct_observed);
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo === hi ? `${lo}% observed all day` : `${lo}–${hi}% observed across the day`;
};
const at = (series: HourObs[], hour: number): HourObs =>
  series.find((o) => o.hour === hour) ?? { hour, speed_mph: NaN, flow: NaN, pct_observed: 0 };

function ChoiceButton({ c, onPick, feasible }: { c: ChoiceText; onPick: () => void; feasible: boolean }) {
  return (
    <button className="choice" disabled={c.disabled} onClick={onPick} data-key={c.key}>
      <span className="key">{c.key}</span>
      <span className="choice-text">
        <b>{c.label}</b>
        <small>{feasible && c.subtitleIfFeasible ? c.subtitleIfFeasible : c.subtitle}</small>
      </span>
    </button>
  );
}

export function Mission({ s, dispatch }: P) {
  return (
    <div className="grid two">
      <section className="panel hero">
        <div className="eyebrow">01 · Mission</div>
        <h1>{TEXT.title}.</h1>
        <p className="lead">{TEXT.subtitle}</p>
        <div className="tiles">
          <div className="tile"><small>Role</small><b>Freight dispatcher</b></div>
          <div className="tile"><small>Illustrative load</small><b>{money(SIMULATION.cargoReferenceUsd)}</b></div>
          <div className="tile"><small>Play time</small><b>2–3 min</b></div>
        </div>
        <p className="note">
          You are planning a northbound agricultural shipment with a planned afternoon passage through
          Lodi–Acampo on January 16, 2023. The shipment and its timing are simulated; the road
          reports you will see are historical.
        </p>
        <h3>Choose an information mode</h3>
        <div className="choices">
          {(['standard', 'oact'] as const).map((m, i) => (
            <button key={m} className="choice mode" data-key={String(i + 1)}
              onClick={() => dispatch({ type: 'start', mode: m, runId: newRunId() })}>
              <span className="key">{i + 1}</span>
              <span className="choice-text">
                <b>{MODE_LABEL[m]}</b>
                <small>{m === 'standard'
                  ? 'Regional advisory and ordinary road-status checks.'
                  : 'The same baseline, plus an illustrative corridor-risk evidence card.'}</small>
              </span>
            </button>
          ))}
        </div>
        <details className="facilitator">
          <summary>Facilitator setting</summary>
          <label>
            <input type="checkbox" checked={s.feasible}
              onChange={(e) => dispatch({ type: 'setFeasible', feasible: e.target.checked })} />
            {' '}Enable a hypothetical feasible alternate route
          </label>
          <p className="note">Default: unavailable/unverified. Keep it the same for comparison runs. This is not a historical I-5 status.</p>
        </details>
      </section>
      <section className="panel">
        <CorridorMap caption="SR-99 near Lodi–Acampo, San Joaquin County. What happened is revealed after your dispatch decision." />
        <p className="note">No names and no network logging. Keys: 1–3 to choose, Ctrl+Alt+R to restart the current run.</p>
        {s.history.length > 0 && (
          <button className="ghost" onClick={() => dispatch({ type: 'clearHistory' })}>Clear local runs ({s.history.length})</button>
        )}
      </section>
    </div>
  );
}

export function StormContext({ dispatch }: P) {
  return (
    <div className="grid two">
      <section className="panel">
        <div className="eyebrow">Pre-trip · January 14–15</div>
        <h1>Persistent winter storms</h1>
        <div className="tile advisory">
          <h3>Regional weather context</h3>
          Heavy rain and potentially hazardous conditions are possible.
        </div>
        <p className="note">Shared context for both modes, informed by retrospective data. No precise historical forecast or road status is asserted.</p>
        <h3>Your mission</h3>
        <p>Plan an afternoon passage on SR-99. Balance safety, delivery time and operating cost.</p>
        <button className="primary" onClick={() => dispatch({ type: 'continue' })}>Continue to dispatch →</button>
      </section>
      <section className="panel storm"><CorridorMap /></section>
    </div>
  );
}

export function Dispatch({ s, dispatch }: P) {
  const w = SCENARIO.weather;
  return (
    <div className="grid two">
      <section className="panel">
        <div className="eyebrow">Jan 16 · {SIMULATION.planningClock} · simulated planning time</div>
        <h1>Make your dispatch decision</h1>
        <div className="tile advisory">
          <h3>Standard regional advisory</h3>
          {TEXT.baselineAdvisory}
        </div>
        {s.mode === 'oact' && (
          <div className="evidence">
            <span className="tag">{TEXT.oactCard.label}</span>
            <h3>{TEXT.oactCard.headline}</h3>
            <div className="drivers">{TEXT.oactCard.drivers.map((d) => <span key={d} className="tag soft">{d}</span>)}</div>
            <ul className="stats">
              <li><b>{w.ar_days} of {w.window_days}</b> prior days classed as atmospheric-river days</li>
              <li><b>{w.prior_flood_reports.length}</b> flooding reports at the Woodbridge Rd off-ramp on January 15</li>
              <li><b>{w.soil_moisture_pct_prior_window}th percentile</b> soil moisture on January 15 vs. Dec 1–Jan 15 ({w.soil_moisture_prior_n} county-days)</li>
            </ul>
            <p>{TEXT.oactCard.action}</p>
            <small>{TEXT.oactCard.note}</small>
          </div>
        )}
        <p className="note">The same three choices and outcome rules apply in both modes.</p>
      </section>
      <section className="panel">
        <h2>Choose one strategy</h2>
        <div className="choices">
          {INITIAL_CHOICES.map((c) => (
            <ChoiceButton key={c.id} c={c} feasible={false} onPick={() => dispatch({ type: 'choose', choice: c.id })} />
          ))}
        </div>
      </section>
    </div>
  );
}

export function Replay({ s, dispatch }: P) {
  const steps = SCENARIO.replay;
  const e = steps[s.step];
  const locked = s.step === steps.length - 1;
  const choice = s.choice!;
  const pose = truckAt(choice, e.time, locked);
  const chosen = INITIAL_CHOICES.find((c) => c.id === choice)!;
  const statusText = pose.status === 'staged'
    ? (choice === 'stage' ? 'Staged' : 'Staged · checking I-5')
    : pose.offMapSouth ? 'En route (south)' : pose.status === 'approaching' ? 'Approaching' : 'En route';
  return (
    <div className="grid two">
      <section className="panel">
        <div className="eyebrow">Historical replay · step {s.step + 1} of {steps.length} · marker {s.step + 1} on the map</div>
        <h1><span className="clock">{hhmm(e.time)}</span> {e.place}</h1>
        <div className="timeline" role="tablist" aria-label="Replay checkpoints">
          {steps.map((x, i) => (
            <button key={x.id} role="tab" aria-selected={i === s.step}
              className={`tick ${i === s.step ? 'active' : ''} ${i < s.step ? 'past' : ''} ${x.kind}`}
              onClick={() => dispatch({ type: 'seek', step: i })}><b>{i + 1}</b> {hhmm(x.time)}</button>
          ))}
        </div>
        <CorridorMap
          revealedStep={s.step}
          closureState={s.step >= 2 ? (locked ? 'locked' : 'developing') : 'hidden'}
          truckMeasure={pose.measure}
          truckStatus={statusText}
          highlightI5={choice === 'review_alternate'}
        />
        <h3 className="report-summary">{e.summary}</h3>
        <p className="note">
          {e.kind === 'chp'
            ? `CHP incident ${e.incident_id}${e.detail_id ? ` · log entry ${e.detail_id}` : ''}. Time as recorded; when the public could see it is unverified.`
            : `PeMS station ${e.station}, 100% observed. Hour label, not an exact event time.`}
          {' '}The truck's position is a simulation rule, not tracked movement.
        </p>
      </section>
      <section className="panel">
        <div className="eyebrow">Your plan · locked in</div>
        <h2>{chosen.label}</h2>
        <div className="row">
          {s.step > 0 && <button onClick={() => dispatch({ type: 'seek', step: s.step - 1 })}>← Previous</button>}
          {!locked && <button className="primary" onClick={() => dispatch({ type: 'seek', step: s.step + 1 })}>Next update →</button>}
          {!locked && <button onClick={() => dispatch({ type: 'seek', step: steps.length - 1 })}>Skip to {hhmm(steps[steps.length - 1].time)} closure</button>}
        </div>
        {locked && (
          <>
            <div className="alert" id="decision">
              <h3>Modeled passage locked</h3>
              Northbound lanes reported closed at Turner Road. The modeled truck cannot enter the closed segment.
            </div>
            <div className="choices">
              {tacticalChoices(choice).map((c) => (
                <ChoiceButton key={c.id} c={c} feasible={s.feasible}
                  onPick={() => dispatch({ type: 'resolve', tactical: c.id })} />
              ))}
            </div>
          </>
        )}
        <p className="note">The planned {SIMULATION.plannedPassageClock} passage and the closure lock are simulation rules.</p>
      </section>
      {createPortal(<nav className="replay-bar" aria-label="Replay controls">
        <span className="bar-clock">{hhmm(e.time)} · {s.step + 1}/{steps.length}</span>
        {s.step > 0 && <button onClick={() => dispatch({ type: 'seek', step: s.step - 1 })} aria-label="Previous update">←</button>}
        {!locked && <button className="primary" onClick={() => dispatch({ type: 'seek', step: s.step + 1 })}>Next →</button>}
        {!locked && <button onClick={() => dispatch({ type: 'seek', step: steps.length - 1 })}>Skip to {hhmm(steps[steps.length - 1].time)}</button>}
        {locked && (
          <button className="primary"
            onClick={() => document.getElementById('decision')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            Choose your action ↓
          </button>
        )}
      </nav>, document.body)}
    </div>
  );
}

export function Debrief({ s, dispatch }: P) {
  const id = s.outcome as OutcomeId;
  const o = OUTCOMES[id];
  const prev = comparisonRun(s);
  const end = truckForOutcome(id);
  const w = SCENARIO.weather;
  const obs = SCENARIO.observations;
  const later = SCENARIO.later_reports;
  const estimatedCount = SCENARIO.detector_contrast_noon.filter((r) => r.pct_observed === 0).length;
  return (
    <>
      <section className="panel result">
        <div className="eyebrow">Simulated outcome · {MODE_LABEL[s.mode]}</div>
        <h1>{o.label}</h1>
        <div className="tiles">
          <div className="tile big"><small>Resilience score</small><b className="score">{score(o)}<span>/100</span></b></div>
          <div className="tile"><small>Extra cost</small><b>{money(o.incrementalCostUsd)}</b></div>
          <div className="tile"><small>Extra delay</small><b>{o.additionalDelayHours} h</b></div>
          <div className="tile"><small>Safety penalty</small><b>{o.riskPenalty}/100</b></div>
        </div>
        <p className="note">These are modeled design parameters, not actual losses, travel times or safety probabilities.</p>
        {prev && (
          <>
            <h3>Your two runs</h3>
            <table className="cards">
              <thead><tr><th>Mode</th><th>Outcome</th><th>Score</th></tr></thead>
              <tbody>
                <tr><td data-label="Mode" className="card-title">{MODE_LABEL[prev.mode]}</td><td data-label="Outcome">{OUTCOMES[prev.outcome].label}</td><td data-label="Score">{score(OUTCOMES[prev.outcome])}</td></tr>
                <tr className="selected"><td data-label="Mode" className="card-title">{MODE_LABEL[s.mode]} · this run</td><td data-label="Outcome">{o.label}</td><td data-label="Score">{score(o)}</td></tr>
              </tbody>
            </table>
            <p className="note">Playing twice is not independent experimental evidence.</p>
          </>
        )}
        <h3>All modeled strategies</h3>
        <p className="note">All six endpoints; four are reachable under the current feasibility setting. Assumptions, not measured benefits.</p>
        <div className="table-scroll">
          <table className="cards">
            <thead><tr><th>Strategy</th><th>Cost</th><th>Delay</th><th>Safety penalty</th><th>Score</th><th>Availability</th></tr></thead>
            <tbody>
              {(Object.entries(OUTCOMES) as [OutcomeId, typeof o][])
                .sort((a, b) => score(b[1]) - score(a[1]))
                .map(([k, v]) => (
                  <tr key={k} className={`${k === id ? 'selected' : ''} ${isEligible(v, s.feasible) ? '' : 'unavailable'}`}>
                    <td data-label="Strategy" className="card-title">{v.label}{k === id ? ' · yours' : ''}</td>
                    <td data-label="Cost">{money(v.incrementalCostUsd)}</td>
                    <td data-label="Delay">{v.additionalDelayHours} h</td><td data-label="Safety penalty">{v.riskPenalty}/100</td>
                    <td data-label="Score">{score(v)}</td>
                    <td data-label="Availability">{isEligible(v, s.feasible) ? 'Available' : 'Other setting only'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid two">
        <section className="panel">
          <span className="tag">Historical · northbound sensors</span>
          <h2>Speed fell, then rebounded</h2>
          <HourChart field="speed_mph" max={80} title="Reported speed (mph)" marks={[12, 17]} series={[
            { data: obs.woodbridge_nb, label: `Woodbridge Rd NB · ${coverage(obs.woodbridge_nb)}`, className: 'observed' },
            { data: obs.turner_nb, label: `Turner Rd NB · ${coverage(obs.turner_nb)} (PeMS estimate)`, className: 'estimated', dashed: true },
          ]} />
          <p>At noon the observed sensor read <b>{at(obs.woodbridge_nb, 12).speed_mph} mph</b>. The neighbouring sensor showed {at(obs.turner_nb, 12).speed_mph} mph, but it was a PeMS estimate with no real readings.</p>
        </section>
        <section className="panel">
          <span className="tag">Historical · same sensor</span>
          <h2>But traffic flow collapsed</h2>
          <HourChart field="flow" max={2000} title="Vehicles per hour" bars series={[
            { data: obs.woodbridge_nb, label: 'Woodbridge Rd NB', className: 'observed' },
          ]} />
          <p>At 17:00 the speed read {at(obs.woodbridge_nb, 17).speed_mph} mph with only <b>{at(obs.woodbridge_nb, 17).flow} vehicles</b> that hour. Speed alone does not show the road reopened.</p>
        </section>
      </div>

      <div className="grid two">
        <section className="panel">
          <h2>Where your plan ended</h2>
          <CorridorMap revealedStep={SCENARIO.replay.length - 1} closureState="locked"
            truckMeasure={end.measure} truckOnI5={end.onI5} highlightI5={end.onI5}
            truckStatus={end.onI5 ? 'Hypothetical I-5 alternate' : 'Simulated end position'} />
        </section>
        <section className="panel">
          <h2>What happened next</h2>
          <ul className="later">
            {later.map((r) => <li key={r.id}><span className="clock">{hhmm(r.time)}</span> {r.summary}</li>)}
          </ul>
          <h2>Evidence and uncertainty</h2>
          <p>
            {estimatedCount} of the {SCENARIO.detector_contrast_noon.length} sensors around the closure had 0%
            observed data at noon: PeMS filled them with estimates. The nearby truck count ({SCENARIO.freight.location}) is an annual estimate of
            {' '}{SCENARIO.freight.truck_aadt.toLocaleString('en-US')} trucks/day, not the number affected by the flood.
            No reopening time is confirmed.
          </p>
          <div className="table-scroll">
            <table className="cards">
              <thead><tr><th>Sensor (noon)</th><th>Dir</th><th>Observed</th><th>mph</th><th>Flow</th></tr></thead>
              <tbody>
                {SCENARIO.detector_contrast_noon.map((r) => (
                  <tr key={r.station} className={r.pct_observed === 0 ? 'estimated-row' : ''}>
                    <td data-label="Sensor" className="card-title">{r.name}</td><td data-label="Direction">{r.direction}</td>
                    <td data-label="Observed at noon">{r.pct_observed}%</td><td data-label="Speed (mph)">{r.speed_mph}</td>
                    <td data-label="Flow">{r.flow}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">
            Weather: {w.ar_days} of {w.window_days} prior days had an atmospheric-river category. January 15 soil
            moisture ranks at the {w.soil_moisture_pct_full_period}th percentile of all Dec–Mar days (includes later
            dates; debrief only). The OACT card used the prior-window figure, and its 07:30 availability is assumed.
          </p>
          <details>
            <summary>Sources</summary>
            <ul className="sources">{SCENARIO.sources.map((x) => <li key={x}>{x}</li>)}</ul>
            <p className="note">{SCENARIO.time_note}</p>
          </details>
        </section>
      </div>

      <section className="panel closing">
        <h2>Question for Caltrans and PATH</h2>
        <p className="lead">{TEXT.debriefQuestion}</p>
        <div className="row">
          <button className="primary" onClick={() => dispatch({ type: 'playAgain' })}>Play again in the other mode</button>
          <a className="button" href={DASHBOARD_URL} target="_blank" rel="noopener noreferrer">Back to the OACT dashboard</a>
        </div>
        <p className="note">Keep the feasibility setting unchanged when comparing modes.</p>
      </section>
    </>
  );
}
