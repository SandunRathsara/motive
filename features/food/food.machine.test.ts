import type { ProxyErrorCode } from '@/lib/contracts/ai-proxy';
import { initialProgress, transition, type DraftEffect, type DraftEvent } from './food.machine';
import { draftProgressSchema, draftStates, type DraftProgress, type DraftState } from './food.schemas';

const now = 1_700_000_000_000;
const at = (state: DraftState, changes: Partial<DraftProgress> = {}): DraftProgress => ({
  ...initialProgress, state, revision: 3,
  ...(state === 'couldntProcess' ? { attempts: 2, nextRetryAt: now + 15_000, errorCode: 'upstream' as const } : {}),
  ...(state === 'discardPending' ? { discardPendingAt: now, resumeState: 'reviewReady' as const } : {}),
  ...changes,
});
/** Every state not named must ignore the event. */
type Outcome = readonly [state: DraftState, effects: readonly DraftEffect[]];
const table: readonly [name: string, event: DraftEvent, applies: Partial<Record<DraftState, Outcome>>][] = [
  ['submitted with consent', { type: 'submitted', consent: true }, { captured: ['queued', ['wakeQueue']] }],
  ['submitted without consent', { type: 'submitted', consent: false }, { captured: ['awaitingConsent', ['wakeQueue']] }],
  ['consent missing', { type: 'consentMissing' }, {
    queued: ['awaitingConsent', []], couldntProcess: ['awaitingConsent', []], inFlight: ['awaitingConsent', ['abortRun']],
  }],
  ['consent granted', { type: 'consentGranted' }, { awaitingConsent: ['queued', ['wakeQueue']] }],
  ['started', { type: 'started' }, { queued: ['inFlight', []], couldntProcess: ['inFlight', []] }],
  ['recognized', { type: 'recognized', revision: 3 }, { inFlight: ['reviewReady', ['storeResult']] }],
  ['recognized for a stale revision', { type: 'recognized', revision: 2 }, {}],
  ['nothing recognized', { type: 'nothingRecognized', revision: 3 }, { inFlight: ['nothingRecognized', []] }],
  ['nothing recognized for a stale revision', { type: 'nothingRecognized', revision: 2 }, {}],
  ['failed', { type: 'failed', revision: 3, code: 'timeout', now }, { inFlight: ['couldntProcess', []] }],
  ['failed for a stale revision', { type: 'failed', revision: 2, code: 'timeout', now }, {}],
  ['cancelled', { type: 'failed', revision: 3, code: 'cancelled', now }, { inFlight: ['queued', ['wakeQueue']] }],
  ['consent required', { type: 'failed', revision: 3, code: 'consentRequired', now }, { inFlight: ['awaitingConsent', []] }],
  ['interrupted', { type: 'interrupted' }, { inFlight: ['queued', ['wakeQueue']] }],
  ['content edited', { type: 'contentEdited' }, {
    captured: ['captured', []], awaitingConsent: ['awaitingConsent', []],
    queued: ['queued', ['wakeQueue']], inFlight: ['queued', ['abortRun', 'wakeQueue']],
    couldntProcess: ['queued', ['wakeQueue']], nothingRecognized: ['queued', ['wakeQueue']], reviewReady: ['queued', ['wakeQueue']],
  }],
  ['retry', { type: 'retry' }, { captured: ['awaitingConsent', ['wakeQueue']], couldntProcess: ['queued', ['wakeQueue']] }],
  ['backoff reset', { type: 'backoffReset' }, { couldntProcess: ['couldntProcess', ['wakeQueue']] }],
  ['discarded', { type: 'discarded', now }, {
    captured: ['discardPending', []], awaitingConsent: ['discardPending', []], queued: ['discardPending', []],
    inFlight: ['discardPending', ['abortRun']], couldntProcess: ['discardPending', []],
    nothingRecognized: ['discardPending', []], reviewReady: ['discardPending', []],
  }],
  ['discard undone', { type: 'discardUndone' }, { discardPending: ['reviewReady', []] }],
];

test.each(table)('%s applies only where it should', (_name, event, applies) => {
  for (const state of draftStates) {
    const before = at(state);
    const after = transition(before, event);
    const expected = applies[state];
    if (!expected) {
      expect(after.progress).toBe(before);
      expect(after.effects).toEqual([]);
      continue;
    }
    expect([after.progress.state, after.effects]).toEqual(expected);
    expect(draftProgressSchema.safeParse(after.progress).success).toBe(true);
    expect((after.progress.discardPendingAt !== null)).toBe(after.progress.state === 'discardPending');
    expect(after.progress.revision).toBe(event.type === 'contentEdited' ? 4 : 3);
  }
});

test('retries back off 5 s, 15 s, 60 s, then 5 min', () => {
  let progress = at('queued');
  const waits: number[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    progress = transition(transition(progress, { type: 'started' }).progress, { type: 'failed', revision: 3, code: 'offline', now }).progress;
    waits.push(progress.nextRetryAt! - now);
  }
  expect(waits).toEqual([5_000, 15_000, 60_000, 300_000, 300_000]);
  expect(progress).toMatchObject({ attempts: 5, errorCode: 'offline' });
});

test.each<ProxyErrorCode>(['notConfigured', 'capReached', 'disabled', 'unauthorized', 'clockSkew', 'payloadTooLarge', 'invalidRequest', 'refusal', 'invalidOutput'])(
  '%s waits 5 min from the first failure', (code) => {
    expect(transition(at('inFlight'), { type: 'failed', revision: 3, code, now }).progress.nextRetryAt).toBe(now + 300_000);
  });

test('a manual retry and an edit start the backoff over; an interruption keeps it', () => {
  expect(transition(at('couldntProcess'), { type: 'retry' }).progress).toMatchObject({ attempts: 0, nextRetryAt: null, errorCode: null });
  expect(transition(at('couldntProcess'), { type: 'contentEdited' }).progress).toMatchObject({ attempts: 0, nextRetryAt: null, errorCode: null });
  expect(transition(at('inFlight', { attempts: 2 }), { type: 'interrupted' }).progress.attempts).toBe(2);
});

test('a reset backoff is due now, keeps its reason and applies once', () => {
  const reset = transition(at('couldntProcess'), { type: 'backoffReset' }).progress;
  expect(reset).toMatchObject({ state: 'couldntProcess', attempts: 0, nextRetryAt: null, errorCode: 'upstream' });
  expect(transition(reset, { type: 'backoffReset' }).progress).toBe(reset);
});

test.each(draftStates.filter((state) => state !== 'discardPending'))('undoing a discard returns a %s draft to where it can go on', (state) => {
  const before = at(state);
  const discarded = transition(before, { type: 'discarded', now }).progress;
  expect(transition(discarded, { type: 'discardUndone' }).progress).toEqual(
    state === 'inFlight' ? { ...before, state: 'queued' } : state === 'captured' ? { ...before, state: 'awaitingConsent' } : before);
});

test('a whole draft can be passed; only the progress fields come back', () => {
  const draft = { ...at('queued'), id: 'draft', text: 'two eggs' };
  expect(Object.keys(transition(draft, { type: 'started' }).progress).sort()).toEqual(Object.keys(initialProgress).sort());
});
