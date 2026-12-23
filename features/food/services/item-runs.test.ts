import { ProxyError, type RecognitionResponse } from '@/lib/contracts/ai-proxy';
import { createItemRuns } from './item-runs';

const response: RecognitionResponse = {
  outcome: 'recognized', unresolvedFragments: [],
  items: [{
    name: 'Egg', preparation: null, portion: { text: '1 egg', amount: 50, unit: 'g', grams: 50 }, assumptions: [], checkReasons: ['nutrientsUnknown'],
    grounding: { kind: 'unmatched' }, nutrients: { kcal: null, proteinG: null, carbsG: null, fatG: null }, alternatives: [],
  }],
};
const nothing: RecognitionResponse = { outcome: 'nothingRecognized', items: [], unresolvedFragments: [] };
const request = { mode: 'addItem', text: 'an egg' } as const;
const flush = async () => { for (let turn = 0; turn < 50; turn++) await Promise.resolve(); };

function harness() {
  const state = { online: true, consent: true };
  const sends: { signal?: AbortSignal; resolve(value: RecognitionResponse): void; reject(error: unknown): void }[] = [];
  const runs = createItemRuns({
    recognition: { recognize: (_request, options) => new Promise((resolve, reject) => { sends.push({ signal: options?.signal, resolve, reject }); }) },
    isOnline: async () => state.online, consentGranted: async () => state.consent, setTimer: () => () => {},
  });
  const start = (key = 'item', commit: (value: RecognitionResponse) => Promise<boolean> = async () => true) => runs.run({ key, ownerId: 'meal', request, commit });
  return { runs, sends, state, start };
}

test('a committed run resolves true and leaves no state', async () => {
  const { runs, sends, start } = harness();
  const commit = jest.fn(async () => true);
  const result = start('item', commit);
  expect(runs.snapshot().get('item')).toEqual({ busy: true, error: null });
  await flush();
  sends[0].resolve(response);
  expect(await result).toBe(true);
  expect(commit).toHaveBeenCalledWith(response);
  expect(runs.snapshot().size).toBe(0);
});

test('offline or without consent nothing is sent', async () => {
  const { runs, sends, state, start } = harness();
  state.online = false;
  expect(await start()).toBe(false);
  expect(runs.snapshot().get('item')).toEqual({ busy: false, error: 'offline' });
  state.online = true;
  state.consent = false;
  expect(await start()).toBe(false);
  expect(runs.snapshot().get('item')?.error).toBe('consentRequired');
  expect(sends).toHaveLength(0);
});

test.each<[string, RecognitionResponse | ProxyError, () => Promise<boolean>, string]>([
  ['nothing recognized', nothing, async () => true, 'nothingRecognized'],
  ['a changed owner', response, async () => false, 'stale'],
  ['a failed write', response, async () => { throw new Error('disk'); }, 'notSaved'],
  ['a provider failure', new ProxyError('capReached'), async () => true, 'capReached'],
])('%s leaves a clearable error', async (_name, outcome, commit, error) => {
  const { runs, sends, start } = harness();
  const result = start('item', commit);
  await flush();
  if (outcome instanceof ProxyError) sends[0].reject(outcome); else sends[0].resolve(outcome);
  expect(await result).toBe(false);
  expect(runs.snapshot().get('item')).toEqual({ busy: false, error });
  runs.clearError('item');
  expect(runs.snapshot().size).toBe(0);
});

test('a new run for the same key replaces the old one', async () => {
  const { runs, sends, start } = harness();
  const [oldCommit, newCommit] = [jest.fn(async () => true), jest.fn(async () => true)];
  const first = start('item', oldCommit);
  await flush();
  const second = start('item', newCommit);
  expect(await first).toBe(false);
  expect(sends[0].signal?.aborted).toBe(true);
  sends[0].resolve(response);
  await flush();
  expect(runs.snapshot().get('item')?.busy).toBe(true);
  sends[1].resolve(response);
  expect(await second).toBe(true);
  expect(oldCommit).not.toHaveBeenCalled();
});

test('aborting before the send sends nothing; aborting an owner leaves other owners running', async () => {
  const { runs, sends, start } = harness();
  const other = runs.run({ key: 'other', ownerId: 'another meal', request, commit: async () => true });
  const result = start();
  runs.abortOwner('meal');
  expect(await result).toBe(false);
  await flush();
  expect(sends).toHaveLength(1);
  expect([...runs.snapshot().keys()]).toEqual(['other']);
  sends[0].resolve(response);
  expect(await other).toBe(true);
});

test('abortAll waits for a commit that is already writing', async () => {
  const { runs, sends, start } = harness();
  let finish = () => {};
  const result = start('item', () => new Promise((resolve) => { finish = () => resolve(true); }));
  await flush();
  sends[0].resolve(response);
  await flush();
  const done = jest.fn();
  const stopped = runs.abortAll().then(done);
  await flush();
  expect(done).not.toHaveBeenCalled();
  finish();
  await stopped;
  expect(await result).toBe(true);
  expect(runs.snapshot().size).toBe(0);
});

test('the snapshot keeps its reference until something changes', async () => {
  const { runs, start } = harness();
  const listener = jest.fn();
  const unsubscribe = runs.subscribe(listener);
  const before = runs.snapshot();
  runs.clearError('item');
  runs.abortOwner('meal');
  expect(runs.snapshot()).toBe(before);
  expect(listener).not.toHaveBeenCalled();
  void start();
  expect(runs.snapshot()).not.toBe(before);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  await runs.abortAll();
  expect(listener).toHaveBeenCalledTimes(1);
});
