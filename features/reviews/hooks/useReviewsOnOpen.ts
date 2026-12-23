import { useEffect } from 'react';
import { AppState } from 'react-native';
import { refreshOnOpenAttempted } from '@/features/health';
import { runOpenReviews } from '../services/run-open-reviews';

/**
 * Mounted once by the root layout, after `useHealthSyncOnOpen`, whose refresh starts first on every open.
 * Reviews wait until that refresh has been attempted; offline or refused counts as attempted (TRN-10).
 */
export function useReviewsOnOpen(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    let state = AppState.currentState;
    const attempt = async () => {
      try { await refreshOnOpenAttempted(); } catch { /* A review runs on the local record, whatever Health did. */ }
      if (mounted) await runOpenReviews();
    };
    if (state === 'active' || state == null) void attempt();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && state !== 'active') void attempt();
      state = next;
    });
    return () => { mounted = false; subscription.remove(); };
  }, [enabled]);
}
