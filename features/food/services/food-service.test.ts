import type { TextCheckResult } from '@/features/safety';
import type { MetricEvent } from '@/features/metrics';
import type { RecognitionResponse } from '@/lib/contracts/ai-proxy';
import { createPlanRepository, createPlanStore } from '@/features/plan';
import { starterTrainingProgram } from '@/features/workouts';
import type { SqlExecutor } from '@/lib/persistence';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import type { FoodOwner } from '../food.schemas';
import { dal, foodDraft, foodItem, noon, openFoodRecord, recognizedItem, recipeItem, utc } from '../food.test-kit';
import { getDayIntakes } from './day-intake';
import { foodExportSection } from './export-section';
import { createFoodRepository } from './food-repository';
import { createFoodService, type FoodServiceDeps } from './food-service';

const day = '2026-11-09';
const recognized = (over: Partial<RecognitionResponse> = {}): RecognitionResponse => ({ outcome: 'recognized', items: [recognizedItem()], unresolvedFragments: [], ...over });
let db: SqlExecutor;
let now: number;
let ids: number;
let photoFiles: Set<string>;
let metrics: MetricEvent[];
let offers: Parameters<FoodServiceDeps['offerUndo']>[0][];
let committed: jest.Mock;
let checkText: jest.Mock<Promise<TextCheckResult>, [string, string]>;
let markOverridden: jest.Mock;
let dial: jest.Mock;

function service(over: Partial<FoodServiceDeps> = {}) {
  return createFoodService({
    connection: db, now: () => now, newId: () => `id-${++ids}`, offsetAt: utc,
    photos: {
      takePhoto: jest.fn(), choosePhoto: jest.fn(),
      store: async (_photo, draftId) => { photoFiles.add(`${draftId}.jpg`); return `${draftId}.jpg`; },
      readBase64: async () => 'AAAA', uri: async (ref) => (photoFiles.has(ref) ? `file:///photos/${ref}` : null),
      remove: async (ref) => { photoFiles.delete(ref); },
      sweep: async (keep) => { for (const ref of [...photoFiles]) if (!keep.has(ref)) photoFiles.delete(ref); },
    },
    checkText, markOverridden, dial,
    recordMetric: async (event) => { metrics.push(event); },
    offerUndo: (offer) => { offers.push(offer); },
    onCommitted: committed, ...over,
  });
}
const repo = () => createFoodRepository(db);
const photo = { uri: 'file:///cache/a.jpg', width: 10, height: 10, takenAt: null };

beforeEach(async () => {
  db = await openFoodRecord();
  useRecordLifecycle.setState({ phase: 'ready' });
  now = noon; ids = 0; photoFiles = new Set(); metrics = []; offers = [];
  committed = jest.fn(); markOverridden = jest.fn(async () => {}); dial = jest.fn(async () => {});
  checkText = jest.fn<Promise<TextCheckResult>, [string, string]>(async () => ({ status: 'clear' }));
});
afterEach(async () => { await db.close(); });

/** A draft ready for review, as the queue leaves it. */
async function reviewReady(over: Partial<ReturnType<typeof foodDraft>> = {}, items = [foodItem()]) {
  const draft = foodDraft(over);
  await repo().insertDraft(draft);
  await repo().replaceItems({ kind: 'draft', id: draft.id }, items);
  return draft;
}

describe('capture', () => {
  test('a sentence is committed before it is checked, and checked before anything is sent', async () => {
    checkText.mockImplementation(async () => {
      expect((await repo().listDrafts()).rows).toMatchObject([{ state: 'queued', text: 'a bowl of rice', textChecked: false }]);
      return { status: 'clear' };
    });
    const draft = await service().captureSentence({ text: ' a bowl of rice ', activeInputMs: 4_000, consent: true });
    expect(checkText).toHaveBeenCalledWith('a bowl of rice', 'foodText');
    expect(await repo().getDraft(draft.id)).toMatchObject({ state: 'queued', textChecked: true, activeInputMs: 4_000, mealTime: noon, day, mealSlot: 'lunch' });
    expect(committed).toHaveBeenCalledWith({ ownerId: draft.id, effects: ['wakeQueue'] });
  });

  test('without consent the draft is saved and waits', async () => {
    const food = service();
    const first = await food.captureSentence({ text: 'rice', activeInputMs: 0, consent: false });
    expect(first.state).toBe('awaitingConsent');
    expect(await food.isFirstAwaitingConsent(first.id)).toBe(true);
    const second = await food.captureSentence({ text: 'dal', activeInputMs: 0, consent: false });
    expect(await food.isFirstAwaitingConsent(second.id)).toBe(false);
  });

  test('a photo is a saved draft before its caption; Send then queues it with the meal time of a recent photo', async () => {
    const food = service();
    const captured = await food.capturePhoto({ ...photo, takenAt: noon - 3 * 3_600_000 });
    expect(captured).toMatchObject({ state: 'captured', photoRef: 'id-1.jpg', mealTime: noon - 3 * 3_600_000, mealSlot: 'breakfast', capturedAt: noon });
    expect(await food.pending()).toEqual([]);
    await food.submitPhoto(captured.id, { caption: '  ', activeInputMs: 900, consent: true });
    expect(await repo().getDraft(captured.id)).toMatchObject({ state: 'queued', text: null, textChecked: true });
    expect(checkText).not.toHaveBeenCalled();
  });

  test('a failed commit leaves no photo behind', async () => {
    useRecordLifecycle.setState({ phase: 'erasing' });
    await expect(service().capturePhoto(photo)).rejects.toMatchObject({ code: 'recordWritesBlocked' });
    expect(photoFiles.size).toBe(0);
  });
});

describe('safety (FOOD-12)', () => {
  const card = { sign: 'chestPain', tier: 'urgent', text: 'Get help now.', actions: [] } as const;
  test('a match is kept on the saved draft, which is still sent; the override only records and closes the card', async () => {
    checkText.mockResolvedValue({ status: 'matched', sign: 'chestPain', escalationId: 'esc-1', card });
    const food = service();
    const { id } = await food.captureSentence({ text: 'soup, chest pain', activeInputMs: 0, consent: true });
    expect(await repo().getDraft(id)).toMatchObject({ state: 'queued', warningSign: 'chestPain', escalationId: 'esc-1', textChecked: true });
    await food.safetyAction({ kind: 'draft', id }, 'callEmergency');
    expect(dial).toHaveBeenCalledWith('emergency');
    expect((await repo().getDraft(id))?.warningSign).toBe('chestPain');
    await food.safetyAction({ kind: 'draft', id }, 'notWhatIMeant');
    expect(markOverridden).toHaveBeenCalledWith('esc-1');
    expect(await repo().getDraft(id)).toMatchObject({ state: 'queued', warningSign: null, escalationId: null });
  });

  test('a milder sign in an added sentence never replaces an open urgent card', async () => {
    await reviewReady();
    const food = service();
    const add = async (sign: 'medicalQuestion' | 'chestPain', escalationId: string) => {
      checkText.mockResolvedValueOnce({ status: 'matched', sign, escalationId, card });
      await food.checkSentence({ kind: 'draft', id: 'd1' }, 'one more thing');
    };
    await add('medicalQuestion', 'esc-1');
    await add('chestPain', 'esc-2');
    expect(await repo().getDraft('d1')).toMatchObject({ warningSign: 'chestPain', escalationId: 'esc-2' });
    await add('medicalQuestion', 'esc-3');
    expect(await repo().getDraft('d1')).toMatchObject({ warningSign: 'chestPain', escalationId: 'esc-2' });
  });

  describe('a sign found while the meal moves on ends up where the meal is', () => {
    const matched = { warningSign: 'chestPain', escalationId: 'esc-1' };
    const draft = { kind: 'draft', id: 'd1' } as const;
    /** Starts a check; the returned function lets it match and waits for the result to be stored. */
    const startCheck = (food: ReturnType<typeof service>, owner: FoodOwner) => {
      let match = () => {};
      checkText.mockReturnValueOnce(new Promise((resolve) => { match = () => resolve({ status: 'matched', sign: 'chestPain', escalationId: 'esc-1', card }); }));
      const done = food.checkSentence(owner, 'tea, chest pain');
      return async () => { match(); await done; };
    };
    beforeEach(async () => { await reviewReady(); });

    test('confirmed: on the entry, and back on the draft after Undo', async () => {
      const food = service();
      const finish = startCheck(food, draft);
      const entryId = await food.confirm('d1', 0);
      await finish();
      expect(await repo().getEntry(entryId)).toMatchObject(matched);
      await offers[0].undo();
      expect(await repo().getDraft('d1')).toMatchObject(matched);
    });

    test('an entry whose Confirm is undone: on the draft; confirmed again: on the new entry', async () => {
      const food = service();
      const first = await food.confirm('d1', 0);
      const finishFirst = startCheck(food, { kind: 'entry', id: first });
      await offers[0].undo();
      await finishFirst();
      expect(await repo().getDraft('d1')).toMatchObject(matched);
      await food.safetyAction(draft, 'close');
      const finishSecond = startCheck(food, { kind: 'entry', id: first });
      const second = await food.confirm('d1', 0);
      await finishSecond();
      expect(await repo().getEntry(second)).toMatchObject(matched);
    });

    test('a deleted entry: on the entry once Undo brings it back', async () => {
      const food = service();
      const entryId = await food.confirm('d1', 0);
      const finish = startCheck(food, { kind: 'entry', id: entryId });
      await food.deleteEntry(entryId);
      await finish();
      await offers.at(-1)?.undo();
      expect(await repo().readEntry(entryId)).toMatchObject({ entry: matched, items: [{ id: 'i1' }] });
    });

    test('a deleted entry: a milder sign found after an urgent one never replaces it', async () => {
      const food = service();
      const entryId = await food.confirm('d1', 0);
      const finishUrgent = startCheck(food, { kind: 'entry', id: entryId });
      let matchMilder = () => {};
      checkText.mockReturnValueOnce(new Promise((resolve) => { matchMilder = () => resolve({ status: 'matched', sign: 'medicalQuestion', escalationId: 'esc-2', card }); }));
      const milder = food.checkSentence({ kind: 'entry', id: entryId }, 'one more thing');
      await food.deleteEntry(entryId);
      await finishUrgent();
      matchMilder();
      await milder;
      await offers.at(-1)?.undo();
      expect(await repo().getEntry(entryId)).toMatchObject(matched);
    });
  });

  test('an override that cannot be recorded leaves the card open, so it can be tapped again', async () => {
    await reviewReady({ warningSign: 'chestPain', escalationId: 'esc-1' });
    const food = service();
    markOverridden.mockRejectedValueOnce(new Error('writeFailed'));
    await expect(food.safetyAction({ kind: 'draft', id: 'd1' }, 'notWhatIMeant')).rejects.toThrow();
    expect(await repo().getDraft('d1')).toMatchObject({ warningSign: 'chestPain', escalationId: 'esc-1' });
    await food.safetyAction({ kind: 'draft', id: 'd1' }, 'notWhatIMeant');
    expect(await repo().getDraft('d1')).toMatchObject({ warningSign: null, escalationId: null });
  });

  test('concurrent checks of one text run once; a failed check leaves it unchecked for the queue', async () => {
    await repo().insertDraft(foodDraft({ state: 'queued', textChecked: false }));
    const food = service();
    await Promise.all([food.ensureChecked('d1'), food.ensureChecked('d1')]);
    expect(checkText).toHaveBeenCalledTimes(1);
    checkText.mockRejectedValueOnce(new Error('unavailable'));
    await food.editText('d1', 'two bowls');
    expect(await repo().getDraft('d1')).toMatchObject({ text: 'two bowls', textChecked: false, revision: 1 });
    checkText.mockRejectedValueOnce(new Error('unavailable'));
    await expect(food.ensureChecked('d1')).rejects.toThrow();
  });
});

describe('queue contract', () => {
  test('a result for the current revision is stored with its items and fragments; a stale one changes nothing', async () => {
    await repo().insertDraft(foodDraft({ state: 'inFlight', revision: 2 }));
    const food = service();
    expect(await food.apply('d1', { type: 'recognized', revision: 1 }, recognized())).toBeNull();
    expect((await repo().readDraft('d1'))?.items).toEqual([]);
    expect(await food.apply('d1', { type: 'recognized', revision: 2 }, recognized({ unresolvedFragments: ['the usual'] }))).toMatchObject({ state: 'reviewReady' });
    const stored = await repo().readDraft('d1');
    expect(stored?.items).toMatchObject([{ name: 'Rice', multiplier: 1, userEdited: false }]);
    expect(stored?.fragments).toMatchObject([{ text: 'the usual' }]);
  });

  test('Retry on a draft that is already queued or being sent changes nothing and wakes the queue', async () => {
    await repo().insertDraft(foodDraft({ state: 'queued', attempts: 1 }));
    await repo().insertDraft(foodDraft({ id: 'd2', state: 'inFlight' }));
    const food = service();
    for (const id of ['d1', 'd2']) {
      const before = await repo().getDraft(id);
      await food.retry(id);
      expect(await repo().getDraft(id)).toEqual(before);
      expect(committed).toHaveBeenLastCalledWith({ ownerId: id, effects: ['wakeQueue'] });
    }
  });

  test('a draft never counts, and a discarded one is no longer pending', async () => {
    await reviewReady();
    const food = service();
    expect(await getDayIntakes({ from: day, to: day }, db)).toMatchObject([{ entryCount: 0, pendingDraftCount: 1, totals: { kcal: { known: 0, unknownCount: 0 } } }]);
    await food.discard('d1');
    expect(await getDayIntakes({ from: day, to: day }, db)).toMatchObject([{ pendingDraftCount: 0 }]);
    await expect(food.readReview({ kind: 'draft', id: 'd1' })).rejects.toMatchObject({ code: 'notFound' });
  });
});

describe('review edits', () => {
  test('each item edit commits on its own and counts one correction', async () => {
    await reviewReady();
    const food = service();
    await food.setMultiplier('i1', 1.5);
    await food.setExactAmount('i1', 180);
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { corrections: 2 }, items: [{ exactAmount: 180, revision: 2, userEdited: true }] });
  });

  test('a double tap on Drop is one correction', async () => {
    await reviewReady();
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }, { id: 'f2', text: 'that' }]);
    const food = service();
    await Promise.all([food.dropFragment('d1', 'f1'), food.dropFragment('d1', 'f1')]);
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { corrections: 1 }, fragments: [{ id: 'f2' }] });
  });

  test('a text edit saved after recognition finished sends the meal again and replaces its items', async () => {
    await reviewReady();
    const food = service();
    await food.editText('d1', 'two bowls of dal');
    expect(await repo().getDraft('d1')).toMatchObject({ state: 'queued', revision: 1, text: 'two bowls of dal', textChecked: true });
    expect(committed).toHaveBeenCalledWith({ ownerId: 'd1', effects: ['wakeQueue'] });
    await food.apply('d1', { type: 'started' });
    await food.apply('d1', { type: 'recognized', revision: 1 }, recognized({ items: [recognizedItem({ name: 'Dal' })] }));
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { state: 'reviewReady' }, items: [{ name: 'Dal' }] });
  });

  test('a late clarification of an item edited since is refused', async () => {
    await reviewReady();
    const food = service();
    const { revision, request } = await food.clarificationRequest('i1', 'it was dal');
    expect(request).toMatchObject({ mode: 'clarification', text: 'it was dal', item: { name: 'Rice', portion: { amount: 200, grams: 200 } } });
    await food.setMultiplier('i1', 2);
    expect(await food.commitClarification('i1', revision, recognized({ items: [recognizedItem({ name: 'Dal' })] }))).toBe(false);
    expect(await food.commitClarification('i1', revision + 1, recognized({ items: [recognizedItem({ name: 'Dal' })] }))).toBe(true);
    expect((await repo().readDraft('d1'))?.items).toMatchObject([{ id: 'i1', name: 'Dal' }]);
  });

  test('clarifying a fragment replaces it with items; a second answer for it is refused', async () => {
    await reviewReady();
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }, { id: 'f2', text: 'that' }]);
    const food = service();
    const owner = { kind: 'draft', id: 'd1' } as const;
    expect(await food.commitAddition(owner, recognized({ items: [recognizedItem({ name: 'Tea' })], unresolvedFragments: ['a bit'] }), 'f1')).toBe(true);
    const stored = await repo().readDraft('d1');
    expect(stored?.items.map((item) => item.name)).toEqual(['Rice', 'Tea']);
    expect(stored?.fragments.map((fragment) => fragment.text)).toEqual(['that', 'a bit']);
    expect(await food.commitAddition(owner, recognized(), 'f1')).toBe(false);
    expect((await repo().readDraft('d1'))?.items).toHaveLength(2);
  });

  test('a new meal time moves the day at 04:00 and the slot, until the owner picks a slot', async () => {
    await reviewReady();
    const food = service();
    const owner = { kind: 'draft', id: 'd1' } as const;
    await food.setMealTime(owner, Date.UTC(2026, 10, 9, 1, 30));
    expect(await repo().getDraft('d1')).toMatchObject({ day: '2026-11-08', mealSlot: 'snack' });
    await food.setSlot(owner, 'dinner');
    await food.setMealTime(owner, Date.UTC(2026, 10, 9, 8));
    expect(await repo().getDraft('d1')).toMatchObject({ day, mealSlot: 'dinner', mealSlotEdited: true });
    await expect(food.setMealTime(owner, noon + 1)).rejects.toMatchObject({ code: 'invalidTime' });
  });
});

describe('confirm, discard and delete', () => {
  test('Confirm is one transaction: the entry counts, the draft is gone and the photo goes with the undo window', async () => {
    photoFiles.add('d1.jpg');
    await reviewReady({ captureType: 'photo', photoRef: 'd1.jpg', corrections: 1 }, [foodItem(), recipeItem()]);
    const entryId = await service().confirm('d1', 3_000);
    expect(await repo().getDraft('d1')).toBeNull();
    expect(await repo().readEntry(entryId)).toMatchObject({ entry: { day, confirmedAt: noon }, items: [{ id: 'i1' }, { id: 'r1' }] });
    expect(await getDayIntakes({ from: day, to: day }, db)).toMatchObject([{ entryCount: 1, pendingDraftCount: 0, totals: { kcal: { known: 450, unknownCount: 0 } } }]);
    expect(metrics).toEqual([{ event_type: 'food_photo_1_correction', duration_ms: 4_200 }]);
    expect([...photoFiles]).toEqual(['d1.jpg']);
    await offers[0].finalize?.();
    expect(photoFiles.size).toBe(0);
  });

  test.each(['photo', 'sentence'] as const)('a %s meal recognized in this launch also records its input time plus its wait', async (captureType) => {
    await repo().insertDraft(foodDraft({ captureType, state: 'inFlight' }));
    const food = service();
    // A stale answer's wait belongs to no meal.
    await food.apply('d1', { type: 'recognized', revision: 9 }, recognized(), 40_000);
    await food.apply('d1', { type: 'recognized', revision: 0 }, recognized(), 6_000);
    await food.confirm('d1', 3_000);
    expect(metrics).toEqual([
      { event_type: `food_${captureType}_0_corrections`, duration_ms: 4_200 },
      { event_type: `capture_to_confirmed_${captureType}`, duration_ms: 10_200 },
    ]);
    // Confirming it again is resumed: no second figure, and only the new input time.
    await offers[0].undo();
    await food.confirm('d1', 500);
    expect(metrics.slice(2)).toEqual([{ event_type: `food_${captureType}_resumed`, duration_ms: 500 }]);
  });

  test('a recognized meal that was left and confirmed later has no capture-to-confirmed time', async () => {
    await repo().insertDraft(foodDraft({ state: 'inFlight' }));
    const food = service();
    await food.apply('d1', { type: 'recognized', revision: 0 }, recognized(), 6_000);
    await food.leaveReview('d1', 800);
    await food.confirm('d1', 0);
    expect(metrics).toEqual([{ event_type: 'food_sentence_resumed', duration_ms: 2_000 }]);
  });

  test('undoing Confirm returns the same draft, and confirming it again counts as resumed', async () => {
    await reviewReady();
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }]);
    const food = service();
    const entryId = await food.confirm('d1', 0);
    await offers[0].undo();
    expect(await repo().readEntry(entryId)).toBeNull();
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { state: 'reviewReady', resumed: true }, items: [{ id: 'i1' }], fragments: [{ text: 'the usual' }] });
    await food.confirm('d1', 0);
    expect(metrics.map((event) => event.event_type)).toEqual(['food_sentence_0_corrections', 'food_sentence_resumed']);
  });

  test('a draft without items, or one still being recognized, cannot be confirmed; a failed metric changes nothing', async () => {
    await reviewReady({}, []);
    await reviewReady({ id: 'd2', state: 'queued' }, []);
    await reviewReady({ id: 'd3' }, [foodItem({ id: 'i3' })]);
    const food = service({ recordMetric: async () => { throw new Error('metrics'); } });
    await expect(food.confirm('d1', 0)).rejects.toMatchObject({ code: 'noItems' });
    await expect(food.confirm('d2', 0)).rejects.toMatchObject({ code: 'invalidState' });
    expect(await repo().readEntry(await food.confirm('d3', 0))).not.toBeNull();
  });

  test('an undone Discard from review keeps its active time and is resumed', async () => {
    await reviewReady({ activeInputMs: 1_000 });
    await service().discard('d1', 20_000);
    await offers[0].undo();
    expect(await repo().getDraft('d1')).toMatchObject({ state: 'reviewReady', activeInputMs: 21_000, resumed: true });
  });

  test('Discard keeps the row for its undo window, then removes draft and photo', async () => {
    photoFiles.add('d1.jpg');
    await reviewReady({ captureType: 'photo', photoRef: 'd1.jpg', state: 'inFlight' });
    const food = service();
    await food.discard('d1');
    expect(committed).toHaveBeenLastCalledWith({ ownerId: 'd1', effects: ['abortRun'] });
    await offers[0].undo();
    expect(await repo().getDraft('d1')).toMatchObject({ state: 'queued', discardPendingAt: null });
    await food.discard('d1');
    await offers[1].finalize?.();
    expect(await repo().getDraft('d1')).toBeNull();
    expect(photoFiles.size).toBe(0);
  });

  test('undoing an entry delete restores every stored row, unreadable ones included', async () => {
    await reviewReady({}, [foodItem(), recipeItem()]);
    const food = service();
    const entryId = await food.confirm('d1', 0);
    await db.run("UPDATE food_item SET assumptions_json = 'broken' WHERE id = 'r1'");
    const before = await repo().readEntry(entryId);
    expect(before).toMatchObject({ skippedCount: 1 });
    await food.deleteEntry(entryId);
    expect(await repo().readEntry(entryId)).toBeNull();
    expect(await db.getAll('SELECT * FROM food_item_source')).toEqual([]);
    await offers.at(-1)?.undo();
    expect(await repo().readEntry(entryId)).toEqual(before);
  });

  test('the last item of an entry stays; delete the entry instead', async () => {
    await reviewReady();
    const food = service();
    await food.confirm('d1', 0);
    await expect(food.removeItem('i1')).rejects.toMatchObject({ code: 'lastItem' });
  });

  test('leaving the review keeps its time and marks it resumed; leaving during recognition does not', async () => {
    await reviewReady();
    await reviewReady({ id: 'd2', state: 'inFlight' }, []);
    const food = service();
    await food.leaveReview('d1', 800);
    await food.leaveReview('d2', 800);
    expect(await repo().getDraft('d1')).toMatchObject({ activeInputMs: 2_000, resumed: true });
    expect(await repo().getDraft('d2')).toMatchObject({ activeInputMs: 1_200, resumed: false });
  });
});

describe('launch recovery', () => {
  test('finishes discards, sends unsent captures, checks text and removes orphan photos, once', async () => {
    photoFiles = new Set(['gone.jpg', 'orphan.jpg', 'kept.jpg']);
    await repo().insertDraft(foodDraft({ id: 'gone', captureType: 'photo', photoRef: 'gone.jpg', state: 'discardPending', discardPendingAt: noon, resumeState: 'queued' }));
    await repo().insertDraft(foodDraft({ id: 'kept', captureType: 'photo', text: null, photoRef: 'kept.jpg', state: 'captured' }));
    await repo().insertDraft(foodDraft({ id: 'text', state: 'queued', textChecked: false }));
    const food = service();
    await Promise.all([food.recover(async () => true), food.recover(async () => true)]);
    expect((await repo().listDrafts()).rows.map(({ id, state, textChecked }) => [id, state, textChecked])).toEqual([['kept', 'queued', true], ['text', 'queued', true]]);
    expect([...photoFiles]).toEqual(['kept.jpg']);
    // Its Send never landed, so its input time must stay out of the medians.
    expect(await repo().getDraft('kept')).toMatchObject({ resumed: true });
    expect(checkText).toHaveBeenCalledTimes(1);
    expect(food.isClear()).toBe(false);
    await food.reset();
    expect(food.isClear()).toBe(true);
  });

  test('a draft an earlier launch left ready for review is resumed; one still being recognized is not', async () => {
    await reviewReady();
    await reviewReady({ id: 'd2', state: 'inFlight' }, []);
    await service().recover(async () => true);
    expect(await repo().getDraft('d1')).toMatchObject({ activeInputMs: 1_200, resumed: true });
    expect(await repo().getDraft('d2')).toMatchObject({ resumed: false });
  });
});

describe('rows that can’t be read are never destroyed by the app (DATA-6)', () => {
  const draftOwner = { kind: 'draft', id: 'd1' } as const;
  const rowsOf = async (...tables: string[]) => Promise.all(tables.map((table) => db.getAll(`SELECT * FROM ${table} ORDER BY id`)));
  /** A review with one readable and one unreadable item, and an unreadable fragment between two readable ones. */
  async function damagedReview() {
    await reviewReady({}, [foodItem(), recipeItem()]);
    await repo().replaceFragments('d1', [{ id: 'f1', text: 'the usual' }, { id: 'f2', text: 'lost' }, { id: 'f3', text: 'that' }]);
    await db.run("UPDATE food_item SET assumptions_json = 'broken' WHERE id = 'r1'");
    await db.run("UPDATE food_fragment SET text = x'00ff' WHERE id = 'f2'");
  }
  const skipped = async (owner: FoodOwner) => (await service().readReview(owner)).skippedCount;

  test('an added item that leaves new unresolved text keeps the unreadable fragment, item and notice', async () => {
    await damagedReview();
    const [before] = await rowsOf('food_fragment');
    expect(await service().commitAddition(draftOwner, recognized({ items: [recognizedItem({ name: 'Tea' })], unresolvedFragments: ['a bit'] }))).toBe(true);
    const [after] = await rowsOf('food_fragment');
    expect(after).toEqual([...before, expect.objectContaining({ draft_id: 'd1', position: 3, text: 'a bit' })]);
    expect(await repo().readDraft('d1')).toMatchObject({ items: [{ id: 'i1' }, { name: 'Tea' }], fragments: [{ id: 'f1' }, { id: 'f3' }, { text: 'a bit' }], skippedCount: 2 });
  });

  test('recognizing the meal again replaces only what could be read', async () => {
    await damagedReview();
    const food = service();
    await food.editText('d1', 'dal');
    await food.apply('d1', { type: 'started' });
    await food.apply('d1', { type: 'recognized', revision: 1 }, recognized({ items: [recognizedItem({ name: 'Dal' })], unresolvedFragments: ['more'] }));
    expect(await repo().readDraft('d1')).toMatchObject({ items: [{ name: 'Dal' }], fragments: [{ text: 'more' }], skippedCount: 2 });
    expect(await db.getAll("SELECT item_id FROM food_item_source WHERE item_id = 'r1'")).toHaveLength(2);
  });

  test('item edits, a swap, a removal and a dropped fragment leave them alone', async () => {
    await damagedReview();
    await repo().updateItem(foodItem({ alternatives: [{ name: 'Dal', source: dal }] }));
    const food = service();
    await food.setMultiplier('i1', 2);
    await food.swapItem('i1', 0, 'Dal');
    await food.setSlot(draftOwner, 'dinner');
    await food.dropFragment('d1', 'f1');
    await food.removeItem('i1');
    expect(await repo().readDraft('d1')).toMatchObject({ items: [], fragments: [{ id: 'f3' }], skippedCount: 2 });
  });

  test('Confirm drops the fragments it named, and keeps the unreadable one with the entry, counted everywhere', async () => {
    await damagedReview();
    const entryId = await service().confirm('d1', 0);
    const owner = { kind: 'entry', id: entryId } as const;
    expect(await repo().readEntry(entryId)).toMatchObject({ items: [{ id: 'i1' }], skippedCount: 2 });
    expect(await skipped(owner)).toBe(2);
    expect(await service().readDay(day, day)).toMatchObject({ skippedCount: 2, intake: { totals: { kcal: { known: 260, unknownCount: 2 } } } });
    expect(await foodExportSection.read(db)).toMatchObject({ records: [{ kind: 'entry' }], skippedCount: 2 });
    expect(await db.getAll("SELECT entry_id, position, name FROM food_item WHERE id = 'f2'")).toEqual([{ entry_id: entryId, position: 1, name: new Uint8Array([0, 255]) }]);
    expect(await rowsOf('food_fragment')).toEqual([[]]);
    // A later edit, and a deletion with its undo, keep it too.
    await service().setMultiplier('i1', 2);
    await service().deleteEntry(entryId);
    expect(await rowsOf('food_item')).toEqual([[]]);
    await offers.at(-1)?.undo();
    expect(await skipped(owner)).toBe(2);
  });

  test('undoing Confirm brings back every item and fragment as stored, and so does doing both again', async () => {
    await damagedReview();
    const food = service();
    const before = await rowsOf('food_item', 'food_fragment');
    for (const round of [0, 1]) {
      await food.confirm('d1', 0);
      await offers[round].undo();
      expect(await rowsOf('food_item', 'food_fragment')).toEqual(before);
      expect(await rowsOf('food_entry')).toEqual([[]]);
    }
    expect(await skipped(draftOwner)).toBe(2);
  });

  test('undoing Discard brings everything back; only a finished Discard deletes it', async () => {
    await damagedReview();
    const food = service();
    const before = await rowsOf('food_item', 'food_fragment');
    await food.discard('d1');
    await offers[0].undo();
    expect(await rowsOf('food_item', 'food_fragment')).toEqual(before);
    await food.discard('d1');
    await offers[1].finalize?.();
    expect(await rowsOf('food_item', 'food_fragment', 'food_draft')).toEqual([[], [], []]);
  });
});

test('Fuel lists every pending draft under today and only its own under an earlier day; Today counts them all', async () => {
  await reviewReady({ id: 'old', day: '2026-11-08', mealTime: noon - 86_400_000 }, []);
  await reviewReady({ id: 'new' }, []);
  const food = service();
  expect((await food.readDay(day, day)).drafts.map(({ id }) => id)).toEqual(['new', 'old']);
  expect((await food.readDay('2026-11-08', day)).drafts.map(({ id }) => id)).toEqual(['old']);
  expect(await food.readToday(day, '2026-11-08')).toMatchObject({ pendingCount: 2, today: { pendingDraftCount: 1 }, yesterday: { pendingDraftCount: 1 }, targets: null });
});

describe('what the owner sees when something is missing or fails', () => {
  test('a photo caption is checked like any food text, and sent with the photo', async () => {
    const food = service();
    const { id } = await food.capturePhoto(photo);
    await food.submitPhoto(id, { caption: ' rice at home ', activeInputMs: 900, consent: true });
    expect(checkText).toHaveBeenCalledWith('rice at home', 'foodText');
    expect(await repo().getDraft(id)).toMatchObject({ state: 'queued', text: 'rice at home', textChecked: true, activeInputMs: 900 });
    // A second Send finds it sent already.
    await expect(food.submitPhoto(id, { caption: 'dal', activeInputMs: 0, consent: true })).rejects.toMatchObject({ code: 'invalidState' });
    expect(await repo().getDraft(id)).toMatchObject({ text: 'rice at home' });
  });

  test('an empty sentence saves nothing', async () => {
    await expect(service().captureSentence({ text: '   ', activeInputMs: 0, consent: true })).rejects.toMatchObject({ code: 'invalidState' });
    expect((await repo().listDrafts()).rows).toEqual([]);
  });

  test('edits of a confirmed entry keep to the entry: its time, slot, items and card', async () => {
    await reviewReady({ warningSign: 'chestPain', escalationId: 'esc-1' }, [foodItem(), recipeItem()]);
    const food = service();
    const id = await food.confirm('d1', 0);
    const owner = { kind: 'entry', id } as const;
    await food.setMealTime(owner, Date.UTC(2026, 10, 9, 3, 59));
    expect(await repo().getEntry(id)).toMatchObject({ day: '2026-11-08', mealSlot: 'snack' });
    await food.setMealTime(owner, Date.UTC(2026, 10, 9, 4));
    expect(await repo().getEntry(id)).toMatchObject({ day, mealSlot: 'breakfast' });
    await food.removeItem('r1');
    await food.safetyAction(owner, 'close');
    expect(markOverridden).not.toHaveBeenCalled();
    expect(await repo().readEntry(id)).toMatchObject({ entry: { warningSign: null, escalationId: null }, items: [{ id: 'i1' }] });
  });

  test('actions on a meal that is gone are refused and write nothing', async () => {
    const food = service();
    const gone = { code: 'notFound' };
    for (const kind of ['draft', 'entry'] as const) {
      await expect(food.readReview({ kind, id: 'x' })).rejects.toMatchObject(gone);
      await expect(food.setSlot({ kind, id: 'x' }, 'lunch')).rejects.toMatchObject(gone);
      expect(await food.commitAddition({ kind, id: 'x' }, recognized())).toBe(false);
      await food.safetyAction({ kind, id: 'x' }, 'notWhatIMeant');
    }
    await expect(food.confirm('x', 0)).rejects.toMatchObject(gone);
    await expect(food.deleteEntry('x')).rejects.toMatchObject(gone);
    await expect(food.setMultiplier('x', 2)).rejects.toMatchObject(gone);
    await expect(food.clarificationRequest('x', 'dal')).rejects.toMatchObject(gone);
    await expect(food.discard('x')).rejects.toMatchObject({ code: 'invalidState' });
    expect(markOverridden).not.toHaveBeenCalled();
    expect(offers).toEqual([]);
    expect(await db.getAll('SELECT id FROM food_item')).toEqual([]);
  });

  test('a late answer for a draft that was sent again or discarded is refused', async () => {
    await reviewReady();
    const food = service();
    await food.editText('d1', 'two bowls');
    expect(await food.commitClarification('i1', 0, recognized())).toBe(false);
    expect(await food.commitAddition({ kind: 'draft', id: 'd1' }, recognized())).toBe(false);
    // Items of the old text can't be edited or confirmed while the new one is being recognized.
    await expect(food.setMultiplier('i1', 2)).rejects.toMatchObject({ code: 'invalidState' });
    await expect(food.confirm('d1', 0)).rejects.toMatchObject({ code: 'invalidState' });
    await food.discard('d1');
    await expect(food.setSlot({ kind: 'draft', id: 'd1' }, 'dinner')).rejects.toMatchObject({ code: 'notFound' });
    expect(await repo().readDraft('d1')).toMatchObject({ items: [{ name: 'Rice', multiplier: 1 }] });
  });

  test('an answer without items adds nothing, and an alternative that is not there changes nothing', async () => {
    await reviewReady();
    const food = service();
    const none = recognized({ items: [] });
    expect(await food.commitClarification('i1', 0, none)).toBe(false);
    expect(await food.commitAddition({ kind: 'draft', id: 'd1' }, none)).toBe(false);
    await expect(food.swapItem('i1', 0, 'Dal')).rejects.toMatchObject({ code: 'invalidState' });
    expect(await repo().readDraft('d1')).toMatchObject({ draft: { corrections: 0 }, items: [{ id: 'i1', revision: 0 }] });
  });

  test('a photo that cannot be removed does not bring the discarded meal back', async () => {
    jest.spyOn(console, 'info').mockImplementation(() => {});
    await reviewReady({ captureType: 'photo', photoRef: 'd1.jpg' });
    const food = service({ photos: {
      takePhoto: jest.fn(), choosePhoto: jest.fn(), store: jest.fn(), readBase64: jest.fn(), uri: jest.fn(), sweep: jest.fn(),
      remove: async () => { throw new Error('busy'); },
    } });
    await food.discard('d1');
    await offers[0].finalize?.();
    expect(await repo().getDraft('d1')).toBeNull();
    jest.restoreAllMocks();
  });

  test('a day keeps the target that applied then, and shows none while a Plan Version is unreadable', async () => {
    await createPlanRepository(db).insertInitial({
      goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2_000, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
      weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
    }, noon - 2 * 86_400_000);
    // 03:59 is still the day before, so that day already has the new target.
    await createPlanStore({ connection: db, now: () => Date.UTC(2026, 10, 9, 3, 59) }).appendVersion('Your edit', { kcalTarget: 1_900, kcalOrigin: 'yourEdit' });
    const food = service();
    const target = async (of: string) => (await food.readDay(of, day)).targets?.kcalTarget;
    expect([await target('2026-11-07'), await target('2026-11-08'), await target(day)]).toEqual([2_000, 1_900, 1_900]);
    await db.run("UPDATE plan_version SET snapshot_json = 'broken' WHERE number = 2");
    expect((await food.readDay(day, day)).targets).toBeNull();
    expect((await food.readToday(day, '2026-11-08')).targets).toBeNull();
  });
});
