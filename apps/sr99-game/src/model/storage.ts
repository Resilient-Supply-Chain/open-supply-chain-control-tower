/**
 * Local persistence (the optional anonymous play log is separate, in telemetry.ts): the current run goes to sessionStorage
 * (falling back to localStorage), the last ten runs to localStorage (falling back to
 * sessionStorage). If storage is refused, the game still works for the session.
 */
import { OUTCOMES } from './design';
import { freshState, HISTORY_LIMIT, type GameState, type RunRecord } from './game';

const RUN_KEY = 'oact-sr99-game-v1';
const HISTORY_KEY = `${RUN_KEY}-history`;

function stores(order: ('sessionStorage' | 'localStorage')[]): Storage[] {
  const out: Storage[] = [];
  for (const k of order) {
    try {
      const st = globalThis[k];
      if (st) out.push(st);
    } catch {
      /* storage blocked */
    }
  }
  return out;
}

function read(list: Storage[], key: string): unknown {
  for (const st of list) {
    try {
      const v = st.getItem(key);
      if (v !== null) return JSON.parse(v);
    } catch {
      /* unreadable entry */
    }
  }
  return null;
}

function write(list: Storage[], key: string, value: unknown): void {
  for (const st of list) {
    try {
      st.setItem(key, JSON.stringify(value));
      return;
    } catch {
      /* try the next store */
    }
  }
}

const isRecord = (r: unknown): r is RunRecord =>
  !!r && typeof r === 'object' && Object.hasOwn(OUTCOMES, (r as RunRecord).outcome);

export function loadState(stepCount: number): GameState {
  const history = (() => {
    const h = read(stores(['localStorage', 'sessionStorage']), HISTORY_KEY);
    return Array.isArray(h) ? h.filter(isRecord).slice(-HISTORY_LIMIT) : [];
  })();
  const saved = read(stores(['sessionStorage', 'localStorage']), RUN_KEY) as Partial<GameState> | null;
  const valid = !!saved &&
    Number.isInteger(saved.screen) && saved.screen! >= 0 && saved.screen! <= 4 &&
    (saved.mode === 'standard' || saved.mode === 'oact') &&
    typeof saved.feasible === 'boolean' &&
    Number.isInteger(saved.step) && saved.step! >= 0 && saved.step! < stepCount &&
    (saved.screen !== 4 || (!!saved.outcome && Object.hasOwn(OUTCOMES, saved.outcome)));
  return valid ? { ...(saved as GameState), history } : freshState(undefined, history);
}

export function saveState(s: GameState): void {
  const { history, ...run } = s;
  write(stores(['sessionStorage', 'localStorage']), RUN_KEY, run);
  write(stores(['localStorage', 'sessionStorage']), HISTORY_KEY, history.slice(-HISTORY_LIMIT));
}
