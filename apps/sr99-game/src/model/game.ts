/**
 * The game's flow as a pure reducer: five screens, Mission -> Storm context -> Dispatch ->
 * Replay -> Debrief. Every guard from v0.3 is here, so illegal moves (choosing before the
 * dispatch screen, resolving before the last replay step, entering the closed mainline) are
 * ignored rather than relying on the UI to hide them.
 */
import {
  INITIAL_CHOICES,
  resolveOutcome,
  SIMULATION,
  type InitialChoice,
  type Mode,
  type OutcomeId,
} from './design';

export type Screen = 0 | 1 | 2 | 3 | 4;
export const SCREEN_TITLES = ['Mission', 'Weather', 'Decide', 'Replay', 'Debrief'] as const;

export interface RunRecord {
  runId: string;
  mode: Mode;
  feasible: boolean;
  choice: InitialChoice;
  outcome: OutcomeId;
}

export interface GameState {
  screen: Screen;
  mode: Mode;
  feasible: boolean;
  choice: InitialChoice | null;
  tactical: string | null;
  step: number;
  outcome: OutcomeId | null;
  runId: string | null;
  history: RunRecord[];
}

export type Action =
  | { type: 'setFeasible'; feasible: boolean }
  | { type: 'start'; mode: Mode; runId: string }
  | { type: 'continue' }
  | { type: 'back' }
  | { type: 'choose'; choice: InitialChoice }
  | { type: 'seek'; step: number }
  | { type: 'resolve'; tactical: string }
  | { type: 'playAgain' }
  | { type: 'resetRun' }
  | { type: 'clearHistory' };

export const HISTORY_LIMIT = 10;

export function freshState(
  feasible: boolean = SIMULATION.alternateFeasibleDefault,
  history: RunRecord[] = [],
): GameState {
  return { screen: 0, mode: 'standard', feasible, choice: null, tactical: null, step: 0, outcome: null, runId: null, history };
}

export function makeReducer(stepCount: number) {
  const last = stepCount - 1;
  return function reduce(s: GameState, a: Action): GameState {
    switch (a.type) {
      case 'setFeasible':
        return s.screen === 0 ? { ...s, feasible: a.feasible } : s;
      case 'start':
        return s.screen === 0 ? { ...freshState(s.feasible, s.history), mode: a.mode, runId: a.runId, screen: 1 } : s;
      case 'continue':
        return s.screen === 1 ? { ...s, screen: 2 } : s;
      case 'back':
        // Back to the previous screen. Leaving the replay clears the plan so it can be chosen
        // again. Once the run is resolved (debrief) the result is recorded, so there is no back.
        if (s.screen === 1 || s.screen === 2) return { ...s, screen: (s.screen - 1) as Screen };
        if (s.screen === 3) return { ...s, screen: 2, choice: null, step: 0 };
        return s;
      case 'choose':
        if (s.screen !== 2 || !INITIAL_CHOICES.some((c) => c.id === a.choice)) return s;
        return { ...s, choice: a.choice, step: 0, screen: 3 };
      case 'seek':
        if (s.screen !== 3 || !Number.isInteger(a.step) || a.step < 0 || a.step > last) return s;
        return { ...s, step: a.step };
      case 'resolve': {
        if (s.screen !== 3 || s.step !== last || !s.choice || !s.runId) return s;
        const outcome = resolveOutcome(s.choice, a.tactical, s.feasible);
        if (!outcome) return s;
        const record: RunRecord = { runId: s.runId, mode: s.mode, feasible: s.feasible, choice: s.choice, outcome };
        return { ...s, tactical: a.tactical, outcome, screen: 4, history: [...s.history, record].slice(-HISTORY_LIMIT) };
      }
      case 'playAgain':
      case 'resetRun':
        return freshState(s.feasible, s.history);
      case 'clearHistory':
        return freshState(s.feasible, []);
    }
  };
}

/** The most recent earlier run in the other mode with the same feasibility setting. */
export function comparisonRun(s: GameState): RunRecord | null {
  return [...s.history].slice(0, -1).reverse()
    .find((r) => r.mode !== s.mode && r.feasible === s.feasible) ?? null;
}

export function newRunId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  if (c?.getRandomValues) {
    return Array.from(c.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return `run-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}
