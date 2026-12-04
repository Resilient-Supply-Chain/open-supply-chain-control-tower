/**
 * Anonymous play log. When the player leaves "share my anonymous choices" ticked (the default),
 * each finished run is posted once to the team's Google Apps Script collector
 * (backend/apps-script). The record holds a random player ID kept in this browser, the run's
 * choices, outcome, score with its safety / delay / cost parts and the modeled estimates behind
 * them (extra cost, extra delay, safety penalty), timings, and the device class. No names, emails or free text.
 *
 * Nothing is sent when VITE_LOG_ENDPOINT is unset (local development, tests) or the box is
 * unticked. Failed sends wait in localStorage and are retried on the next page load; the
 * collector keeps one row per run_id, so a retry cannot create duplicates.
 */
import { OUTCOMES, type OutcomeId } from './design';
import type { GameState } from './game';
import { score, subScores } from './score';

export const SCHEMA_VERSION = 1;
const endpoint = (): string => import.meta.env.VITE_LOG_ENDPOINT ?? '';
const KEY = 'oact-sr99-log';
const K_PLAYER = `${KEY}-player`;
const K_CONSENT = `${KEY}-share`;
const K_COUNT = `${KEY}-runs`;
const K_SENT = `${KEY}-sent`;
const K_PENDING = `${KEY}-pending`;
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: easy to read out loud

export interface LogRecord {
  schema: number;
  player_id: string;
  run_id: string;
  run_number: number;
  started_at: string;
  finished_at: string;
  mode: GameState['mode'];
  feasible: boolean;
  choice: string;
  tactical: string;
  outcome: OutcomeId;
  score: number;
  /** The debrief's three bars, each 0-100, higher is better. */
  safety_score: number;
  delay_score: number;
  cost_score: number;
  /** The modeled estimates behind them, as on the debrief tiles. */
  extra_cost_usd: number;
  extra_delay_hours: number;
  safety_penalty: number;
  seconds: { mission: number; weather: number; decide: number; replay: number };
  replay_steps_viewed: number;
  used_autoplay: boolean;
  role: string;
  device: 'mobile' | 'tablet' | 'desktop';
  viewport: string;
  app_version: string;
}

// ---- small storage helpers (storage can be blocked; the game must keep working) ----------

function get(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function set(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}
/**
 * Small values (player ID, run count, share choice) are also kept in a first-party cookie.
 * Some in-app browsers and WebViews (QR scanner apps, chat apps) block or wipe localStorage
 * but keep cookies; without this the player ID would change on every page load there.
 */
const cookieName = (key: string) => key.replace(/[^a-z0-9]/gi, '_');
function getCookie(key: string): string | null {
  try {
    const m = globalThis.document?.cookie.match(new RegExp(`(?:^|; )${cookieName(key)}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}
function setCookie(key: string, value: string): void {
  try {
    const doc = globalThis.document;
    if (!doc) return;
    const secure = globalThis.location?.protocol === 'https:' ? '; Secure' : '';
    doc.cookie = `${cookieName(key)}=${encodeURIComponent(value)}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookies blocked */
  }
}
function getSmall(key: string): string | null {
  return get(key) ?? getCookie(key);
}
function setSmall(key: string, value: string): void {
  set(key, value);
  setCookie(key, value);
}

function getList<T>(key: string): T[] {
  try {
    const v = JSON.parse(get(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// ---- player ID and consent -----------------------------------------------------------------

let memoryPlayer: string | null = null;

export function playerId(): string {
  const saved = getSmall(K_PLAYER);
  if (saved && /^P-[A-Z0-9]{4,12}$/.test(saved)) {
    if (memoryPlayer !== saved) {
      memoryPlayer = saved;
      setSmall(K_PLAYER, saved); // restore whichever store lost it
    }
    return saved;
  }
  if (!memoryPlayer) {
    const bytes = new Uint8Array(6);
    globalThis.crypto?.getRandomValues?.(bytes) ?? bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
    memoryPlayer = 'P-' + Array.from(bytes, (b) => ID_CHARS[b % ID_CHARS.length]).join('');
  }
  setSmall(K_PLAYER, memoryPlayer);
  return memoryPlayer;
}

export const loggingEnabled = (): boolean => endpoint() !== '';
export const getConsent = (): boolean => getSmall(K_CONSENT) !== 'no';
export const setConsent = (share: boolean): void => setSmall(K_CONSENT, share ? 'yes' : 'no');

// ---- per-run tracking ----------------------------------------------------------------------

const SCREEN_KEYS = ['mission', 'weather', 'decide', 'replay'] as const;

interface Tracker {
  screen: number;
  since: number;
  ms: number[];
  runId: string | null;
  startedAt: number | null;
  steps: Set<number>;
  autoplay: boolean;
}
let t: Tracker | null = null;

const now = () => Date.now();
const freshTracker = (screen: number): Tracker =>
  ({ screen, since: now(), ms: [0, 0, 0, 0, 0], runId: null, startedAt: null, steps: new Set(), autoplay: false });

/** Note that the player turned on replay autoplay in this run. */
export function noteAutoplay(): void {
  if (t) t.autoplay = true;
}

/**
 * Call on every state change. Accumulates time per screen and replay steps seen, and sends the
 * run once when it reaches the debrief.
 */
export function observe(s: GameState): void {
  if (!t) t = freshTracker(s.screen);
  if (s.screen !== t.screen) {
    t.ms[t.screen] += now() - t.since;
    t.screen = s.screen;
    t.since = now();
  }
  if (s.runId !== t.runId) {
    if (s.runId === null) {
      // Back on the mission screen for a new run: start counting afresh.
      t = freshTracker(s.screen);
    } else {
      t.runId = s.runId;
      t.startedAt = now();
      t.steps = new Set();
      t.autoplay = false;
    }
  }
  if (s.screen === 3) t.steps.add(s.step);
  if (s.screen === 4 && s.outcome && s.choice && s.tactical && s.runId) finish(s);
}

function finish(s: GameState): void {
  if (!t || !loggingEnabled() || !getConsent()) return;
  const sent = getList<string>(K_SENT);
  if (sent.includes(s.runId!)) return;
  set(K_SENT, JSON.stringify([...sent, s.runId!].slice(-50)));

  const runNumber = (Number(getSmall(K_COUNT)) || 0) + 1;
  setSmall(K_COUNT, String(runNumber));
  const end = now();
  const secs = (i: number) => Math.min(86400, Math.round(t!.ms[i] / 1000));
  const rec: LogRecord = {
    schema: SCHEMA_VERSION,
    player_id: playerId(),
    run_id: s.runId!,
    run_number: runNumber,
    started_at: new Date(t.startedAt ?? end).toISOString(),
    finished_at: new Date(end).toISOString(),
    mode: s.mode,
    feasible: s.feasible,
    choice: s.choice!,
    tactical: s.tactical!,
    outcome: s.outcome!,
    score: score(OUTCOMES[s.outcome!]),
    ...scoreParts(s.outcome!),
    seconds: Object.fromEntries(SCREEN_KEYS.map((k, i) => [k, secs(i)])) as LogRecord['seconds'],
    replay_steps_viewed: t.steps.size,
    used_autoplay: t.autoplay,
    role: '',
    device: deviceClass(),
    viewport: `${Math.round(globalThis.innerWidth || 0)}x${Math.round(globalThis.innerHeight || 0)}`,
    app_version: __APP_VERSION__,
  };
  queue(rec);
}

function scoreParts(id: OutcomeId) {
  const o = OUTCOMES[id];
  const sub = subScores(o);
  return {
    safety_score: sub.safety,
    delay_score: sub.delay,
    cost_score: sub.cost,
    extra_cost_usd: o.incrementalCostUsd,
    extra_delay_hours: o.additionalDelayHours,
    safety_penalty: o.riskPenalty,
  };
}

function deviceClass(): LogRecord['device'] {
  const w = globalThis.innerWidth || 1024;
  const coarse = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (w < 768) return 'mobile';
  if (coarse && w < 1200) return 'tablet';
  return 'desktop';
}

// ---- sending -------------------------------------------------------------------------------

function queue(rec: LogRecord): void {
  const pending = getList<LogRecord>(K_PENDING).filter((r) => r.run_id !== rec.run_id);
  set(K_PENDING, JSON.stringify([...pending, rec].slice(-20)));
  void flush();
}

let inFlight: Promise<void> | null = null;
let retries = 0;
const MAX_RETRIES = 6;

/**
 * Post every pending record, oldest first. Called after each run and once when the page loads.
 * A call made while a flush is running joins it; that flush also picks up records queued
 * meanwhile. On a network failure it keeps the rest and tries again after 5 s, 10 s, 20 s ...
 * (six times), and again on the next page load.
 */
export function flush(): Promise<void> {
  if (!loggingEnabled()) return Promise.resolve();
  if (inFlight) return inFlight;
  const run = (async () => {
    const tried = new Set<string>();
    for (;;) {
      const rec = getList<LogRecord>(K_PENDING).find((r) => !tried.has(r.run_id));
      if (!rec) break;
      tried.add(rec.run_id);
      try {
        // text/plain + no-cors: a "simple" request, so no CORS preflight (Apps Script has none).
        // The response is opaque; reaching the server is the success signal.
        await fetch(endpoint(), {
          method: 'POST',
          mode: 'no-cors',
          keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(rec),
        });
      } catch (err) {
        console.warn('[play log] send failed, will retry', err);
        if (retries < MAX_RETRIES) {
          const wait = 5000 * 2 ** retries++;
          setTimeout(() => void flush(), wait);
        }
        break;
      }
      retries = 0;
      set(K_PENDING, JSON.stringify(getList<LogRecord>(K_PENDING).filter((r) => r.run_id !== rec.run_id)));
    }
  })();
  // Cleared only after the assignment below: with nothing pending the async body finishes
  // synchronously, and clearing inside it would leave a stale, settled promise behind.
  inFlight = run;
  void run.finally(() => {
    if (inFlight === run) inFlight = null;
  });
  return run;
}

/** For tests only. */
export function _resetForTests(): void {
  t = null;
  memoryPlayer = null;
  inFlight = null;
  retries = 0;
}
