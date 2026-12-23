import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { elapsedMs, pauseTimer, resumeTimer, startTimer, type ActiveTimer } from '../food.timing';

/** Active Input Time for one screen: runs while `active`, never while the app is in the background (§10b). */
export function useActiveTimer() {
  const timer = useRef<ActiveTimer | null>(null);
  const active = useRef(false);
  const setActive = useCallback((next: boolean) => {
    active.current = next;
    const now = Date.now();
    if (next) timer.current = timer.current ? resumeTimer(timer.current, now) : startTimer(now);
    else if (timer.current) timer.current = pauseTimer(timer.current, now);
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (!timer.current) return;
      if (state === 'background') timer.current = pauseTimer(timer.current, Date.now());
      if (state === 'active' && active.current) timer.current = resumeTimer(timer.current, Date.now());
    });
    return () => subscription.remove();
  }, []);
  const elapsed = useCallback(() => (timer.current ? elapsedMs(timer.current, Date.now()) : 0), []);
  const reset = useCallback(() => { timer.current = null; active.current = false; }, []);
  return { setActive, elapsed, reset };
}
