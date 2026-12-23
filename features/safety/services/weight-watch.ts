import { getDailyWeights, getTrendWeight, type HealthSync } from '@/features/health';
import { logEvent } from '@/lib/logger';
import { dayKey } from '@/lib/utils/time';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { weightChange, weightChangeWindow } from '../safety.weight';
import { safetyService } from './safety-service';

/** SAFE-5 against the cached Health Signals. Throws when the record can't be read, which changes no episode. */
async function checkWeightChange(now: number): Promise<void> {
  const { startDay, endDay, earlierDay } = weightChangeWindow(dayKey(now));
  const context = { now };
  const weights = await getDailyWeights({ startDay, endDay }, context);
  const current = await getTrendWeight(endDay, context);
  const earlier = await getTrendWeight(earlierDay, context);
  await safetyService.evaluateDataSign('suddenWeightChange', weightChange({ current, earlier, weighInDays: weights.coverage.known }));
}

let tail: Promise<void> = Promise.resolve();
let queued: Promise<void> | null = null;
let running = 0;

/**
 * Evaluates the weight rule once any running sync has finished, so a half-imported history can't raise a card.
 * Requests that arrive before the read share one evaluation. Never rejects.
 */
export function evaluateWeightChange(sync: Pick<HealthSync, 'whenIdle'>): Promise<void> {
  if (queued) return queued;
  running++;
  const next = tail.then(async () => {
    try {
      await sync.whenIdle().catch(() => undefined);
      // From here a new commit needs its own evaluation.
      queued = null;
      if (recordWritesAllowed()) await checkWeightChange(Date.now());
    } catch {
      logEvent('record_failure', { errorCode: 'writeFailed' });
    } finally {
      running--;
    }
  });
  queued = next;
  tail = next;
  return next;
}

export const weightWatchSettled = (): Promise<void> => tail;
export const weightWatchIdle = (): boolean => running === 0;
