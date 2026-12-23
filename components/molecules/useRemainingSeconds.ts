import { useEffect, useReducer } from 'react';

const TICK_MS = 250;

/** Whole seconds until a wall-clock deadline, re-read from `now()` on each tick so suspended time counts. Stops at 0. */
export function useRemainingSeconds(deadlineMs: number, now: () => number): number {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const remaining = Math.max(0, Math.ceil((deadlineMs - now()) / 1000));
  const elapsed = remaining === 0;
  useEffect(() => {
    if (elapsed) return undefined;
    const id = setInterval(rerender, TICK_MS);
    return () => clearInterval(id);
  }, [elapsed, deadlineMs]);
  return remaining;
}
