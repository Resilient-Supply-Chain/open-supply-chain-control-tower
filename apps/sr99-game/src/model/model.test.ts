import { describe, expect, it } from 'vitest';
import {
  INITIAL_CHOICES,
  isEligible,
  OUTCOMES,
  resolveOutcome,
  SIMULATION,
  tacticalChoices,
  type InitialChoice,
  type OutcomeId,
} from './design';
import { score, subScores } from './score';
import { comparisonRun, freshState, makeReducer, type GameState } from './game';
import { fitProjection, minutesOfDay, pointAtMeasure, sliceBetween } from './geo';
import { tripMeasure, truckAt, truckForOutcome, TRUCK } from './truck';
import { SCENARIO } from '../data/scenario';

const STEPS = SCENARIO.replay.length;
const reduce = makeReducer(STEPS);

function play(mode: 'standard' | 'oact', feasible: boolean, choice: InitialChoice, tactical: string, start?: GameState) {
  let s = start ?? freshState(feasible);
  s = reduce(s, { type: 'setFeasible', feasible });
  s = reduce(s, { type: 'start', mode, runId: `r-${mode}-${choice}-${tactical}` });
  s = reduce(s, { type: 'continue' });
  s = reduce(s, { type: 'choose', choice });
  s = reduce(s, { type: 'seek', step: STEPS - 1 });
  return reduce(s, { type: 'resolve', tactical });
}

describe('scoring', () => {
  it.each(Object.entries(OUTCOMES))('%s sub-scores weight back to the total', (_, o) => {
    const sub = subScores(o);
    const total = 0.5 * sub.safety + 0.3 * sub.delay + 0.2 * sub.cost;
    expect(Math.abs(total - score(o))).toBeLessThanOrEqual(1);
  });
  it.each(Object.entries(OUTCOMES))('%s reproduces the v0.3 score', (_, o) => {
    expect(score(o)).toBe(o.v03Score);
  });
  it('rejects out-of-range inputs', () => {
    expect(() => score({ ...OUTCOMES.stage_hold, riskPenalty: 101 })).toThrow(RangeError);
    expect(() => score({ ...OUTCOMES.stage_hold, additionalDelayHours: -1 })).toThrow(RangeError);
  });
});

describe('decision rules', () => {
  const cases: [InitialChoice, string, boolean, OutcomeId][] = [
    ['proceed', 'hold', false, 'proceed_hold'],
    ['proceed', 'hold', true, 'proceed_hold'],
    ['proceed', 'review_authorized_diversion', false, 'proceed_review_failed_hold'],
    ['proceed', 'review_authorized_diversion', true, 'proceed_divert_feasible'],
    ['stage', 'continue_safe_hold', false, 'stage_hold'],
    ['stage', 'continue_safe_hold', true, 'stage_hold'],
    ['review_alternate', 'complete_review', false, 'review_unavailable_stage'],
    ['review_alternate', 'complete_review', true, 'review_feasible'],
  ];
  it.each(cases)('%s + %s (feasible=%s) -> %s', (c, t, f, o) => {
    expect(resolveOutcome(c, t, f)).toBe(o);
  });
  it('never allows entering the closed mainline', () => {
    expect(resolveOutcome('proceed', 'enter_closed_mainline', false)).toBeNull();
    expect(resolveOutcome('proceed', 'enter_closed_mainline', true)).toBeNull();
    expect(tacticalChoices('proceed').find((c) => c.id === 'enter_closed_mainline')?.disabled).toBe(true);
  });
  it('rejects tactical choices from another plan', () => {
    expect(resolveOutcome('stage', 'hold', false)).toBeNull();
    expect(resolveOutcome('review_alternate', 'continue_safe_hold', true)).toBeNull();
  });
  it('reaches all six outcomes, four per feasibility setting', () => {
    const reached = new Set(cases.map((c) => c[3]));
    expect(reached.size).toBe(6);
    for (const f of [true, false]) {
      const eligible = Object.values(OUTCOMES).filter((o) => isEligible(o, f));
      expect(eligible).toHaveLength(4);
      for (const [, , feas, o] of cases.filter((c) => c[2] === f)) expect(isEligible(OUTCOMES[o], feas)).toBe(true);
    }
  });
  it('offers the same three initial choices in both modes', () => {
    expect(INITIAL_CHOICES.map((c) => c.id)).toEqual(['proceed', 'stage', 'review_alternate']);
  });
});

describe('game flow', () => {
  it('walks five screens to an outcome and records the run', () => {
    const s = play('oact', false, 'stage', 'continue_safe_hold');
    expect(s.screen).toBe(4);
    expect(s.outcome).toBe('stage_hold');
    expect(s.history).toHaveLength(1);
  });
  it('ignores a decision before the last replay step', () => {
    let s = freshState();
    s = reduce(s, { type: 'start', mode: 'standard', runId: 'x' });
    s = reduce(s, { type: 'continue' });
    s = reduce(s, { type: 'choose', choice: 'proceed' });
    expect(reduce(s, { type: 'resolve', tactical: 'hold' }).screen).toBe(3);
  });
  it('ignores out-of-order actions', () => {
    const s = freshState();
    expect(reduce(s, { type: 'choose', choice: 'proceed' })).toBe(s);
    expect(reduce(s, { type: 'continue' })).toBe(s);
    expect(reduce(s, { type: 'seek', step: 2 })).toBe(s);
  });
  it('locks the feasibility setting once a run starts', () => {
    let s = reduce(freshState(false), { type: 'start', mode: 'standard', runId: 'x' });
    s = reduce(s, { type: 'setFeasible', feasible: true });
    expect(s.feasible).toBe(false);
  });
  it('compares with the previous run in the other mode, same feasibility only', () => {
    let s = play('standard', false, 'proceed', 'hold');
    s = reduce(s, { type: 'playAgain' });
    s = play('oact', false, 'stage', 'continue_safe_hold', s);
    expect(comparisonRun(s)?.outcome).toBe('proceed_hold');
    let t = play('standard', true, 'proceed', 'hold');
    t = reduce(t, { type: 'playAgain' });
    t = play('oact', false, 'stage', 'continue_safe_hold', t);
    expect(comparisonRun(t)).toBeNull();
  });
  it('goes back one screen before the result, clearing the plan when leaving the replay', () => {
    let s = reduce(freshState(), { type: 'start', mode: 'oact', runId: 'x' });
    expect(reduce(s, { type: 'back' }).screen).toBe(0);
    s = reduce(s, { type: 'continue' });
    expect(reduce(s, { type: 'back' }).screen).toBe(1);
    s = reduce(s, { type: 'choose', choice: 'proceed' });
    s = reduce(s, { type: 'seek', step: 3 });
    const back = reduce(s, { type: 'back' });
    expect([back.screen, back.choice, back.step, back.mode]).toEqual([2, null, 0, 'oact']);
    s = reduce(s, { type: 'seek', step: STEPS - 1 });
    s = reduce(s, { type: 'resolve', tactical: 'hold' });
    expect(reduce(s, { type: 'back' })).toBe(s);
  });
  it('keeps only the last ten runs', () => {
    let s = freshState();
    for (let i = 0; i < 12; i++) {
      s = play('standard', false, 'proceed', 'hold', s);
      s = reduce(s, { type: 'playAgain' });
    }
    expect(s.history).toHaveLength(10);
  });
});

describe('scenario data', () => {
  it('has the eight replay steps in time order, ending at the 15:11 lane closure', () => {
    expect(SCENARIO.replay).toHaveLength(8);
    const times = SCENARIO.replay.map((r) => minutesOfDay(r.time));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(SCENARIO.replay.map((r) => r.time.slice(11, 16))).toEqual(
      ['10:28', '12:00', '12:20', '12:21', '12:43', '14:37', '14:51', '15:11']);
  });
  it('uses the observed Woodbridge station for the noon speed, not an estimate', () => {
    const noon = SCENARIO.observations.woodbridge_nb.find((o) => o.hour === 12)!;
    expect(noon.pct_observed).toBe(100);
    expect(noon.speed_mph).toBe(4.3);
    const turner = SCENARIO.observations.turner_nb.find((o) => o.hour === 12)!;
    expect(turner.pct_observed).toBe(0);
  });
  it('matches the evidence-card numbers in the Nov 30 acceptance criteria', () => {
    expect(SCENARIO.weather.ar_days).toBe(13);
    expect(SCENARIO.weather.window_days).toBe(14);
    expect(SCENARIO.weather.prior_flood_reports).toHaveLength(2);
    expect(SCENARIO.weather.soil_moisture_pct_prior_window).toBe(93.48);
    expect(SCENARIO.weather.soil_moisture_prior_n).toBe(46);
    // "Wetter than" in the game does not count January 15 itself.
    expect(SCENARIO.weather.soil_moisture_wetter_than_pct_prior_window).toBe(91.3);
    expect(SCENARIO.weather.soil_moisture_wetter_than_pct_full_period).toBe(91.74);
  });
  it('has strictly increasing road measures', () => {
    for (const line of [SCENARIO.map.sr99, SCENARIO.map.i5]) {
      for (let i = 1; i < line.measures.length; i++) expect(line.measures[i]).toBeGreaterThan(line.measures[i - 1]);
    }
  });
});

describe('I-5 alternate route on January 16 (historical record)', () => {
  const i5 = SCENARIO.i5_status;
  it('had no CHP closures on the stretch next to the SR-99 slice', () => {
    expect(i5.day).toBe('2023-01-16');
    expect(i5.chp_closures).toBe(0);
    expect(i5.chp_incidents).toBe(16);
    expect(i5.flood_reports.map((f) => f.location)).toEqual(['I5 N / Monte Diablo Ave Ofr']);
  });
  it('kept northbound traffic moving every hour, from sensors with real readings', () => {
    expect(i5.stations_reliable_nb).toBe(17);
    expect(i5.nb_hourly).toHaveLength(24);
    for (const h of i5.nb_hourly) {
      expect(h.stations).toBe(i5.stations_reliable_nb);
      expect(h.median_speed_mph).toBeGreaterThan(50);
    }
    expect(i5.nb_hourly.find((h) => h.hour === 15)!.median_speed_mph).toBe(59);
    expect(i5.slowest).toMatchObject({ name: '5NB at Twin Cities Rd', hour: 12, speed_mph: 45.5 });
  });
  it('places the slowest I-5 reading on the drawn I-5 line', () => {
    const m = SCENARIO.map.i5.measures;
    expect(i5.slowest.abs_pm).toBeGreaterThan(m[0]);
    expect(i5.slowest.abs_pm).toBeLessThan(m[m.length - 1]);
    const [lon, lat] = pointAtMeasure(SCENARIO.map.i5, i5.slowest.abs_pm);
    expect(lat).toBeCloseTo(38.281, 2);
    expect(lon).toBeCloseTo(-121.457, 2);
  });
  it('labels only the endings that contradict the record as what-ifs', () => {
    for (const o of Object.values(OUTCOMES)) {
      if (o.feasibility === 'unverified_only') expect(o.label).toMatch(/what-if/);
      else expect(o.label).not.toMatch(/what-if/);
    }
    expect(SIMULATION.alternateFeasibleDefault).toBe(true);
  });
});

describe('geometry and truck placement', () => {
  it('places the closure on SR-99 near Lodi', () => {
    const [lon, lat] = pointAtMeasure(SCENARIO.map.sr99, 268.2);
    expect(lat).toBeCloseTo(38.157, 2);
    expect(lon).toBeCloseTo(-121.262, 2);
  });
  it('slices a span with interpolated ends', () => {
    const pts = sliceBetween(SCENARIO.map.sr99, 267, 270.3);
    expect(pts.length).toBeGreaterThan(10);
  });
  it('projects inside the canvas', () => {
    const p = fitProjection(SCENARIO.map.sr99.coordinates, 400, 600, 20);
    for (const c of SCENARIO.map.sr99.coordinates) {
      const [x, y] = p.project(c);
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(400);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(600);
    }
  });
  it('never draws a proceeding truck inside the closed segment', () => {
    for (const step of SCENARIO.replay) {
      const pose = truckAt('proceed', step.time, false);
      expect(pose.measure).toBeLessThan(SCENARIO.map.closure_span.begin_abs_pm);
    }
    expect(truckForOutcome('proceed_hold').measure).toBeLessThan(SCENARIO.map.closure_span.begin_abs_pm);
  });
  it('drives staged trucks on schedule, then stops them at the staging point', () => {
    for (const c of ['stage', 'review_alternate'] as const) {
      for (const st of SCENARIO.replay) {
        expect(truckAt(c, st.time, false).measure).toBeLessThanOrEqual(TRUCK.stagingMeasure);
        expect(truckAt(c, st.time, false).measure).toBeCloseTo(Math.min(TRUCK.stagingMeasure, truckAt('proceed', st.time, false).measure), 6);
      }
      expect(truckAt(c, '2023-01-16T15:30:00', true)).toMatchObject({ measure: TRUCK.stagingMeasure, status: 'staged' });
      expect(tripMeasure(c, '2023-01-16T16:00:00')).toBe(TRUCK.stagingMeasure);
      // Parked by the time the closure is reported (last replay step).
      expect(truckAt(c, SCENARIO.replay[SCENARIO.replay.length - 1].time, true).status).toBe('staged');
    }
  });
  it('moves a proceeding truck north at every replay step on the trip strip', () => {
    const m = SCENARIO.replay.map((st) => tripMeasure('proceed', st.time));
    for (let i = 1; i < m.length; i++) expect(m[i]).toBeGreaterThanOrEqual(m[i - 1]);
    expect(m[m.length - 1]).toBeLessThan(SCENARIO.map.closure_span.begin_abs_pm);
    // Wherever the map shows the truck, the strip agrees.
    SCENARIO.replay.forEach((st, i) => {
      if (m[i] >= TRUCK.sliceStart) expect(truckAt('proceed', st.time, false).measure).toBeCloseTo(m[i], 6);
    });
  });
});
