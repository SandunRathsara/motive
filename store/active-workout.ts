import { create } from 'zustand';
import type { SetTimer } from '@/features/workouts';

/**
 * Client state that Today, the active session and the quick-add share (ARCHITECTURE §5): which session is
 * active, the rest deadline, the exercise the user chose and the set-timer anchors. Committed sets, sessions and
 * progression are never copied in (they stay in Query over the local record), and nothing is persisted:
 * after a crash the active session is found in the record, and a running rest is derived from its last set.
 */
export interface ActiveWorkoutState {
  activeSessionId: string | null;
  /** Wall-clock end of the current rest (epoch ms), so it survives backgrounding. */
  restDeadline: number | null;
  /** Length of the current rest including +30 s, only to scale the rest bar. */
  restSeconds: number | null;
  /** The Template Exercise the user picked in the chat; null means "follow the logged sets", so losing it is harmless. */
  chosenExerciseId: string | null;
  setTimer: SetTimer | null;
  /** Mark a session active. Switching sessions clears rest and the chosen exercise; re-entering the same one keeps them. */
  begin(sessionId: string): void;
  chooseExercise(templateExerciseId: string): void;
  startRest(deadline: number, seconds: number): void;
  /** Extends the rest; one that already ran out at `at` starts again from then. */
  addRest(ms: number, at: number): void;
  skipRest(): void;
  setSetTimer(timer: SetTimer | null): void;
  /** The session finished or was deleted. */
  end(): void;
  reset(): void;
}

const idle = {
  activeSessionId: null, restDeadline: null, restSeconds: null, chosenExerciseId: null, setTimer: null,
} satisfies Partial<ActiveWorkoutState>;

export const useActiveWorkout = create<ActiveWorkoutState>()((set) => ({
  ...idle,
  begin: (sessionId) => set((state) => (state.activeSessionId === sessionId ? state : { ...idle, activeSessionId: sessionId })),
  chooseExercise: (chosenExerciseId) => set({ chosenExerciseId }),
  startRest: (deadline, seconds) => set({ restDeadline: deadline, restSeconds: seconds }),
  addRest: (ms, at) => set((state) => {
    if (state.restDeadline === null) return state;
    if (at >= state.restDeadline) return { restDeadline: at + ms, restSeconds: ms / 1000 };
    return { restDeadline: state.restDeadline + ms, restSeconds: (state.restSeconds ?? 0) + ms / 1000 };
  }),
  skipRest: () => set({ restDeadline: null, restSeconds: null }),
  setSetTimer: (setTimer) => set({ setTimer }),
  end: () => set(idle),
  reset: () => set(idle),
}));
