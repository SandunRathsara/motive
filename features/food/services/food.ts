import { consentStatus } from '@/features/consent';
import { metrics } from '@/features/metrics';
import { checkText, dial, markOverridden } from '@/features/safety';
import { logEvent } from '@/lib/logger';
import { isOnline } from '@/lib/native/connectivity';
import { queryClient } from '@/lib/query/client';
import { foodUndo } from '../food.undo';
import { foodKeys } from '../hooks/query-keys';
import { createFoodQueue, type FoodQueue } from './food-queue';
import { createFoodService } from './food-service';
import { createItemRuns } from './item-runs';
import { photos } from './photos';
import { recognition } from './recognition';
import { buildRecognitionRequest } from './recognition-request';

/** Unreadable consent is no consent: nothing leaves the device on a guess (DATA-5). */
export async function recognitionConsentGranted(): Promise<boolean> {
  try { return await consentStatus('foodRecognition') === 'granted'; } catch { return false; }
}
const setTimer = (work: () => void, ms: number) => {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
};

/** The feature's one composition root. The queue and item runs live here because they outlive every screen. */
export const itemRuns = createItemRuns({ recognition, isOnline, consentGranted: recognitionConsentGranted, setTimer });

export const foodService = createFoodService({
  photos, checkText, markOverridden, dial,
  recordMetric: (event) => metrics.record(event),
  offerUndo: (offer) => foodUndo.offer(offer),
  onCommitted({ ownerId, effects }) {
    void queryClient.invalidateQueries({ queryKey: foodKeys.all });
    if (ownerId === null) return;
    // The owner's own action on a draft or entry ends whatever was still being recognized for it.
    itemRuns.abortOwner(ownerId);
    if (effects.includes('abortRun')) foodQueue.abort(ownerId);
    if (effects.includes('wakeQueue')) foodQueue.wake();
  },
});

export const foodQueue: FoodQueue = createFoodQueue({
  recognition,
  apply: foodService.apply,
  pending: foodService.pending,
  request: (draft) => buildRecognitionRequest(draft, photos.readBase64),
  beforeSend: (draft) => foodService.ensureChecked(draft.id),
  consentGranted: recognitionConsentGranted,
  isOnline,
  recordMetric(type, durationMs) {
    void metrics.record({ event_type: type, duration_ms: Math.max(0, Math.round(durationMs)) })
      .catch(() => logEvent('record_failure', { errorCode: 'metricTrackingFailed' }));
  },
  now: Date.now,
  setTimer,
});
