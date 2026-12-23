/**
 * Active Input Time (UX-3, UX-4): from the Photo/Describe tap to send, plus review-ready to Confirm.
 * Pure: the hook feeds it wall-clock instants and pauses it while waiting or in the background.
 */
export interface ActiveTimer { accumulatedMs: number; runningSince: number | null }

export const startTimer = (at: number): ActiveTimer => ({ accumulatedMs: 0, runningSince: at });

/** Whole ms, never negative, even when the wall clock moves back. */
export const elapsedMs = (timer: ActiveTimer, at: number): number =>
  Math.max(0, Math.round(timer.accumulatedMs)) + (timer.runningSince === null ? 0 : Math.max(0, Math.round(at - timer.runningSince)));

export const pauseTimer = (timer: ActiveTimer, at: number): ActiveTimer =>
  timer.runningSince === null ? timer : { accumulatedMs: elapsedMs(timer, at), runningSince: null };

export const resumeTimer = (timer: ActiveTimer, at: number): ActiveTimer =>
  timer.runningSince === null ? { ...timer, runningSince: at } : timer;
