import { useEffect, useReducer } from 'react';
import { SCENARIO } from './data/scenario';
import { INITIAL_CHOICES, tacticalChoices, TEXT } from './model/design';
import { makeReducer, newRunId, SCREEN_TITLES } from './model/game';
import { loadState, saveState } from './model/storage';
import { flush, observe } from './model/telemetry';
import { Debrief, Dispatch, Mission, Replay, StormContext } from './screens/Screens';

const STEP_COUNT = SCENARIO.replay.length;
const reduce = makeReducer(STEP_COUNT);

export default function App() {
  const [s, dispatch] = useReducer(reduce, STEP_COUNT, loadState);

  useEffect(() => {
    saveState(s);
    observe(s);
  }, [s]);
  useEffect(() => {
    void flush(); // retry any run that could not be sent last time
    const retry = () => void flush();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [s.screen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.repeat || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        dispatch({ type: 'resetRun' });
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (!['1', '2', '3'].includes(e.key)) return;
      if (s.screen === 0 && (e.key === '1' || e.key === '2')) {
        dispatch({ type: 'start', mode: e.key === '1' ? 'standard' : 'oact', runId: newRunId() });
      } else if (s.screen === 2) {
        const c = INITIAL_CHOICES.find((x) => x.key === e.key);
        if (c) dispatch({ type: 'choose', choice: c.id });
      } else if (s.screen === 3 && s.step === STEP_COUNT - 1 && s.choice) {
        const c = tacticalChoices(s.choice).find((x) => x.key === e.key && !x.disabled);
        if (c) dispatch({ type: 'resolve', tactical: c.id });
      } else {
        return;
      }
      e.preventDefault();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [s.screen, s.step, s.choice]);

  const Screen = [Mission, StormContext, Dispatch, Replay, Debrief][s.screen];
  return (
    <div className={`app mode-${s.mode} screen-${s.screen}`}>
      <header className="topbar">
        <div className="brand"><span className="logo">OACT</span><span>Transportation resilience · SR-99 replay</span></div>
        <div className="topbar-right">
          {s.screen >= 1 && s.screen <= 3 && (
            <button className="back" onClick={() => dispatch({ type: 'back' })}
              title={s.screen === 3 ? 'Your plan will be cleared so you can choose again' : undefined}>
              ← Back to {SCREEN_TITLES[s.screen - 1]}
            </button>
          )}
          <nav className="steps" aria-label="Progress">
            {SCREEN_TITLES.map((t, i) => (
              <span key={t} className={`${i === s.screen ? 'active' : ''} ${i < s.screen ? 'done' : ''}`}>
                <i>{i}</i>{t}
              </span>
            ))}
          </nav>
        </div>
      </header>
      <main key={s.screen} className="stage">
        <Screen s={s} dispatch={dispatch} />
      </main>
      <footer className="disclaimer">{TEXT.disclaimer}</footer>
    </div>
  );
}
