import type { ProxyErrorCode } from '@/lib/contracts/ai-proxy';
import type { DraftProgress, DraftState } from './food.schemas';

/** The Food Draft lifecycle (FOOD-2, FOOD-7). Pure: the caller commits `progress`, then performs `effects`. */
export type DraftEvent =
  | { type: 'submitted'; consent: boolean }
  | { type: 'consentMissing' }
  | { type: 'consentGranted' }
  | { type: 'started' }
  | { type: 'recognized'; revision: number }
  | { type: 'nothingRecognized'; revision: number }
  | { type: 'failed'; revision: number; code: ProxyErrorCode; now: number }
  /** The run was stopped by the app, not by the provider. */
  | { type: 'interrupted' }
  /** Anything that changes what is sent. */
  | { type: 'contentEdited' }
  | { type: 'retry' }
  | { type: 'backoffReset' }
  | { type: 'discarded'; now: number }
  | { type: 'discardUndone' };
export type DraftEffect = 'abortRun' | 'wakeQueue' | 'storeResult';
export interface DraftTransition { progress: DraftProgress; effects: readonly DraftEffect[] }

export const initialProgress: DraftProgress = {
  state: 'captured', revision: 0, attempts: 0, nextRetryAt: null, errorCode: null, discardPendingAt: null, resumeState: null,
};

const quickRetriesMs = [5_000, 15_000, 60_000];
const slowRetryMs = 5 * 60_000;
/** Trying again within seconds can't fix these. */
const slowCodes: ReadonlySet<ProxyErrorCode> = new Set<ProxyErrorCode>([
  'notConfigured', 'capReached', 'disabled', 'unauthorized', 'clockSkew', 'payloadTooLarge', 'invalidRequest', 'refusal', 'invalidOutput',
]);
/** `attempts` includes the failure being scheduled. */
const retryDelayMs = (code: ProxyErrorCode, attempts: number) =>
  slowCodes.has(code) ? slowRetryMs : quickRetriesMs[attempts - 1] ?? slowRetryMs;

export function transition(progress: DraftProgress, event: DraftEvent): DraftTransition {
  const { state, revision, attempts, nextRetryAt, errorCode, discardPendingAt, resumeState } = progress;
  const ignored: DraftTransition = { progress, effects: [] };
  /** Retry fields are cleared unless a transition says otherwise. */
  const to = (next: DraftState, effects: readonly DraftEffect[] = [], changes: Partial<DraftProgress> = {}): DraftTransition =>
    ({ progress: { ...initialProgress, state: next, revision, ...changes }, effects });

  switch (event.type) {
    case 'submitted':
      // Waking for awaitingConsent too lets the queue notice a grant that raced this submission.
      return state === 'captured' ? to(event.consent ? 'queued' : 'awaitingConsent', ['wakeQueue']) : ignored;
    case 'consentMissing':
      if (state === 'inFlight') return to('awaitingConsent', ['abortRun']);
      return state === 'queued' || state === 'couldntProcess' ? to('awaitingConsent') : ignored;
    case 'consentGranted':
      return state === 'awaitingConsent' ? to('queued', ['wakeQueue']) : ignored;
    case 'started':
      return state === 'queued' || state === 'couldntProcess' ? to('inFlight', [], { attempts }) : ignored;
    case 'recognized':
      return state === 'inFlight' && event.revision === revision ? to('reviewReady', ['storeResult']) : ignored;
    case 'nothingRecognized':
      return state === 'inFlight' && event.revision === revision ? to('nothingRecognized') : ignored;
    case 'failed':
      if (state !== 'inFlight' || event.revision !== revision) return ignored;
      if (event.code === 'cancelled') return to('queued', ['wakeQueue'], { attempts });
      if (event.code === 'consentRequired') return to('awaitingConsent');
      return to('couldntProcess', [], {
        attempts: attempts + 1, nextRetryAt: event.now + retryDelayMs(event.code, attempts + 1), errorCode: event.code,
      });
    case 'interrupted':
      return state === 'inFlight' ? to('queued', ['wakeQueue'], { attempts }) : ignored;
    case 'contentEdited':
      // From reviewReady too: an edit begun during recognition may be saved after it finished (FOOD-2).
      if (state === 'discardPending') return ignored;
      if (state === 'captured' || state === 'awaitingConsent') return to(state, [], { revision: revision + 1 });
      return to('queued', state === 'inFlight' ? ['abortRun', 'wakeQueue'] : ['wakeQueue'], { revision: revision + 1 });
    case 'retry':
      // A photo whose Send never landed: the queue reads consent and takes it from there.
      if (state === 'captured') return to('awaitingConsent', ['wakeQueue']);
      return state === 'couldntProcess' ? to('queued', ['wakeQueue']) : ignored;
    case 'backoffReset':
      return state === 'couldntProcess' && (attempts > 0 || nextRetryAt !== null)
        ? to('couldntProcess', ['wakeQueue'], { errorCode }) : ignored;
    case 'discarded':
      if (state === 'discardPending') return ignored;
      return to('discardPending', state === 'inFlight' ? ['abortRun'] : [], {
        attempts, nextRetryAt, errorCode, discardPendingAt: event.now,
        // An undone capture has no caption screen to return to, so it goes on to the queue.
        resumeState: state === 'inFlight' ? 'queued' : state === 'captured' ? 'awaitingConsent' : state,
      });
    case 'discardUndone':
      if (state !== 'discardPending' || resumeState === null || discardPendingAt === null) return ignored;
      return to(resumeState, resumeState === 'queued' || resumeState === 'couldntProcess' || resumeState === 'awaitingConsent' ? ['wakeQueue'] : [],
        { attempts, nextRetryAt, errorCode });
  }
}
