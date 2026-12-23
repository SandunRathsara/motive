import '@/lib/utils/testing/late-date-now';
import { createElement, type PropsWithChildren } from 'react';
import { Linking } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { grantConsent, revokeConsent } from '@/features/consent';
import { createPlanRepository, createPlanStore } from '@/features/plan';
import { starterTrainingProgram } from '@/features/workouts';
import { ProxyError, type RecognitionRequest, type RecognitionResponse } from '@/lib/contracts/ai-proxy';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { mealFields } from '../food.rules';
import type { FoodOwner } from '../food.schemas';
import { foodDraft, foodItem, openFoodRecord, recognizedItem } from '../food.test-kit';
import { foodUndo } from '../food.undo';
import { foodQueue, foodService, itemRuns, recognitionConsentGranted } from '../services/food';
import { createFoodRepository } from '../services/food-repository';
import { recognition } from '../services/recognition';
import { useFoodReview } from './useFoodReview';
import { useFuelDay } from './useFuelDay';
import { useTodayIntake } from './useTodayIntake';

/**
 * The food hooks on the real composition root, query client and migrated SQLite record. Only the network
 * (`recognition`), native connectivity and the photo files are replaced.
 */
jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
jest.mock('../services/recognition', () => ({ recognition: { recognize: jest.fn() } }));
jest.mock('../services/photos', () => ({ photos: { readBase64: jest.fn(async () => 'AAAA'), uri: jest.fn(async () => null), remove: jest.fn(async () => {}), sweep: jest.fn(async () => {}) } }));
let mockOnline = true;
jest.mock('@/lib/native/connectivity', () => ({ isOnline: async () => mockOnline, subscribeOnline: () => () => {}, useOnline: () => mockOnline }));

const recognize = jest.mocked(recognition.recognize);
const local = (day: number, hours: number, minutes = 0) => new Date(2026, 10, day, hours, minutes).getTime();
const today = '2026-11-09';
const yesterday = '2026-11-08';
const realTimers = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
  'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;
/** Only the date is fake, and it runs on from `at`. */
const setClock = (at: number) => { jest.useFakeTimers({ now: at, advanceTimers: true, doNotFake: [...realTimers] }); };
const answer = (over: Partial<RecognitionResponse> = {}): RecognitionResponse => ({ outcome: 'recognized', items: [recognizedItem()], unresolvedFragments: [], ...over });
const nothing: RecognitionResponse = { outcome: 'nothingRecognized', items: [], unresolvedFragments: [] };

// The app's own options, without the garbage-collection timers that would keep Jest open.
const defaults = queryClient.getDefaultOptions();
queryClient.setDefaultOptions({ queries: { ...defaults.queries, gcTime: Infinity }, mutations: { ...defaults.mutations, gcTime: Infinity } });

let db: SqlExecutor;
const repo = () => createFoodRepository(db);
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client: queryClient }, children);

beforeEach(async () => {
  setClock(local(9, 12));
  mockOnline = true;
  recognize.mockReset();
  db = await openFoodRecord();
  jest.mocked(requireRecord).mockReturnValue(db);
  useRecordLifecycle.setState({ phase: 'ready' });
  await grantConsent('foodRecognition');
});
afterEach(async () => {
  useRecordLifecycle.setState({ phase: 'ready' });
  await foodQueue.stop();
  await itemRuns.abortAll();
  await foodUndo.clear();
  await foodService.reset();
  await queryClient.cancelQueries();
  queryClient.clear();
  await db.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** 200 g of rice at noon, 260 kcal, ready for review. */
async function seedDraft(over: Parameters<typeof foodDraft>[0] = {}, items = [foodItem()]) {
  const draft = foodDraft({ ...mealFields(local(9, 11)), capturedAt: local(9, 11), ...over });
  await repo().insertDraft(draft);
  await repo().replaceItems({ kind: 'draft', id: draft.id }, items);
  return draft;
}
/** Confirmed through the service, so the entry is exactly what the app stores. */
async function seedEntry(over: Parameters<typeof foodDraft>[0] = {}, items = [foodItem()]) {
  const draft = await seedDraft(over, items);
  const id = await foodService.confirm(draft.id, 0);
  await foodUndo.clear();
  return id;
}
async function openReview(kind: FoodOwner['kind'], id: string) {
  const view = await renderHook(() => useFoodReview(kind, id), { wrapper });
  await waitFor(() => expect(view.result.current.model.status).toBe('ready'));
  return view;
}
async function openFuel(date?: string) {
  const view = await renderHook((props: { date?: string }) => useFuelDay(props.date), { wrapper, initialProps: { date } });
  await waitFor(() => expect(view.result.current.model.status).toBe('ready'));
  return view;
}
const failReads = () => { jest.mocked(requireRecord).mockImplementation(() => { throw new Error('disk'); }); };
const restoreReads = () => { jest.mocked(requireRecord).mockImplementation(() => db); };

describe('one meal, seen from its review and from Fuel', () => {
  test('a draft counts only once confirmed; Undo takes it out of the open Fuel screen again', async () => {
    await seedDraft();
    const fuel = await openFuel();
    const review = await openReview('draft', 'd1');
    expect(fuel.result.current.model).toMatchObject({ intake: { kcalText: '—' }, pendingText: '1 meal to review. It isn’t counted yet.', sections: [] });

    await act(async () => { review.result.current.actions.setMultiplier('i1', 1.5); });
    await waitFor(() => expect(review.result.current.model).toMatchObject({ totals: { kcalText: '390 kcal' } }));
    let confirmed = false;
    await act(async () => { confirmed = await review.result.current.confirm(); });
    expect(confirmed).toBe(true);
    // The closing screen keeps its content although the draft is gone.
    expect(review.result.current.model).toMatchObject({ status: 'ready', totals: { kcalText: '390 kcal' } });
    await review.unmount();
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({
      intake: { kcalText: '390 kcal' }, pendingText: null, drafts: [], sections: [{ slot: 'lunch', kcalText: '390 kcal' }],
    }));

    await act(async () => { await foodUndo.undo(); });
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ intake: { kcalText: '—' }, drafts: [{ id: 'd1', statusText: 'Ready to review' }], sections: [] }));
  });

  test('deleting an entry removes it from the totals, and Undo brings it back', async () => {
    const id = await seedEntry();
    const fuel = await openFuel();
    const review = await openReview('entry', id);
    await act(async () => { expect(await review.result.current.deleteEntry()).toBe(true); });
    await review.unmount();
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ intake: { kcalText: '—' }, sections: [] }));
    await act(async () => { await foodUndo.undo(); });
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ intake: { kcalText: '260 kcal' }, sections: [{ entries: [{ id }] }] }));
  });

  test('moving an entry to 01:30 counts it on the day before, under the 04:00 boundary', async () => {
    const id = await seedEntry();
    const fuel = await openFuel();
    const review = await openReview('entry', id);
    await act(async () => { expect(await review.result.current.actions.setTime('01:30')).toBe(true); });
    await waitFor(() => expect(review.result.current.model).toMatchObject({ meal: { timeText: '01:30', slot: 'snack', countsOnText: expect.stringContaining('Counts on') } }));
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ intake: { kcalText: '—' }, sections: [] }));
    await fuel.rerender({ date: yesterday });
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ title: 'Yesterday', intake: { kcalText: '260 kcal' }, sections: [{ slot: 'snack' }] }));
    // 04:00 itself is the first minute of the new day.
    await act(async () => { expect(await review.result.current.actions.setTime('04:00')).toBe(true); });
    await waitFor(() => expect(review.result.current.model).toMatchObject({ meal: { slot: 'breakfast', countsOnText: null } }));
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ sections: [] }));
  });

  test('the day can go back but never into the future, and a picked slot stays', async () => {
    await seedDraft();
    const { result } = await openReview('draft', 'd1');
    await act(async () => { result.current.actions.setSlot('dinner'); });
    await act(async () => { result.current.actions.shiftDay(-1); });
    await waitFor(() => expect(result.current.model).toMatchObject({ meal: { slot: 'dinner', timeText: '11:00', canGoLater: true } }));
    expect(await repo().getDraft('d1')).toMatchObject({ day: yesterday, mealTime: local(8, 11) });
    await act(async () => { result.current.actions.shiftDay(1); });
    await waitFor(() => expect(result.current.model).toMatchObject({ meal: { canGoLater: false } }));
    await act(async () => { result.current.actions.shiftDay(1); });
    await waitFor(() => expect(result.current.errorText).toContain('isn’t in the future'));
    expect(await repo().getDraft('d1')).toMatchObject({ day: today, mealTime: local(9, 11) });
  });
});

describe('review edits', () => {
  test('item edits, alternatives and fragments show their committed result', async () => {
    const dal = { name: 'Dal', source: { fdcId: 2, description: 'Dal', dataType: 'Survey (FNDDS)' as const, publicationVersion: '2024-10-31', per100g: { kcal: 120, proteinG: 8, carbsG: 20, fatG: 1 }, gramsPerMl: null } };
    await seedDraft({}, [foodItem({ alternatives: [dal] }), foodItem({ id: 'i2', name: 'Tea', grounding: { kind: 'unmatched' } })]);
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }]);
    const { result } = await openReview('draft', 'd1');
    // Unknown kcal makes the total a lower bound, never a lower number (FOOD-4).
    expect(result.current.model).toMatchObject({ totals: { kcalText: '≥ 260 kcal', unknownText: '1 item unknown' }, confirm: { label: 'Confirm without 1 item' } });
    await act(async () => { result.current.actions.setExactAmount('i1', 100); });
    await act(async () => { result.current.actions.swapItem('i1', 0, 'Dal'); });
    await act(async () => { result.current.actions.dropFragment('f1'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ name: 'Dal', kcalText: '120 kcal' }, { kcalText: '—' }], confirm: { label: 'Confirm' } }));
    await act(async () => { result.current.actions.removeItem('i2'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ totals: { kcalText: '120 kcal', unknownText: null } }));
  });

  test('a double tap on an alternative swaps once; choosing the first food again swaps back', async () => {
    const dal = { name: 'Dal', source: { fdcId: 2, description: 'Dal', dataType: 'Survey (FNDDS)' as const, publicationVersion: '2024-10-31', per100g: { kcal: 120, proteinG: 8, carbsG: 20, fatG: 1 }, gramsPerMl: null } };
    await seedDraft({}, [foodItem({ alternatives: [dal] })]);
    const { result } = await openReview('draft', 'd1');
    await act(async () => { result.current.actions.swapItem('i1', 0, 'Dal'); result.current.actions.swapItem('i1', 0, 'Dal'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ name: 'Dal' }] }));
    expect(result.current.errorText).toBeNull();
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { corrections: 1 }, items: [{ name: 'Dal', revision: 1 }] });
    await act(async () => { result.current.actions.swapItem('i1', 0, 'Rice'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ name: 'Rice' }] }));
  });

  test('a double tap on Remove removes one item and reports no missing meal', async () => {
    await seedDraft({}, [foodItem(), foodItem({ id: 'i2' })]);
    const { result } = await openReview('draft', 'd1');
    await act(async () => { result.current.actions.removeItem('i1'); result.current.actions.removeItem('i1'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ id: 'i2' }] }));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(result.current.errorText).toBeNull();
    expect(await repo().getDraft('d1')).toMatchObject({ corrections: 1 });
  });

  test('a refused write says so and changes nothing', async () => {
    await seedDraft();
    const { result } = await openReview('draft', 'd1');
    useRecordLifecycle.setState({ phase: 'erasing' });
    await act(async () => { result.current.actions.setMultiplier('i1', 2); });
    await waitFor(() => expect(result.current.errorText).toBe('Saving is paused while your data is erased.'));
    expect(result.current.model).toMatchObject({ totals: { kcalText: '260 kcal' } });
  });

  test('the error of a failed Confirm goes once a later edit is saved, and never hides a newer one', async () => {
    await seedDraft();
    const { result } = await openReview('draft', 'd1');
    useRecordLifecycle.setState({ phase: 'erasing' });
    await act(async () => { expect(await result.current.confirm()).toBe(false); });
    await waitFor(() => expect(result.current.errorText).toBe('Saving is paused while your data is erased.'));
    useRecordLifecycle.setState({ phase: 'ready' });
    await act(async () => { expect(await result.current.actions.setTime('99:99')).toBe(false); });
    await waitFor(() => expect(result.current.errorText).toContain('Enter a time like 13:05'));
    await act(async () => { result.current.actions.setMultiplier('i1', 2); });
    await waitFor(() => expect(result.current.model).toMatchObject({ totals: { kcalText: '520 kcal' } }));
    await waitFor(() => expect(result.current.errorText).toBeNull());
  });

  test('a meal deleted under its open review is no longer shown as if it were there; Undo brings it back', async () => {
    const id = await seedEntry();
    const { result } = await openReview('entry', id);
    await act(async () => { await foodService.deleteEntry(id); });
    await waitFor(() => expect(result.current.model).toEqual({ status: 'missing' }));
    await act(async () => { await foodUndo.undo(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ status: 'ready', totals: { kcalText: '260 kcal' } }));
  });

  test('a link to a meal that is gone says so instead of offering a retry', async () => {
    for (const kind of ['draft', 'entry'] as const) {
      const { result } = await renderHook(() => useFoodReview(kind, 'gone'), { wrapper });
      await waitFor(() => expect(result.current.model).toEqual({ status: 'missing' }));
    }
  });

  test('a meal that cannot be read offers a retry that works', async () => {
    await seedDraft();
    failReads();
    const { result } = await renderHook(() => useFoodReview('draft', 'd1'), { wrapper });
    await waitFor(() => expect(result.current.model.status).toBe('error'));
    // Unreadable consent is no consent (DATA-5).
    expect(await recognitionConsentGranted()).toBe(false);
    restoreReads();
    await act(async () => { if (result.current.model.status === 'error') result.current.model.retry(); });
    await waitFor(() => expect(result.current.model.status).toBe('ready'));
  });

  test('leaving keeps the draft and marks it resumed; Discard takes it out of review until Undo', async () => {
    await seedDraft();
    const first = await openReview('draft', 'd1');
    await first.unmount();
    await waitFor(async () => expect(await repo().getDraft('d1')).toMatchObject({ state: 'reviewReady', resumed: true }));
    const second = await openReview('draft', 'd1');
    await act(async () => { expect(await second.result.current.discard()).toBe(true); });
    await second.unmount();
    expect(await repo().getDraft('d1')).toMatchObject({ state: 'discardPending' });
    await act(async () => { await foodUndo.undo(); });
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { state: 'reviewReady' }, items: [{ id: 'i1' }] });
  });
});

describe('recognition from the review', () => {
  test('a failed recognition keeps the meal, and Retry turns it into items', async () => {
    recognize.mockRejectedValueOnce(new ProxyError('upstream')).mockResolvedValueOnce(answer());
    await seedDraft({ state: 'queued' }, []);
    const { result } = await openReview('draft', 'd1');
    await act(async () => { await foodQueue.start(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ progress: { kind: 'failed', action: 'retry' }, confirm: null }));
    await act(async () => { result.current.actions.retry(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ progress: null, items: [{ name: 'Rice', kcalText: '260 kcal' }], confirm: { enabled: true } }));
    expect(recognize).toHaveBeenCalledTimes(2);
    // The queue's own figures reach the record (DATA-8).
    const kinds = async () => (await db.getAll<{ event_type: string }>('SELECT event_type FROM gate_metric')).map((row) => row.event_type).sort();
    await waitFor(async () => expect(await kinds()).toEqual(['recognition_failed', 'recognition_wait']));
  });

  test('nothing recognized: Describe it re-runs the same draft; an edited sentence replaces its items', async () => {
    recognize.mockResolvedValueOnce(nothing).mockResolvedValueOnce(answer()).mockResolvedValueOnce(answer({ items: [recognizedItem({ name: 'Dal' })] }));
    await seedDraft({ state: 'queued' }, []);
    const { result } = await openReview('draft', 'd1');
    await act(async () => { await foodQueue.start(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ progress: { action: 'describe' }, confirm: null }));
    await act(async () => { expect(await result.current.actions.describe('a bowl of rice')).toBe(true); });
    await waitFor(() => expect(result.current.model).toMatchObject({ describedText: 'a bowl of rice', items: [{ name: 'Rice' }] }));
    await act(async () => { expect(await result.current.actions.editText('dal')).toBe(true); });
    await waitFor(() => expect(result.current.model).toMatchObject({ progress: null, describedText: 'dal', items: [{ name: 'Dal' }] }));
    expect(await repo().getDraft('d1')).toMatchObject({ text: 'a bowl of rice', mealTime: local(9, 11) });
  });

  test('items are added, clarified and taken from a fragment by sentence', async () => {
    await seedDraft();
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }]);
    const { result } = await openReview('draft', 'd1');
    const say = async (name: string, work: () => Promise<boolean>) => {
      recognize.mockResolvedValueOnce(answer({ items: [recognizedItem({ name })] }));
      await act(async () => { expect(await work()).toBe(true); });
    };
    await say('Milk', () => result.current.actions.addItem('milk'));
    await say('Tea', () => result.current.actions.clarifyFragment('f1', 'tea'));
    await say('Brown rice', () => result.current.actions.clarifyItem('i1', 'it was brown rice'));
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ id: 'i1', name: 'Brown rice' }, { name: 'Milk' }, { name: 'Tea' }], fragments: [] }));
    expect(recognize.mock.calls.map(([request]) => (request as RecognitionRequest).mode)).toEqual(['addItem', 'addItem', 'clarification']);
  });

  test('a sentence that fails shows why beside its field and changes nothing; the next one clears it', async () => {
    const id = await seedEntry();
    const { result } = await openReview('entry', id);
    recognize.mockResolvedValueOnce(nothing);
    await act(async () => { expect(await result.current.actions.addItem('blah')).toBe(false); });
    expect(result.current.model).toMatchObject({ adding: { busy: false, errorText: 'Couldn’t recognize that. Try other words.' }, items: [{ id: 'i1' }] });
    recognize.mockResolvedValueOnce(answer({ items: [recognizedItem({ name: 'Milk' })], unresolvedFragments: ['the usual'] }));
    await act(async () => { expect(await result.current.actions.addItem('milk and the usual')).toBe(true); });
    await waitFor(() => expect(result.current.model).toMatchObject({
      adding: { errorText: null }, totals: { kcalText: '520 kcal' }, items: [{ id: 'i1' }, { name: 'Milk', assumptions: ['Not included: “the usual”'] }],
    }));
  });

  test('a clarification that arrives after the item was edited is refused, not applied over the edit', async () => {
    await seedDraft();
    const { result } = await openReview('draft', 'd1');
    let respond: (response: RecognitionResponse) => void = () => {};
    recognize.mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    let sent: Promise<boolean> = Promise.resolve(true);
    await act(async () => { sent = result.current.actions.clarifyItem('i1', 'it was dal'); });
    await waitFor(() => expect(recognize).toHaveBeenCalledTimes(1));
    expect(result.current.model).toMatchObject({ items: [{ busy: true }] });
    await act(async () => { result.current.actions.setMultiplier('i1', 2); });
    await act(async () => { respond(answer({ items: [recognizedItem({ name: 'Dal' })] })); expect(await sent).toBe(false); });
    await waitFor(() => expect(result.current.model).toMatchObject({ items: [{ name: 'Rice', kcalText: '520 kcal', busy: false, errorText: 'This changed while it was being recognized. Try again.' }] }));
  });

  test('without consent a sentence is never sent, and the fields follow a revoke on the open screen', async () => {
    await seedDraft();
    const { result } = await openReview('draft', 'd1');
    await waitFor(() => expect(result.current.model).toMatchObject({ sentenceBlockedText: null }));
    await act(async () => { await revokeConsent('foodRecognition'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ sentenceBlockedText: 'Needs food recognition turned on.' }));
    await act(async () => { expect(await result.current.actions.addItem('milk')).toBe(false); });
    expect(recognize).not.toHaveBeenCalled();
    expect(result.current.model).toMatchObject({ adding: { errorText: 'Turn on food recognition to use this.' } });
  });

  test('a Warning Sign in an added sentence opens its card on the meal and in Fuel; the sentence is still sent', async () => {
    await seedDraft();
    const fuel = await openFuel();
    const { result } = await openReview('draft', 'd1');
    recognize.mockResolvedValue(answer({ items: [recognizedItem({ name: 'Soup' })] }));
    await act(async () => { expect(await result.current.actions.addItem('soup, and I have chest pain')).toBe(true); });
    await waitFor(() => expect(result.current.model).toMatchObject({ safetyCard: { sign: 'chestPain' }, items: [{ name: 'Rice' }, { name: 'Soup' }] }));
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ drafts: [{ safetyCard: { sign: 'chestPain' } }] }));
    await act(async () => { result.current.actions.safetyAction('notWhatIMeant'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ safetyCard: null }));
    await waitFor(() => expect(fuel.result.current.model).toMatchObject({ drafts: [{ safetyCard: null }] }));
  });
});

test('Today never shows the old totals after a refresh that cannot read the record; Retry recovers', async () => {
  await seedEntry();
  const { result } = await renderHook(() => useTodayIntake(), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  failReads();
  await act(async () => { await queryClient.invalidateQueries(); });
  await waitFor(() => expect(result.current.status).toBe('error'));
  restoreReads();
  await act(async () => { if (result.current.status === 'error') result.current.retry(); });
  await waitFor(() => expect(result.current.status).toBe('ready'));
});

describe('useFuelDay', () => {
  test.each([['a future day', '2026-11-10'], ['today', 'today'], ['not a date', '2026-02-31']])('%s in the route opens today', async (_name, date) => {
    const { result } = await openFuel(date);
    expect(result.current).toMatchObject({ day: today, today, model: { title: 'Today', nextDay: null } });
  });

  test('an open screen moves on to the new day at 04:00', async () => {
    setClock(local(9, 3, 59) + 59_800);
    const { result } = await openFuel();
    expect(result.current.day).toBe(yesterday);
    await waitFor(() => expect(result.current).toMatchObject({ day: today, model: { status: 'ready', title: 'Today' } }), { timeout: 3_000 });
  });

  test('each day keeps the targets that applied then; unknown kcal leaves an upper bound', async () => {
    await createPlanRepository(db).insertInitial({
      goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2_000, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
      weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
    }, local(7, 12));
    await createPlanStore({ connection: db }).appendVersion('Your edit', { kcalTarget: 1_900, kcalOrigin: 'yourEdit' });
    await seedEntry({}, [foodItem(), foodItem({ id: 'i2', grounding: { kind: 'unmatched' } })]);
    const { result, rerender } = await openFuel();
    expect(result.current.model).toMatchObject({ intake: { kcalText: '≥ 260 kcal', kcalDetail: 'of 1,900 kcal · up to 1,640 kcal left', unknownText: '1 item unknown' } });
    await rerender({ date: yesterday });
    await waitFor(() => expect(result.current.model).toMatchObject({ title: 'Yesterday', nextDay: today, intake: { kcalText: '—', kcalDetail: 'of 2,000 kcal' } }));
  });

  test('a refresh that cannot read the record shows an error, never the old totals; Retry recovers', async () => {
    await seedEntry();
    const { result } = await openFuel();
    expect(result.current.model).toMatchObject({ intake: { kcalText: '260 kcal' } });
    failReads();
    await act(async () => { await queryClient.invalidateQueries(); });
    await waitFor(() => expect(result.current.model.status).toBe('error'));
    restoreReads();
    await act(async () => { if (result.current.model.status === 'error') result.current.model.retry(); });
    await waitFor(() => expect(result.current.model).toMatchObject({ status: 'ready', intake: { kcalText: '260 kcal' } }));
  });

  test('Discard and Retry work from the row; a refused Discard says so and keeps the draft', async () => {
    recognize.mockResolvedValue(answer());
    await seedDraft({ state: 'couldntProcess', errorCode: 'timeout', attempts: 1, nextRetryAt: local(9, 13) }, []);
    const { result, rerender } = await openFuel();
    expect(result.current.model).toMatchObject({ drafts: [{ action: 'retry', detail: 'It took too long. It will try again by itself.' }] });
    useRecordLifecycle.setState({ phase: 'erasing' });
    await act(async () => { result.current.discard('d1'); });
    await waitFor(() => expect(result.current.errorText).toBe('Saving is paused while your data is erased.'));
    expect(await repo().getDraft('d1')).toMatchObject({ state: 'couldntProcess' });
    // The message belongs to this day's row and doesn't follow to another day.
    await rerender({ date: yesterday });
    expect(result.current).toMatchObject({ day: yesterday, errorText: null });
    await rerender({ date: undefined });
    await waitFor(() => expect(result.current.model).toMatchObject({ status: 'ready', title: 'Today' }));
    useRecordLifecycle.setState({ phase: 'ready' });

    await act(async () => { await foodQueue.start(); });
    expect(recognize).not.toHaveBeenCalled();
    await act(async () => { result.current.retry('d1'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ drafts: [{ statusText: 'Ready to review', action: null }] }));
    expect(result.current.errorText).toBeNull();
    await act(async () => { result.current.discard('d1'); });
    await waitFor(() => expect(result.current.model).toMatchObject({ drafts: [], pendingText: null }));
  });

  test('a call that cannot be started says so and leaves the card open', async () => {
    await seedDraft({ warningSign: 'chestPain' });
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no phone'));
    const { result } = await openFuel();
    await act(async () => { result.current.safetyAction({ kind: 'draft', id: 'd1' }, 'callEmergency'); });
    await waitFor(() => expect(result.current.errorText).toBe('Couldn’t start the call. Dial the number in the Phone app.'));
    expect(result.current.model).toMatchObject({ drafts: [{ safetyCard: { sign: 'chestPain' } }] });
  });
});
