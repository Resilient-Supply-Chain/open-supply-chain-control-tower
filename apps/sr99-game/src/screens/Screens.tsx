/** The five screens. Each is a plain component driven by the reducer's state and dispatch. */
import type { Dispatch } from 'react';
import { createPortal } from 'react-dom';
import { CorridorMap } from '../components/CorridorMap';
import { HourChart } from '../components/HourChart';
import { Objectives } from '../components/Objectives';
import { SCENARIO, type HourObs } from '../data/scenario';
import {
  DASHBOARD_URL, INITIAL_CHOICES, isEligible, OUTCOMES, SCORING, SIMULATION, tacticalChoices, TEXT,
  type ChoiceText, type OutcomeId,
} from '../model/design';
import { comparisonRun, newRunId, type Action, type GameState } from '../model/game';
import { score } from '../model/score';
import { truckAt, truckForOutcome } from '../model/truck';

type P = { s: GameState; dispatch: Dispatch<Action> };
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
const hhmm = (iso: string) => iso.slice(11, 16);
const pct = (w: number) => `${Math.round(w * 100)}%`;
/** "15:30" -> "3:30 pm" for prose; the replay keeps 24-hour clocks. */
const ampm = (clock: string) => {
  const [h, m] = clock.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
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
        <div className="eyebrow">0 · Mission</div>
        <h1>{TEXT.title}</h1>
        <p className="lead">{TEXT.intro}</p>
        <Objectives />
        <h2 className="start-title">{TEXT.subtitle}</h2>
        <p className="start-sub">Choose how much information you get. Tip: play once in each mode, then compare your results.</p>
        <div className="choices">
          {(['standard', 'oact'] as const).map((m, i) => (
            <button key={m} className="choice mode" data-key={String(i + 1)}
              onClick={() => dispatch({ type: 'start', mode: m, runId: newRunId() })}>
              <span className="key">{i + 1}</span>
              <span className="choice-text">
                <b>{MODE_LABEL[m]}</b>
                <small>{m === 'standard'
                  ? 'The usual: a regional weather advisory and road-status checks.'
                  : 'The same, plus an OACT risk card for this stretch of SR-99.'}</small>
              </span>
              <span className="go" aria-hidden="true">Start →</span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <CorridorMap caption="SR-99 near Lodi–Acampo, San Joaquin County. You’ll see what happened after you decide." />
        <div className="tiles">
          <div className="tile"><small>Your role</small><b>Freight dispatcher</b></div>
          <div className="tile"><small>Load value</small><b>{money(SIMULATION.cargoReferenceUsd)}</b></div>
          <div className="tile"><small>Play time</small><b>2–3 min</b></div>
        </div>
        <p className="note">
          Your truck is carrying farm produce north through Lodi–Acampo on the afternoon of
          January 16, 2023. The truck, its load and its schedule are made up; the road reports you’ll
          see are real historical records.
        </p>
        <p className="note">Nothing is sent anywhere and no names are collected. Shortcuts: press 1–3 to choose, Ctrl+Alt+R to restart.</p>
        <details className="facilitator">
          <summary>Advanced settings</summary>
          <label>
            <input type="checkbox" checked={s.feasible}
              onChange={(e) => dispatch({ type: 'setFeasible', feasible: e.target.checked })} />
            {' '}Pretend a safe alternate route (I-5) is open
          </label>
          <p className="note">Off by default. Keep the same setting across runs so they can be compared. This is a what-if, not I-5’s real status that day.</p>
        </details>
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
        <div className="eyebrow">1 · Before the trip · January 14–15</div>
        <h1>Storm after storm</h1>
        <div className="tile advisory">
          <h3>Regional weather outlook</h3>
          Heavy rain and possibly hazardous conditions.
        </div>
        <p className="note">Everyone sees this, in either mode. It is based on records from the time, not an exact forecast or road report.</p>
        <h3>Your goal</h3>
        <p>
          Get the truck through SR-99 this afternoon. Safety counts most
          ({pct(SCORING.weights.safety)}), then delay ({pct(SCORING.weights.delay)}), then cost ({pct(SCORING.weights.cost)}).
        </p>
        <button className="primary" onClick={() => dispatch({ type: 'continue' })}>Next: make your decision →</button>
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
        <div className="eyebrow">2 · January 16 · {ampm(SIMULATION.planningClock)} (simulated planning time)</div>
        <h1>What should your truck do?</h1>
        <div className="tile advisory">
          <h3>Regional weather advisory</h3>
          {TEXT.baselineAdvisory}
        </div>
        {s.mode === 'oact' && (
          <div className="evidence">
            <span className="tag">{TEXT.oactCard.label}</span>
            <h3>{TEXT.oactCard.headline}</h3>
            <div className="drivers">{TEXT.oactCard.drivers.map((d) => <span key={d} className="tag soft">{d}</span>)}</div>
            <ul className="stats">
              <li><b>{w.ar_days} of the last {w.window_days} days</b> had atmospheric-river storms</li>
              <li><b>{w.prior_flood_reports.length} flooding reports</b> at the Woodbridge Rd off-ramp on January 15</li>
              <li>Soil on January 15 was wetter than about <b>{Math.round(w.soil_moisture_pct_prior_window)}%</b> of county-days from December 1 to January 15 ({w.soil_moisture_prior_n} county-days compared)</li>
            </ul>
            <p>{TEXT.oactCard.action}</p>
            <small>{TEXT.oactCard.note}</small>
          </div>
        )}
        <p className="note">Both modes get the same three options, and the same rules decide how each one turns out.</p>
      </section>
      <section className="panel">
        <h2>Pick one strategy</h2>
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
        <div className="eyebrow">3 · Replay · update {s.step + 1} of {steps.length} · point {s.step + 1} on the map</div>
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
          logNote={false}
        />
        <h3 className="report-summary">{e.summary}</h3>
        <p className="report-source">
          Source: {e.kind === 'chp'
            ? `California Highway Patrol (CHP) incident ${e.incident_id}${e.detail_id ? ` · log entry ${e.detail_id}` : ''}`
            : `Caltrans traffic sensor (PeMS) ${e.station} · 100% real readings`}
        </p>
      </section>
      <section className="panel">
        <div className="eyebrow">Your plan · locked in</div>
        <p className="note">Step through the real road reports from that day and watch how your plan plays out.</p>
        <h2>{chosen.label}</h2>
        <div className="row">
          {s.step > 0 && <button onClick={() => dispatch({ type: 'seek', step: s.step - 1 })}>← Previous</button>}
          {!locked && <button className="primary" onClick={() => dispatch({ type: 'seek', step: s.step + 1 })}>Next update →</button>}
          {!locked && <button onClick={() => dispatch({ type: 'seek', step: steps.length - 1 })}>Skip to the {hhmm(steps[steps.length - 1].time)} closure</button>}
        </div>
        {locked && (
          <>
            <div className="alert" id="decision">
              <h3>The road is closed</h3>
              Northbound lanes are reported closed at Turner Road, and your truck can’t enter the closed
              section. What do you do now?
            </div>
            <div className="choices">
              {tacticalChoices(choice).map((c) => (
                <ChoiceButton key={c.id} c={c} feasible={s.feasible}
                  onPick={() => dispatch({ type: 'resolve', tactical: c.id })} />
              ))}
            </div>
          </>
        )}
        <details className="about-replay">
          <summary>About this replay</summary>
          <ul>
            <li>The road reports are real records. Steps 3–8 are entries in one CHP incident log, mapped at
              that incident’s reported location; the places they name (Turner Rd, Beckman Rd, Mokelumne River)
              are in the entry text.</li>
            <li>CHP times are as logged; we don’t know exactly when the public could see them. PeMS times are
              hourly labels, not the exact moment.</li>
            <li>Your truck’s position follows a simulation rule; it is not real tracking.</li>
            <li>The planned {ampm(SIMULATION.plannedPassageClock)} passage and the rule that the closure stops
              your truck are part of the simulation.</li>
          </ul>
        </details>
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
        <div className="eyebrow">4 · Debrief · your simulated result · {MODE_LABEL[s.mode]}</div>
        <h1>{o.label}</h1>
        <div className="tiles">
          <div className="tile big"><small>Resilience score · higher is better</small><b className="score">{score(o)}<span>/100</span></b></div>
          <div className="tile"><small>Extra cost</small><b>{money(o.incrementalCostUsd)}</b></div>
          <div className="tile"><small>Extra delay</small><b>{o.additionalDelayHours} h</b></div>
          <div className="tile"><small>Safety penalty · lower is better</small><b>{o.riskPenalty}/100</b></div>
        </div>
        <p className="note">
          The score combines safety ({pct(SCORING.weights.safety)}), delay ({pct(SCORING.weights.delay)}) and
          cost ({pct(SCORING.weights.cost)}). These numbers are set by the game’s design; they are not real
          losses, travel times or accident odds.
        </p>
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
            <p className="note">Two runs by the same player are not a scientific experiment.</p>
          </>
        )}
        <h3>How every possible ending scores</h3>
        <p className="note">
          The game has six endings; {Object.values(OUTCOMES).filter((v) => isEligible(v, s.feasible)).length} of
          them are possible with the current alternate-route setting.
        </p>
        <div className="table-scroll">
          <table className="cards">
            <thead><tr><th>Ending</th><th>Cost</th><th>Delay</th><th>Safety penalty</th><th>Score</th><th>Possible now?</th></tr></thead>
            <tbody>
              {(Object.entries(OUTCOMES) as [OutcomeId, typeof o][])
                .sort((a, b) => score(b[1]) - score(a[1]))
                .map(([k, v]) => (
                  <tr key={k} className={`${k === id ? 'selected' : ''} ${isEligible(v, s.feasible) ? '' : 'unavailable'}`}>
                    <td data-label="Ending" className="card-title">{v.label}{k === id ? ' · yours' : ''}</td>
                    <td data-label="Cost">{money(v.incrementalCostUsd)}</td>
                    <td data-label="Delay">{v.additionalDelayHours} h</td><td data-label="Safety penalty">{v.riskPenalty}/100</td>
                    <td data-label="Score">{score(v)}</td>
                    <td data-label="Possible now?">{isEligible(v, s.feasible) ? 'Yes' : 'Only with the other route setting'}</td>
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
          <p>At noon the sensor with real readings showed <b>{at(obs.woodbridge_nb, 12).speed_mph} mph</b>. The sensor next to it showed {at(obs.turner_nb, 12).speed_mph} mph, but that number was a PeMS estimate with no real readings behind it.</p>
        </section>
        <section className="panel">
          <span className="tag">Historical · same sensor</span>
          <h2>But traffic flow collapsed</h2>
          <HourChart field="flow" max={2000} title="Vehicles per hour" bars series={[
            { data: obs.woodbridge_nb, label: 'Woodbridge Rd NB', className: 'observed' },
          ]} />
          <p>At 17:00 the speed read {at(obs.woodbridge_nb, 17).speed_mph} mph, but only <b>{at(obs.woodbridge_nb, 17).flow} vehicles</b> passed that hour. A normal speed on its own does not mean the road had reopened.</p>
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
          <h2>Later that day on SR-99</h2>
          <p className="note">
            Real CHP log entries from the same incident, after the {hhmm(SCENARIO.replay[SCENARIO.replay.length - 1].time)} closure
            you saw in the replay. They show the road stayed disrupted into the evening.
          </p>
          <ul className="later">
            {later.map((r) => <li key={r.id}><span className="clock">{hhmm(r.time)}</span> {r.summary}</li>)}
          </ul>
          <h2>Evidence and uncertainty: how sure can we be?</h2>
          <p>
            At noon, {estimatedCount} of the {SCENARIO.detector_contrast_noon.length} sensors around the closure had
            no real readings (0% observed), so PeMS filled them in with estimates. The nearby truck count
            ({SCENARIO.freight.location}) is a yearly average of {SCENARIO.freight.truck_aadt.toLocaleString('en-US')} trucks
            a day, not the number of trucks the flood actually affected. No reopening time is confirmed.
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
            Weather: {w.ar_days} of the {w.window_days} days before had an atmospheric-river storm. Compared with
            all December–March days, January 15 soil was wetter than about {Math.round(w.soil_moisture_pct_full_period)}% of them.
            That comparison uses later dates too, so it appears only here in the debrief. The OACT card used the
            earlier-days-only figure, and assumes the card was ready by {ampm(SIMULATION.planningClock)}.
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
        <p className="note">Keep the alternate-route setting the same when you compare the two modes.</p>
      </section>
    </>
  );
}
