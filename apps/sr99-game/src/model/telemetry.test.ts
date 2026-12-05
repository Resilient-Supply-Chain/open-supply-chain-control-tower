import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshState, makeReducer, type GameState } from './game';
import { _resetForTests, flush, observe, playerId, setConsent } from './telemetry';

const STEPS = 8;
const reduce = makeReducer(STEPS);

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

/** Play one run through the reducer, calling observe() after every state change. */
function play(start: GameState, mode: 'standard' | 'oact', runId: string): GameState {
  let s = start;
  const step = (a: Parameters<typeof reduce>[1]) => { s = reduce(s, a); observe(s); };
  observe(s);
  step({ type: 'start', mode, runId });
  step({ type: 'continue' });
  step({ type: 'choose', choice: 'stage' });
  for (let i = 1; i < STEPS; i++) step({ type: 'seek', step: i });
  step({ type: 'resolve', tactical: 'continue_safe_hold' });
  return s;
}

const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));

describe('anonymous play log', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    _resetForTests();
    vi.stubGlobal('localStorage', fakeStorage());
    fetchMock = vi.fn().mockResolvedValue(new Response(null));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_LOG_ENDPOINT', 'https://example.test/exec');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sends one well-formed record per finished run, with a stable player ID', async () => {
    const id = playerId();
    expect(id).toMatch(/^P-[A-Z2-9]{6}$/);
    let s = play(freshState(), 'standard', 'run-aaaa-1111');
    observe(s); // re-render on the debrief must not resend
    s = reduce(s, { type: 'playAgain' });
    play(s, 'oact', 'run-bbbb-2222');
    await flush();

    const sent = bodies(fetchMock);
    expect(sent).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/exec');
    expect((fetchMock.mock.calls[0][1] as RequestInit).mode).toBe('no-cors');
    expect(sent.map((r) => [r.player_id, r.run_number, r.mode])).toEqual([[id, 1, 'standard'], [id, 2, 'oact']]);
    expect(sent[0]).toMatchObject({
      schema: 1, run_id: 'run-aaaa-1111', feasible: freshState().feasible, choice: 'stage', tactical: 'continue_safe_hold',
      outcome: 'stage_hold', replay_steps_viewed: STEPS, used_autoplay: false, role: '',
    });
    expect(Object.keys(sent[0].seconds)).toEqual(['mission', 'weather', 'decide', 'replay']);
    expect(typeof sent[0].score).toBe('number');
    // stage_hold, as on the debrief: bars Safety 90, Delay 50, Cost 88; tiles $600, 6 h, 10/100
    expect(sent[0]).toMatchObject({
      safety_score: 90, delay_score: 50, cost_score: 88,
      extra_cost_usd: 600, extra_delay_hours: 6, safety_penalty: 10,
    });
  });

  it('still sends after an empty flush on page load', async () => {
    await flush(); // nothing pending yet, as on a first visit
    play(freshState(), 'oact', 'run-ffff-6666');
    await flush();
    expect(bodies(fetchMock).map((r) => r.run_id)).toEqual(['run-ffff-6666']);
  });

  it('keeps the player ID in a cookie when localStorage is wiped or blocked', () => {
    let jar = '';
    vi.stubGlobal('document', {
      get cookie() { return jar; },
      set cookie(v: string) { const [kv] = v.split(';'); jar = jar.split('; ').filter((c) => c && !c.startsWith(kv.split('=')[0] + '=')).concat(kv).join('; '); },
    });
    const id = playerId();
    vi.stubGlobal('localStorage', fakeStorage()); // storage wiped, as in some in-app browsers
    _resetForTests(); // and a fresh page load
    expect(playerId()).toBe(id);
    vi.stubGlobal('localStorage', undefined); // storage blocked outright
    _resetForTests();
    expect(playerId()).toBe(id);
  });

  it('sends nothing when the box is unticked or no endpoint is set', async () => {
    setConsent(false);
    play(freshState(), 'standard', 'run-cccc-3333');
    vi.stubEnv('VITE_LOG_ENDPOINT', '');
    setConsent(true);
    play(freshState(), 'oact', 'run-dddd-4444');
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a run that failed to send and retries it later', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    play(freshState(), 'standard', 'run-eeee-5555');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2); // delivered, nothing left
    expect(bodies(fetchMock)[1].run_id).toBe('run-eeee-5555');
  });
});
