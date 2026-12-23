import { create } from 'zustand';

/**
 * The exact body of the last coaching request, for What the coach can see (COACH-4). Coach and Settings routes share it.
 * In memory only: PHR-1 forbids persisting assembled AI payloads, so it is empty after a relaunch. Revoking
 * AI Coach consent and delete-all clear it.
 */
export interface LastCoachingContextState {
  sent: { body: string; at: number } | null;
  hold(sent: { body: string; at: number } | null): void;
  clear(): void;
}

export const useLastCoachingContext = create<LastCoachingContextState>()((set) => ({
  sent: null,
  hold: (sent) => set({ sent }),
  clear: () => set({ sent: null }),
}));
