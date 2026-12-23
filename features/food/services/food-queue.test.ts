import { ProxyError, type RecognitionRequest, type RecognitionResponse } from '@/lib/contracts/ai-proxy';
import { initialProgress, transition, type DraftEvent } from '../food.machine';
import type { DraftState, FoodDraft } from '../food.schemas';
import { createFoodQueue, type FoodQueueDeps } from './food-queue';

const recognized: RecognitionResponse = {
  outcome: 'recognized', unresolvedFragments: [],
  items: [{
    name: 'Egg', preparation: null, portion: { text: '1 egg', amount: 50, unit: 'g', grams: 50 }, assumptions: [], checkReasons: ['nutrientsUnknown'],
    grounding: { kind: 'unmatched' }, nutrients: { kcal: null, proteinG: null, carbsG: null, fatG: null }, alternatives: [],
  }],
};
const nothing: RecognitionResponse = { outcome: 'nothingRecognized', items: [], unresolvedFragments: [] };
const flush = async () => { for (let turn = 0; turn < 300; turn++) await Promise.resolve(); };

const draft = (id: string, state: DraftState = 'queued', changes: Partial<FoodDraft> = {}): FoodDraft => ({
  ...initialProgress, id, state, captureType: 'sentence', text: `text of ${id}`, describedText: null, photoRef: null, capturedAt: 1, mealTime: 1,
  day: '2026-11-08', mealSlot: 'lunch', mealSlotEdited: false, warningSign: null, escalationId: null, textChecked: true,
  activeInputMs: 0, corrections: 0, resumed: false, ...changes,
});

/** An in-memory record on the real state machine, with the adapter, clock, connectivity and consent under test control. */
function harness(seed: FoodDraft[], overrides: (deps: FoodQueueDeps) => Partial<FoodQueueDeps> = () => ({})) {
  const drafts = new Map(seed.map((row) => [row.id, row]));
  const env = { now: 1_000_000, online: true, consent: true };
  const sends: { text: string; signal?: AbortSignal; resolve(value: RecognitionResponse): void; reject(error: unknown): void }[] = [];
  const stored: string[] = [];
  const metrics: [type: string, durationMs: number][] = [];
  const timers = new Set<{ at: number; work: () => void }>();
  const pendingStates: readonly DraftState[] = ['queued', 'couldntProcess', 'inFlight', 'awaitingConsent'];

  const base: FoodQueueDeps = {
    recognition: {
      recognize: (request: RecognitionRequest, options) => new Promise((resolve, reject) => {
        sends.push({ text: 'text' in request ? request.text : '', signal: options?.signal, resolve, reject });
      }),
    },
    apply: async (id, event) => commit(id, event),
    pending: async () => [...drafts.values()].filter((row) => pendingStates.includes(row.state)).sort((a, b) => a.capturedAt - b.capturedAt),
    request: async (row) => row.text === null ? null : { mode: 'sentence', text: row.text },
    beforeSend: async () => {},
    consentGranted: async () => env.consent,
    isOnline: async () => env.online,
    recordMetric: (type, durationMs) => { metrics.push([type, durationMs]); },
    now: () => env.now,
    setTimer: (work, ms) => {
      const timer = { at: env.now + ms, work };
      timers.add(timer);
      return () => { timers.delete(timer); };
    },
  };
  const queue = createFoodQueue({ ...base, ...overrides(base) });
  /** Commits a transition and performs its effects, as the food service does. */
  function commit(id: string, event: DraftEvent, changes: Partial<FoodDraft> = {}): FoodDraft | null {
    const row = drafts.get(id);
    if (!row) return null;
    const { progress, effects } = transition(row, event);
    if (progress === row) return null;
    const next = { ...row, ...changes, ...progress };
    drafts.set(id, next);
    if (effects.includes('storeResult')) stored.push(id);
    if (effects.includes('abortRun')) queue.abort(id);
    if (effects.includes('wakeQueue')) queue.wake();
    return next;
  }
  const advance = async (ms: number) => {
    env.now += ms;
    for (const timer of [...timers]) if (timer.at <= env.now && timers.delete(timer)) timer.work();
    await flush();
  };
  const start = async () => { await queue.start(); await flush(); };
  const state = (id: string) => drafts.get(id)?.state;
  return { queue, drafts, env, sends, stored, metrics, timers, commit, advance, start, state };
}

describe('gating', () => {
  test('a draft is sent only once it is submitted, and each result is stored', async () => {
    const h = harness([draft('a', 'captured')]);
    await h.start();
    expect(h.sends).toHaveLength(0);
    h.commit('a', { type: 'submitted', consent: true });
    await flush();
    expect(h.state('a')).toBe('inFlight');
    h.sends[0].resolve(recognized);
    await flush();
    expect([h.state('a'), h.stored]).toEqual(['reviewReady', ['a']]);
  });

  test('without consent nothing is sent and drafts wait for it', async () => {
    const h = harness([draft('a'), draft('b', 'couldntProcess')]);
    h.env.consent = false;
    await h.start();
    expect([h.state('a'), h.state('b'), h.sends.length]).toEqual(['awaitingConsent', 'awaitingConsent', 0]);
    h.env.consent = true;
    await h.queue.consentChanged(true);
    await flush();
    expect([h.state('a'), h.state('b'), h.sends.length]).toEqual(['inFlight', 'queued', 1]);
  });

  test('offline drafts stay queued and go out on reconnect', async () => {
    const h = harness([draft('a')]);
    h.env.online = false;
    await h.start();
    expect([h.state('a'), h.sends.length]).toEqual(['queued', 0]);
    h.env.online = true;
    h.queue.setOnline(true);
    await flush();
    expect(h.sends).toHaveLength(1);
  });

  test('nothing runs in the background', async () => {
    const h = harness([draft('a')]);
    h.queue.setForeground(false);
    await h.start();
    expect(h.sends).toHaveLength(0);
    h.queue.setForeground(true);
    await flush();
    expect(h.sends).toHaveLength(1);
  });

  test('one at a time, oldest captured first', async () => {
    const h = harness([draft('new', 'queued', { capturedAt: 3 }), draft('old', 'queued', { capturedAt: 1 }), draft('mid', 'queued', { capturedAt: 2 })]);
    await h.start();
    for (const [index, id] of ['old', 'mid', 'new'].entries()) {
      expect(h.sends).toHaveLength(index + 1);
      expect(h.sends[index].text).toBe(`text of ${id}`);
      h.sends[index].resolve(recognized);
      await flush();
    }
    expect(h.stored).toEqual(['old', 'mid', 'new']);
  });

  test('the Warning Sign check comes before the send, and a failed check sends nothing', async () => {
    const order: string[] = [];
    const checked = harness([draft('a')], (deps) => ({
      beforeSend: async () => { order.push('checked'); },
      recognition: { recognize: (...args) => { order.push('sent'); return deps.recognition.recognize(...args); } },
    }));
    await checked.start();
    expect(order).toEqual(['checked', 'sent']);
    const failing = harness([draft('a')], () => ({ beforeSend: async () => { throw new Error('disk'); } }));
    await failing.start();
    expect([failing.state('a'), failing.sends.length, failing.metrics]).toEqual(['couldntProcess', 0, []]);
  });
});

describe('failures', () => {
  test('retries back off per draft', async () => {
    const h = harness([draft('a')]);
    await h.start();
    for (const [index, wait] of [5_000, 15_000, 60_000, 300_000, 300_000].entries()) {
      h.sends[index].reject(new ProxyError('upstream'));
      await flush();
      expect(h.state('a')).toBe('couldntProcess');
      await h.advance(wait - 1);
      expect(h.sends).toHaveLength(index + 1);
      await h.advance(1);
      expect(h.sends).toHaveLength(index + 2);
    }
  });

  test('a waiting draft does not hold up the next one', async () => {
    const h = harness([draft('a', 'queued', { capturedAt: 1 }), draft('b', 'queued', { capturedAt: 2 })]);
    await h.start();
    h.sends[0].reject(new ProxyError('upstream'));
    await flush();
    expect(h.sends[1].text).toBe('text of b');
  });

  test.each(['foreground', 'reconnect'])('%s resets the backoff', async (trigger) => {
    const h = harness([draft('a', 'couldntProcess', { attempts: 4, nextRetryAt: 1_300_000, errorCode: 'offline' })]);
    await h.start();
    expect(h.sends).toHaveLength(0);
    if (trigger === 'foreground') { h.queue.setForeground(false); h.queue.setForeground(true); } else { h.queue.setOnline(false); h.queue.setOnline(true); }
    await flush();
    expect(h.sends).toHaveLength(1);
    h.sends[0].reject(new ProxyError('upstream'));
    await flush();
    expect(h.drafts.get('a')).toMatchObject({ attempts: 1, nextRetryAt: h.env.now + 5_000 });
  });

  test('an attempt ends at 45 s even when the adapter ignores it, and its late answer is dropped', async () => {
    const h = harness([draft('a')]);
    await h.start();
    await h.advance(44_999);
    expect(h.state('a')).toBe('inFlight');
    await h.advance(1);
    expect(h.drafts.get('a')).toMatchObject({ state: 'couldntProcess', errorCode: 'timeout' });
    expect(h.sends[0].signal?.aborted).toBe(true);
    h.sends[0].resolve(recognized);
    await flush();
    expect([h.state('a'), h.stored]).toEqual(['couldntProcess', []]);
    expect(h.metrics).toEqual([['recognition_timeout', 45_000]]);
  });

  test('nothing to send and nothing recognized both ask for a description', async () => {
    const h = harness([draft('a', 'queued', { captureType: 'photo', text: null }), draft('b')]);
    await h.start();
    expect([h.state('a'), h.sends.length]).toEqual(['nothingRecognized', 1]);
    h.sends[0].resolve(nothing);
    await flush();
    expect([h.state('b'), h.stored]).toEqual(['nothingRecognized', []]);
  });

  test.each<[string, RecognitionResponse | ProxyError, string[]]>([
    ['a result', recognized, ['recognition_wait']], ['an empty result', nothing, ['recognition_wait']],
    ['a provider failure', new ProxyError('upstream'), ['recognition_failed']], ['a Worker timeout', new ProxyError('timeout'), ['recognition_failed']],
    ['offline', new ProxyError('offline'), []], ['no setup', new ProxyError('notConfigured'), []],
    ['no consent', new ProxyError('consentRequired'), []], ['a cancellation', new ProxyError('cancelled'), []],
  ])('metrics for %s', async (_name, outcome, types) => {
    const h = harness([draft('a')]);
    await h.start();
    h.env.now += 1_200;
    if (outcome instanceof ProxyError) h.sends[0].reject(outcome); else h.sends[0].resolve(outcome);
    await flush();
    expect(h.metrics).toEqual(types.map((type) => [type, 1_200]));
    // None of these may be resent at once: every resend costs.
    expect(h.sends).toHaveLength(1);
  });
});

test('the stored answer carries the same wait as its metric', async () => {
  const waits: (number | undefined)[] = [];
  const h = harness([draft('a')], (deps) => ({
    apply: async (id, event, result, waitedMs) => { if (event.type === 'recognized') waits.push(waitedMs); return deps.apply(id, event); },
  }));
  await h.start();
  h.env.now += 1_200;
  h.sends[0].resolve(recognized);
  await flush();
  expect([waits, h.metrics]).toEqual([[1_200], [['recognition_wait', 1_200]]]);
});

describe('races', () => {
  test('an edit cancels the run and sends the new text; the stale answer never applies', async () => {
    const h = harness([draft('a')]);
    await h.start();
    h.commit('a', { type: 'contentEdited' }, { text: 'edited' });
    expect(h.sends[0].signal?.aborted).toBe(true);
    h.sends[0].resolve(recognized);
    await flush();
    expect(h.stored).toEqual([]);
    expect(h.sends.map((send) => send.text)).toEqual(['text of a', 'edited']);
    h.sends[1].resolve(recognized);
    await flush();
    expect(h.stored).toEqual(['a']);
  });

  test('an edit while the start is being committed is what gets sent', async () => {
    let editDuringStart = true;
    const h: ReturnType<typeof harness> = harness([draft('a')], (deps) => ({
      apply: async (id, event) => {
        if (event.type === 'started' && editDuringStart) {
          editDuringStart = false;
          h.commit(id, { type: 'contentEdited' }, { text: 'edited' });
        }
        return deps.apply(id, event);
      },
    }));
    await h.start();
    expect(h.sends.map((send) => send.text)).toEqual(['edited']);
    h.sends[0].resolve(recognized);
    await flush();
    expect(h.stored).toEqual(['a']);
  });

  test('an answer that lands together with backgrounding is dropped at the same revision', async () => {
    const h = harness([draft('a')]);
    await h.start();
    h.sends[0].resolve(recognized);
    h.queue.setForeground(false);
    await flush();
    expect([h.state('a'), h.stored, h.metrics]).toEqual(['queued', [], []]);
    h.queue.setForeground(true);
    await flush();
    expect(h.sends).toHaveLength(2);
  });

  test('a quick trip to the background restarts the run instead of keeping the old one', async () => {
    const h = harness([draft('a')]);
    await h.start();
    h.queue.setForeground(false);
    h.queue.setForeground(true);
    h.sends[0].resolve(recognized);
    await flush();
    expect([h.sends.length, h.stored]).toEqual([2, []]);
  });

  test('revoking mid-flight aborts at once and waits for consent; granting resumes', async () => {
    const h = harness([draft('a', 'queued', { capturedAt: 1 }), draft('b', 'queued', { capturedAt: 2 })]);
    await h.start();
    h.env.consent = false;
    const revoked = h.queue.consentChanged(false);
    expect(h.sends[0].signal?.aborted).toBe(true);
    h.sends[0].resolve(recognized);
    await revoked;
    await flush();
    expect([h.state('a'), h.state('b'), h.sends.length, h.stored]).toEqual(['awaitingConsent', 'awaitingConsent', 1, []]);
    h.env.consent = true;
    await h.queue.consentChanged(true);
    await flush();
    expect([h.state('a'), h.sends.length]).toEqual(['inFlight', 2]);
  });

  test.each(['beforeSend', 'request'] as const)('revoking during %s sends nothing', async (step) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const h = harness([draft('a')], (deps) => step === 'beforeSend'
      ? { beforeSend: () => gate } : { request: async (row) => { await gate; return deps.request(row); } });
    await h.start();
    h.env.consent = false;
    await h.queue.consentChanged(false);
    release();
    await flush();
    expect([h.state('a'), h.sends.length]).toEqual(['awaitingConsent', 0]);
  });

  test('a revoke and a grant in quick succession end granted', async () => {
    const h = harness([draft('a')]);
    await h.start();
    h.env.consent = false;
    const revoked = h.queue.consentChanged(false);
    h.env.consent = true;
    await Promise.all([revoked, h.queue.consentChanged(true)]);
    await flush();
    expect([h.state('a'), h.sends.at(-1)?.signal?.aborted]).toEqual(['inFlight', false]);
  });

  test('a discard stops the run for good; undoing it sends again', async () => {
    const h = harness([draft('a')]);
    await h.start();
    h.commit('a', { type: 'discarded', now: h.env.now });
    h.sends[0].resolve(recognized);
    await flush();
    expect([h.state('a'), h.stored, h.sends.length]).toEqual(['discardPending', [], 1]);
    h.commit('a', { type: 'discardUndone' });
    await flush();
    expect([h.state('a'), h.sends.length]).toEqual(['inFlight', 2]);
  });

  test('a retry during another run is picked up when that run ends', async () => {
    const h = harness([draft('a'), draft('b', 'couldntProcess', { attempts: 4, nextRetryAt: 9_000_000, errorCode: 'upstream' })]);
    await h.start();
    h.commit('b', { type: 'retry' });
    await flush();
    expect(h.sends).toHaveLength(1);
    h.sends[0].resolve(recognized);
    await flush();
    expect(h.sends[1].text).toBe('text of b');
  });
});

describe('start and stop', () => {
  test('a run cut off by a crash is sent once after relaunch', async () => {
    const h = harness([draft('a', 'inFlight')]);
    h.queue.wake();
    await flush();
    expect(h.sends).toHaveLength(0);
    await Promise.all([h.queue.start(), h.queue.start()]);
    await flush();
    expect([h.state('a'), h.sends.length]).toEqual(['inFlight', 1]);
  });

  test('stop aborts, waits for the run and leaves nothing behind', async () => {
    const h = harness([draft('a')]);
    await h.start();
    await h.queue.stop();
    expect([h.state('a'), h.sends[0].signal?.aborted, h.timers.size]).toEqual(['queued', true, 0]);
    h.sends[0].resolve(recognized);
    h.queue.wake();
    h.queue.setOnline(true);
    await flush();
    expect([h.sends.length, h.stored]).toEqual([1, []]);
    await h.start();
    expect(h.sends).toHaveLength(2);
  });

  test('stop waits for a result that is already being stored', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const h = harness([draft('a')], (deps) => ({
      apply: async (id, event, result) => { if (event.type === 'recognized') await gate; return deps.apply(id, event, result); },
    }));
    await h.start();
    h.sends[0].resolve(recognized);
    await flush();
    const stopped = jest.fn();
    const stopping = h.queue.stop().then(stopped);
    await flush();
    expect(stopped).not.toHaveBeenCalled();
    release();
    await stopping;
    expect(h.stored).toEqual(['a']);
  });
});

describe('storage failures', () => {
  test('a result that cannot be stored backs off instead of being bought again', async () => {
    const h = harness([draft('a')], (deps) => ({
      apply: async (id, event, result) => { if (event.type === 'recognized') throw new Error('disk full'); return deps.apply(id, event, result); },
    }));
    await h.start();
    h.sends[0].resolve(recognized);
    await flush();
    expect(h.drafts.get('a')).toMatchObject({ state: 'couldntProcess', nextRetryAt: h.env.now + 300_000 });
    expect(h.sends).toHaveLength(1);
  });

  test('when even the failure cannot be stored, the draft is recovered and resent only after a pause', async () => {
    let broken = true;
    const h = harness([draft('a')], (deps) => ({
      apply: async (id, event, result) => {
        if (broken && (event.type === 'recognized' || event.type === 'failed')) throw new Error('disk full');
        return deps.apply(id, event, result);
      },
    }));
    await h.start();
    h.sends[0].resolve(recognized);
    await flush();
    expect(h.sends).toHaveLength(1);
    broken = false;
    await h.advance(60_000);
    expect([h.state('a'), h.sends.length]).toEqual(['inFlight', 2]);
  });

  test.each(['pending', 'started'])('a rejecting %s neither spins nor kills the queue', async (failing) => {
    let broken = true;
    const calls = jest.fn();
    const h = harness([draft('a')], (deps) => failing === 'pending'
      ? { pending: async () => { calls(); if (broken) throw new Error('read failed'); return deps.pending(); } }
      : { apply: async (id, event, result) => { calls(); if (broken) throw new Error('write failed'); return deps.apply(id, event, result); } });
    await h.start();
    expect(calls.mock.calls.length).toBeLessThanOrEqual(3);
    expect(h.sends).toHaveLength(0);
    broken = false;
    await h.advance(59_999);
    expect(h.sends).toHaveLength(0);
    await h.advance(1);
    expect(h.sends).toHaveLength(1);
  });
});
