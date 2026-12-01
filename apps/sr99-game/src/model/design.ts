/**
 * Game design: decision rules, outcomes, scores and wording.
 *
 * Everything here is a design assumption carried over from the team's v0.3 prototype
 * (OACT_SR99_Visual_Game_Prototype_v0.3.html), not data. Historical records live in
 * src/data/scenario.json, which is generated from committed public data.
 */

export type Mode = 'standard' | 'oact';
export type InitialChoice = 'proceed' | 'stage' | 'review_alternate';
export type TacticalChoice =
  | 'hold'
  | 'review_authorized_diversion'
  | 'continue_safe_hold'
  | 'complete_review';
export type OutcomeId =
  | 'proceed_hold'
  | 'proceed_review_failed_hold'
  | 'stage_hold'
  | 'review_feasible'
  | 'proceed_divert_feasible'
  | 'review_unavailable_stage';
export type Feasibility = 'both' | 'feasible_only' | 'unverified_only';

export interface Outcome {
  label: string;
  incrementalCostUsd: number;
  additionalDelayHours: number;
  riskPenalty: number;
  /** The score v0.3 lists for this outcome; tests check score() reproduces it. */
  v03Score: number;
  feasibility: Feasibility;
}

export const SIMULATION = {
  planningClock: '07:30',
  plannedPassageClock: '15:30',
  cargoReferenceUsd: 10_000,
  alternateFeasibleDefault: false,
} as const;

export const SCORING = {
  weights: { safety: 0.5, delay: 0.3, cost: 0.2 },
  delayCapHours: 12,
  costCapUsd: 5000,
  riskScaleMax: 100,
  roundingEpsilon: 1e-9,
} as const;

export const OUTCOMES: Record<OutcomeId, Outcome> = {
  proceed_hold: {
    label: 'Proceed → safe upstream hold',
    incrementalCostUsd: 3800, additionalDelayHours: 9.5, riskPenalty: 50, v03Score: 36, feasibility: 'both',
  },
  proceed_review_failed_hold: {
    label: 'Diversion check unsuccessful → safe hold',
    incrementalCostUsd: 3950, additionalDelayHours: 10, riskPenalty: 50, v03Score: 34, feasibility: 'unverified_only',
  },
  stage_hold: {
    label: 'Proactive staging',
    incrementalCostUsd: 600, additionalDelayHours: 6, riskPenalty: 10, v03Score: 78, feasibility: 'both',
  },
  review_feasible: {
    label: 'Hypothetically feasible alternate',
    incrementalCostUsd: 900, additionalDelayHours: 3, riskPenalty: 15, v03Score: 81, feasibility: 'feasible_only',
  },
  proceed_divert_feasible: {
    label: 'Late hypothetically feasible diversion',
    incrementalCostUsd: 2600, additionalDelayHours: 7, riskPenalty: 45, v03Score: 50, feasibility: 'feasible_only',
  },
  review_unavailable_stage: {
    label: 'Alternate unverified → stage',
    incrementalCostUsd: 750, additionalDelayHours: 6.5, riskPenalty: 10, v03Score: 76, feasibility: 'unverified_only',
  },
};

export interface ChoiceText {
  id: string;
  key: '1' | '2' | '3';
  label: string;
  subtitle: string;
  subtitleIfFeasible?: string;
  disabled?: boolean;
}

export const INITIAL_CHOICES: (ChoiceText & { id: InitialChoice })[] = [
  { id: 'proceed', key: '1', label: 'Proceed on SR-99', subtitle: 'Keep the scheduled plan; reassess if disruption occurs.' },
  { id: 'stage', key: '2', label: 'Stage proactively', subtitle: 'Hold at a safe location and reassess conditions.' },
  { id: 'review_alternate', key: '3', label: 'Review I-5', subtitle: 'Check restrictions and availability; stage if unverified.' },
];

export const PROCEED_TACTICAL: ChoiceText[] = [
  { id: 'hold', key: '1', label: 'Hold safely upstream', subtitle: 'No confirmed reopening time.' },
  {
    id: 'review_authorized_diversion', key: '2', label: 'Request authorized diversion review',
    subtitle: 'If unverified, hold safely; the modeled review adds time and cost.',
    subtitleIfFeasible: 'Hypothetical feasible major-route alternative enabled; review before diverting.',
  },
  { id: 'enter_closed_mainline', key: '3', label: 'Continue on the closed mainline', subtitle: 'Unavailable in the modeled closure.', disabled: true },
];
export const STAGE_TACTICAL: ChoiceText[] = [
  { id: 'continue_safe_hold', key: '1', label: 'View modeled staging outcome', subtitle: 'Remain at a safe staging location; no reopening assumed.' },
];
export const ALTERNATE_TACTICAL: ChoiceText[] = [
  {
    id: 'complete_review', key: '1', label: 'View modeled alternate-review outcome',
    subtitle: 'Alternate unverified; stage safely.', subtitleIfFeasible: 'Hypothetical alternative feasibility enabled.',
  },
];

export function tacticalChoices(choice: InitialChoice): ChoiceText[] {
  if (choice === 'proceed') return PROCEED_TACTICAL;
  if (choice === 'stage') return STAGE_TACTICAL;
  return ALTERNATE_TACTICAL;
}

/** The decision rules (v0.3 `transitions`). Returns null for a choice that isn't allowed. */
export function resolveOutcome(
  choice: InitialChoice,
  tactical: string,
  feasible: boolean,
): OutcomeId | null {
  if (choice === 'proceed') {
    if (tactical === 'hold') return 'proceed_hold';
    if (tactical === 'review_authorized_diversion') {
      return feasible ? 'proceed_divert_feasible' : 'proceed_review_failed_hold';
    }
    return null; // includes the disabled "continue on closed mainline"
  }
  if (choice === 'stage') return tactical === 'continue_safe_hold' ? 'stage_hold' : null;
  if (tactical !== 'complete_review') return null;
  return feasible ? 'review_feasible' : 'review_unavailable_stage';
}

export function isEligible(outcome: Outcome, feasible: boolean): boolean {
  return outcome.feasibility === 'both' ||
    outcome.feasibility === (feasible ? 'feasible_only' : 'unverified_only');
}

export const TEXT = {
  title: 'Before the road closes',
  subtitle: 'Can better information help you protect a freight shipment?',
  baselineAdvisory:
    'Heavy rain and hazardous conditions are possible. Check official road information before dispatch.',
  oactCard: {
    label: 'Illustrative OACT evidence card',
    headline: 'Potential elevated corridor flood risk',
    drivers: ['Antecedent rainfall', 'Wet soil conditions', 'Hydrologic stress'],
    action: 'Review planned passage time, safe staging and alternate-route feasibility.',
    note:
      'Illustrative synthesis from prior-date records. Their availability at 07:30 is simulated, ' +
      'not verified. Not a validated historical forecast.',
  },
  disclaimer:
    'Inspired by the ACCEL-RT / I-40 Trail decision-consequence method (Anthony Patire and team). ' +
    'Independently authored by OACT. Not an official PATH or Caltrans product, a validated forecast, ' +
    'a navigation service or a research protocol. No server or network telemetry: run state and ' +
    'recent results stay in this browser.',
  debriefQuestion:
    'What warning horizon, closure records and freight decision would be worth validating next?',
};

/** Provisional, per v0.3: confirm with Lena before deployment. */
export const DASHBOARD_URL = 'https://oact-sepia.vercel.app/';
