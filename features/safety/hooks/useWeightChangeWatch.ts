import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getHealthSync } from '@/features/health';
import { evaluateWeightChange } from '../services/weight-watch';

/**
 * Keeps the sudden-weight-change card in step with the cached weights (SAFE-5): on open, on return to the foreground
 * (the 14-day window moves with the date), and after every body-mass commit, deletions and purges included.
 * Mount it after `useHealthSyncOnOpen`, so the open evaluation waits for the open sync.
 */
export function useWeightChangeWatch(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const sync = getHealthSync();
    const evaluate = () => { void evaluateWeightChange(sync); };
    const unsubscribe = sync.onCommitted((types) => { if (types.includes('bodyMass')) evaluate(); });
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') evaluate(); });
    evaluate();
    return () => { unsubscribe(); subscription.remove(); };
  }, [enabled]);
}
