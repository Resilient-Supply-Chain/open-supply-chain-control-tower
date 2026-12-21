/**
 * Game design: decision rules, outcomes, scores and wording.
 *
 * Everything here is a design assumption carried over from the team's v0.3 prototype
 * (OACT_SR99_Visual_Game_Prototype_v0.3.html), not data. Historical records live in
 * src/data/scenario.json, which is generated from committed public data.
 *
 * The alternate-route setting: `feasible = true` is the historical record (CHP logged no I-5
 * closures on January 16, 2023 and northbound I-5 kept moving; see scenario.i5_status).
 * `feasible = false` is a what-if kept as a teaching case: a detour you can't confirm.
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
  alternateFeasibleDefault: true,
} as const;

export const SCORING = {
  weights: { safety: 0.5, delay: 0.3, cost: 0.2 },
  delayCapHours: 12,
  costCapUsd: 5000,
  riskScaleMax: 100,
  roundingEpsilon: 1e-9,
} as const;

/** The three scoring priorities as shown to the player; weights come from SCORING. */
export const OBJECTIVES = [
  { id: 'safety', label: 'Safety' },
  { id: 'delay', label: 'Delay' },
  { id: 'cost', label: 'Cost' },
] as const satisfies readonly { id: keyof typeof SCORING.weights; label: string }[];

export const OUTCOMES: Record<OutcomeId, Outcome> = {
  proceed_hold: {
    label: 'Went ahead, then waited before the closure',
    incrementalCostUsd: 3800, additionalDelayHours: 9.5, riskPenalty: 50, v03Score: 36, feasibility: 'both',
  },
  proceed_review_failed_hold: {
    label: 'Detour not confirmed, so you waited (what-if)',
    incrementalCostUsd: 3950, additionalDelayHours: 10, riskPenalty: 50, v03Score: 34, feasibility: 'unverified_only',
  },
  stage_hold: {
    label: 'Waited somewhere safe ahead of time',
    incrementalCostUsd: 600, additionalDelayHours: 6, riskPenalty: 10, v03Score: 78, feasibility: 'both',
  },
  review_feasible: {
    label: 'Switched early to I-5, which was open that day',
    incrementalCostUsd: 900, additionalDelayHours: 3, riskPenalty: 15, v03Score: 81, feasibility: 'feasible_only',
  },
  proceed_divert_feasible: {
    label: 'Detoured late to I-5, which was open that day',
    incrementalCostUsd: 2600, additionalDelayHours: 7, riskPenalty: 45, v03Score: 50, feasibility: 'feasible_only',
  },
  review_unavailable_stage: {
    label: 'I-5 not confirmed, so you waited somewhere safe (what-if)',
    incrementalCostUsd: 750, additionalDelayHours: 6.5, riskPenalty: 10, v03Score: 76, feasibility: 'unverified_only',
  },
};

/** The stamp shown on the debrief for each ending: a short title, an icon and a tone. */
export const STAMPS: Record<OutcomeId, { title: string; icon: 'barrier' | 'shield' | 'fork'; tone: 'good' | 'warn' }> = {
  proceed_hold: { title: 'Held up by the closure', icon: 'barrier', tone: 'warn' },
  proceed_review_failed_hold: { title: 'Held up by the closure', icon: 'barrier', tone: 'warn' },
  stage_hold: { title: 'Waited safely', icon: 'shield', tone: 'good' },
  review_unavailable_stage: { title: 'Waited safely', icon: 'shield', tone: 'good' },
  review_feasible: { title: 'Rerouted early', icon: 'fork', tone: 'good' },
  proceed_divert_feasible: { title: 'Detoured late', icon: 'fork', tone: 'warn' },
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
  { id: 'proceed', key: '1', label: 'Go ahead on SR-99', subtitle: 'Stick to the schedule and deal with problems if they come up.' },
  { id: 'stage', key: '2', label: 'Wait somewhere safe first', subtitle: 'Park at a safe spot and check conditions before driving on.' },
  { id: 'review_alternate', key: '3', label: 'Check I-5 as a backup', subtitle: 'See whether I-5 is open and allowed. If you can’t confirm it, wait somewhere safe.' },
];

export const PROCEED_TACTICAL: ChoiceText[] = [
  { id: 'hold', key: '1', label: 'Wait safely before the closure', subtitle: 'There is no word yet on when the road will reopen.' },
  {
    id: 'review_authorized_diversion', key: '2', label: 'Ask to take an approved detour',
    subtitle: 'Checking takes extra time and money. In this what-if the detour can’t be confirmed, so you wait safely.',
    subtitleIfFeasible: 'On this day I-5 was open: CHP logged no I-5 closures. It is checked before you turn off.',
  },
  { id: 'enter_closed_mainline', key: '3', label: 'Drive into the closed section', subtitle: 'Not allowed: the road is closed.', disabled: true },
];
export const STAGE_TACTICAL: ChoiceText[] = [
  { id: 'continue_safe_hold', key: '1', label: 'See how waiting worked out', subtitle: 'You stay at your safe spot. No reopening is assumed.' },
];
export const ALTERNATE_TACTICAL: ChoiceText[] = [
  {
    id: 'complete_review', key: '1', label: 'See how the I-5 check worked out',
    subtitle: 'In this what-if, I-5 couldn’t be confirmed, so you wait somewhere safe.',
    subtitleIfFeasible: 'On this day I-5 was open and moving: CHP logged no I-5 closures.',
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
  title: 'Before the Road Closes',
  subtitle: 'Can better information help you protect a freight shipment?',
  intro:
    'You are a freight dispatcher responsible for a shipment traveling northbound along SR-99 ' +
    'during severe weather conditions.',
  objectivesNote: 'Scores are revealed in the final Debrief.',
  baselineAdvisory:
    'Heavy rain and hazardous conditions are possible. Check official road information before you dispatch.',
  oactCard: {
    label: 'OACT evidence card · illustrative',
    headline: 'Flood risk on this stretch may be higher than usual',
    drivers: ['Rain over recent days', 'Wet soil', 'Rivers and streams running high'],
    action: 'Suggested: rethink the passage time, find a safe place to wait, and check whether another route is open.',
  },
  disclaimer:
    'Inspired by the ACCEL-RT / I-40 Trail decision-consequence method (Anthony Patire and team) and ' +
    'written independently by OACT. Not an official PATH or Caltrans product.',
  debriefQuestion:
    'What warning horizon, closure records and freight decision would be worth validating next?',
};

/** OACT dashboard (Vercel project oact-dashboard). */
export const DASHBOARD_URL = 'https://oact-dashboard.vercel.app/';
