import type { EscalationCardViewModel } from '@/features/safety';
import { sumNutrients, unknownNutrients } from '@/lib/contracts/ai-proxy';
import type { DayIntake } from '@/lib/contracts/day-intake';
import { foodDraft, foodEntry, foodItem, recipeItem } from './food.test-kit';
import { addRunKey, draftProgress, foodErrorText, fuelDayContent, intakeView, itemRunErrorText, itemView, mealTimeView, reviewContent, todayIntakeContent } from './food.view-models';
import { FoodError } from './food.errors';
import type { ItemRunState } from './services/item-runs';

const targets = { kcalTarget: 2_250, proteinFloorG: 144 };
const totals = (...parts: { kcal: number | null; proteinG: number | null }[]) => sumNutrients(parts.map((part) => ({ ...unknownNutrients, carbsG: 0, fatG: 0, ...part })));
const card: EscalationCardViewModel = { sign: 'chestPain', tier: 'urgent', text: 'Get help now.', actions: [] };
const cardFor = () => card;
const context = { online: true, consent: true, now: Date.now(), runs: new Map(), cardFor };
const review = (over: Parameters<typeof foodDraft>[0] = {}, items = [foodItem()], fragments: { id: string; text: string }[] = []) =>
  ({ kind: 'draft' as const, photoUri: null, draft: foodDraft(over), items, fragments, skippedCount: 0 });

describe('unknown is never zero (FOOD-4)', () => {
  test('an item without nutrients reads "—" and says so to VoiceOver', () => {
    const view = itemView(foodItem({ grounding: { kind: 'unmatched' } }), { removable: true });
    expect(view).toMatchObject({ kcalText: '—', proteinText: '—', checkReasons: ['portion guessed', 'nutrients unknown'] });
    expect(view.accessibilityLabel).toContain('kcal unknown');
  });
  test('a weighed item shows its amount once', () => {
    expect(itemView(foodItem({ exactAmount: 180 }), { removable: true })).toMatchObject({ portionText: '180 g', amountText: null, multiplier: null, exactText: '180' });
  });
  test('totals become a lower bound with a count, for unknown and for unreadable items', () => {
    const data = { ...review({}, [foodItem(), foodItem({ id: 'i2', grounding: { kind: 'unmatched' } })]), skippedCount: 1 };
    expect(reviewContent(data, context)).toMatchObject({
      totals: { kcalText: '≥ 260 kcal', proteinText: '≥ 6 g', unknownText: '2 items unknown' }, skippedText: '1 row couldn’t be read and was skipped.',
    });
  });
});

describe('intake against the plan', () => {
  test('the protein floor counts down, and kcal is a target to land near', () => {
    expect(intakeView(totals({ kcal: 1_240, proteinG: 86 }), 2, targets)).toMatchObject({
      proteinText: '86 g', proteinDetail: 'of 144 g floor · 58 g to go', kcalText: '1,240 kcal', kcalDetail: 'of 2,250 kcal · 1,010 kcal left', unknownText: null,
    });
  });
  test('over target is a neutral number, and a reached floor says so', () => {
    expect(intakeView(totals({ kcal: 2_370, proteinG: 150 }), 3, targets)).toMatchObject({
      proteinDetail: 'of 144 g floor · floor reached', kcalDetail: 'of 2,250 kcal · 120 kcal over', kcalProgress: 1, proteinProgress: 1,
    });
  });
  test('with unknown items what is left is an upper bound', () => {
    expect(intakeView(totals({ kcal: 1_000, proteinG: 40 }, { kcal: null, proteinG: null }), 1, targets)).toMatchObject({
      kcalText: '≥ 1,000 kcal', kcalDetail: 'of 2,250 kcal · up to 1,250 kcal left', proteinDetail: 'of 144 g floor · up to 104 g to go', unknownText: '1 item unknown',
    });
  });
  test('nothing logged is "—", never 0; without a plan only the intake shows', () => {
    expect(intakeView(totals(), 0, targets)).toMatchObject({ kcalText: '—', proteinText: '—', kcalDetail: 'of 2,250 kcal' });
    expect(intakeView(totals({ kcal: 500, proteinG: 20 }), 1, null)).toMatchObject({ kcalText: '500 kcal', kcalDetail: '', kcalProgress: 0 });
  });
});

describe('draft progress (FOOD-2, FOOD-7)', () => {
  test.each([
    [{ state: 'captured' }, true, 'waiting', 'retry'],
    [{ state: 'queued' }, true, 'processing', null],
    [{ state: 'queued' }, false, 'failed', 'retry'],
    [{ state: 'inFlight' }, true, 'processing', null],
    [{ state: 'couldntProcess', errorCode: 'timeout' }, true, 'failed', 'retry'],
    [{ state: 'awaitingConsent' }, true, 'consent', 'enableRecognition'],
    [{ state: 'nothingRecognized' }, true, 'nothingRecognized', 'describe'],
  ] as const)('%j online=%s is %s', (over, online, kind, action) => {
    expect(draftProgress(foodDraft(over), online)).toMatchObject({ kind, action });
  });
  test('a draft ready for review has no progress and can be confirmed; one in progress cannot', () => {
    expect(reviewContent(review(), context)).toMatchObject({ progress: null, confirm: { label: 'Confirm', enabled: true }, canEditText: false });
    expect(reviewContent(review({ state: 'queued' }, []), context)).toMatchObject({ confirm: null, canEditText: true });
  });
});

test('fragments change the Confirm label, and an empty draft cannot be confirmed', () => {
  expect(reviewContent(review({}, [foodItem()], [{ id: 'f1', text: 'the usual' }]), context).confirm).toMatchObject({ label: 'Confirm without 1 item', enabled: true });
  expect(reviewContent(review({}, []), context).confirm).toMatchObject({ enabled: false });
});

test('sentence fields say why they are blocked; runs show their own errors', () => {
  const owner = { kind: 'draft', id: 'd1' } as const;
  expect(reviewContent(review(), { ...context, online: false }).sentenceBlockedText).toContain('connection');
  expect(reviewContent(review(), { ...context, consent: false }).sentenceBlockedText).toContain('recognition');
  const runs = new Map<string, ItemRunState>([['i1', { busy: true, error: null }], [addRunKey(owner), { busy: false, error: 'nothingRecognized' }]]);
  expect(reviewContent(review(), { ...context, runs })).toMatchObject({ items: [{ busy: true }], adding: { errorText: 'Couldn’t recognize that. Try other words.' }, sentenceBlockedText: null });
});

test('the open Warning Sign card is shown on the draft, its row and a confirmed entry', () => {
  expect(reviewContent(review({ warningSign: 'chestPain' }), context).safetyCard).toBe(card);
  expect(reviewContent({ kind: 'entry', entry: foodEntry({ warningSign: 'chestPain' }), items: [foodItem()], skippedCount: 0 }, context)).toMatchObject({ safetyCard: card, confirm: null, photoUri: null });
});

test('an after-midnight meal says which day it counts on', () => {
  const at = new Date(2026, 10, 10, 1, 30).getTime();
  expect(mealTimeView({ mealTime: at, day: '2026-11-09', mealSlot: 'snack' }, at + 1)).toMatchObject({ timeText: '01:30', canGoLater: false, countsOnText: expect.stringContaining('Counts on') });
  const lunch = new Date(2026, 10, 9, 13, 5).getTime();
  expect(mealTimeView({ mealTime: lunch, day: '2026-11-09', mealSlot: 'lunch' }, at)).toMatchObject({ timeText: '13:05', countsOnText: null });
});

const intake = (over: Partial<DayIntake> = {}): DayIntake => ({ day: '2026-11-09', entryCount: 0, pendingDraftCount: 0, totals: totals(), ...over });
test('Fuel puts drafts first and groups entries by Meal Slot', () => {
  const content = fuelDayContent({
    day: '2026-11-09', drafts: [foodDraft({ state: 'awaitingConsent' })], targets, skippedCount: 0,
    entries: [{ entry: foodEntry(), items: [foodItem(), recipeItem()], skippedCount: 0 }, { entry: foodEntry({ id: 'e2', mealSlot: 'snack' }), items: [foodItem({ grounding: { kind: 'unmatched' } })], skippedCount: 0 }],
    intake: intake({ entryCount: 2, pendingDraftCount: 1 }),
  }, { today: '2026-11-09', online: true, cardFor });
  expect(content).toMatchObject({ title: 'Today', isToday: true, previousDay: '2026-11-08', nextDay: null, pendingText: '1 meal to review. It isn’t counted yet.' });
  expect(content.drafts).toMatchObject([{ action: 'enableRecognition', title: 'a bowl of rice' }]);
  expect(content.sections.map(({ slot, kcalText }) => [slot, kcalText])).toEqual([['lunch', '450 kcal'], ['snack', '—']]);
  expect(content.sections[0].entries).toMatchObject([{ title: 'Rice, Dal rice', itemsText: '2 items', kcalText: '450 kcal' }]);
});

test('an empty new day shows yesterday; pending meals are counted across days', () => {
  const yesterday = intake({ day: '2026-11-08', entryCount: 3, totals: totals({ kcal: 2_140, proteinG: 132 }) });
  expect(todayIntakeContent({ today: intake(), yesterday, pendingCount: 0, targets })).toMatchObject({ empty: true, yesterdayText: 'Yesterday: 2,140 kcal · 132 g protein', yesterdayDay: '2026-11-08', reviewText: null });
  // FOOD-2: a day with a pending draft is flagged, never shown as complete.
  expect(todayIntakeContent({ today: intake(), yesterday: { ...yesterday, pendingDraftCount: 1 }, pendingCount: 1, targets }).yesterdayText)
    .toBe('Yesterday: 2,140 kcal · 132 g protein · 1 meal to review');
  expect(todayIntakeContent({ today: intake({ pendingDraftCount: 1 }), yesterday: intake(), pendingCount: 2, targets })).toMatchObject({
    empty: false, reviewText: '2 meals to review', todayPendingText: expect.stringContaining('pending review'), yesterdayText: 'No food was logged yesterday.',
  });
});

test('errors are plain, and unknown ones claim nothing was saved', () => {
  expect(foodErrorText(null)).toBeNull();
  expect(foodErrorText(new FoodError('lastItem'))).toContain('Delete the entry');
  expect(foodErrorText({ code: 'dialFailed' })).toBe('Couldn’t start the call. Dial the number in the Phone app.');
  expect(foodErrorText(new Error('/private/path'))).toBe('Not saved. Nothing was changed. Try again.');
});

test('every error the food feature raises has its own plain reason, without its code', () => {
  const codes = ['cameraDenied', 'cameraUnavailable', 'photoFailed', 'recordWritesBlocked', 'invalidTime', 'noItems', 'notFound', 'readFailed'] as const;
  const texts = codes.map((code) => foodErrorText(new FoodError(code)));
  expect(new Set(texts).size).toBe(codes.length);
  for (const text of texts) expect(text).not.toMatch(/Not saved\. Nothing was changed/);
  // A failed read must not claim that something wasn’t saved.
  expect(foodErrorText(new FoodError('invalidRows'))).toBe('Couldn’t read your food log. Your record hasn’t been changed.');
});

test('a failed sentence says why; one the owner stopped says nothing', () => {
  expect(itemRunErrorText('cancelled')).toBeNull();
  expect(itemRunErrorText('stale')).toContain('changed while it was being recognized');
  expect(itemRunErrorText('notSaved')).toContain('Not saved');
  expect(itemRunErrorText('capReached')).toContain('limit is reached');
  // Sentences are never queued, so none of these may promise an automatic retry (FOOD-7 covers drafts only).
  for (const error of ['offline', 'timeout', 'upstream', 'refusal', 'invalidOutput', 'consentRequired'] as const) {
    expect(itemRunErrorText(error)).toBeTruthy();
    expect(itemRunErrorText(error)).not.toMatch(/by itself/);
  }
});

test('Fuel names the day of a draft from another day, and plural counts read right', () => {
  const content = fuelDayContent({
    day: '2026-11-09', targets: null, skippedCount: 2, entries: [], intake: intake({ pendingDraftCount: 2 }),
    drafts: [
      foodDraft({ id: 'old', day: '2026-11-08', mealTime: new Date(2026, 10, 8, 19, 40).getTime(), captureType: 'photo', text: null, state: 'couldntProcess', errorCode: 'timeout' }),
      foodDraft({ mealTime: new Date(2026, 10, 9, 8, 5).getTime(), describedText: 'rice and dal' }),
    ],
  }, { today: '2026-11-09', online: false, cardFor });
  expect(content).toMatchObject({ pendingText: '2 meals to review. They aren’t counted yet.', skippedText: '2 rows couldn’t be read and were skipped.' });
  expect(content.drafts).toMatchObject([
    { title: 'Photo meal', timeText: 'Yesterday · 19:40', action: 'retry', detail: expect.stringContaining('You’re offline') },
    { title: 'rice and dal', timeText: '08:05', statusText: 'Ready to review', action: null, detail: null },
  ]);
});

test('an entry whose items cannot be read is unknown, in its row, its slot and to VoiceOver', () => {
  const content = fuelDayContent({
    day: '2026-11-08', targets: null, skippedCount: 1, drafts: [], intake: intake({ day: '2026-11-08', entryCount: 1, totals: totals({ kcal: null, proteinG: null }) }),
    entries: [{ entry: foodEntry({ day: '2026-11-08' }), items: [], skippedCount: 1 }],
  }, { today: '2026-11-09', online: true, cardFor });
  expect(content).toMatchObject({ title: 'Yesterday', nextDay: '2026-11-09', intake: { kcalText: '—', unknownText: '1 item unknown' } });
  expect(content.sections).toMatchObject([{ kcalText: '—', entries: [{ title: 'a bowl of rice', kcalText: '—', proteinText: '—', accessibilityLabel: expect.stringContaining('nutrients unknown') }] }]);
});

test('amounts follow the accepted portion: ml stay ml, and a recipe lists what has no nutrients', () => {
  const milk = foodItem({ portion: { text: '1 glass', amount: 200, unit: 'ml', grams: 206 }, multiplier: 1.5 });
  expect(itemView(milk, { removable: true })).toMatchObject({ portionText: '1½ × 1 glass', amountText: '300 ml', exactUnit: 'ml', exactAvailable: true });
  const recipe = recipeItem({ grounding: { kind: 'recipe', ingredients: [{ name: 'rice', grams: 100, source: null }] } });
  expect(itemView(recipe, { removable: true })).toMatchObject({ recipeLines: ['rice · 100 g · nutrients unknown'], kcalText: '—' });
});
