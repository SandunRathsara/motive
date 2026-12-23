import { unknownNutrients } from '@/lib/contracts/ai-proxy';
import {
  acceptedGrams, captureMetricType, confirmState, effectiveCheckReasons, fromRecognized, guessMealSlot, itemNutrients, itemTotals, mealFields,
  mealTimeFromTaken, portionLabel, remainingKcal, supportsExactAmount, withAlternative, withClarified, withExactAmount, withMultiplier,
} from './food.rules';
import type { FoodItem } from './food.schemas';
import { dal, foodItem, noon, recipeItem, recognizedItem, snapshot, utc } from './food.test-kit';

const hour = 3_600_000;
const ml = (over: Partial<FoodItem['portion']> = {}): FoodItem['portion'] => ({ text: '1 glass', amount: 250, unit: 'ml', grams: null, ...over });
const milk = (density: number | null) => ({ kind: 'direct' as const, source: snapshot({ gramsPerMl: density }) });

describe('meal time (FOOD-8)', () => {
  test.each([
    ['00:00', 'snack'], ['01:30', 'snack'], ['03:59', 'snack'], ['04:00', 'breakfast'], ['10:29', 'breakfast'], ['10:30', 'lunch'],
    ['14:59', 'lunch'], ['15:00', 'snack'], ['16:59', 'snack'], ['17:00', 'dinner'], ['21:59', 'dinner'], ['22:00', 'snack'], ['23:59', 'snack'],
  ])('%s is %s', (time, slot) => {
    expect(guessMealSlot(Date.parse(`2026-11-09T${time}:00Z`), utc)).toBe(slot);
    // The same local time in a zone with a half-hour offset.
    expect(guessMealSlot(Date.parse(`2026-11-09T${time}:00+05:30`), () => 330)).toBe(slot);
  });

  test('a 01:30 meal counts on the previous day', () => {
    const time = Date.parse('2026-11-10T01:30:00Z');
    expect(mealFields(time, utc)).toEqual({ mealTime: time, day: '2026-11-09', mealSlot: 'snack', mealSlotEdited: false });
  });

  test.each([
    { name: 'no taken time', takenAt: null, expected: noon }, { name: '2 h before', takenAt: noon - 2 * hour, expected: noon - 2 * hour },
    { name: 'exactly 24 h before', takenAt: noon - 24 * hour, expected: noon - 24 * hour },
    { name: 'older than 24 h', takenAt: noon - 24 * hour - 1, expected: noon }, { name: 'in the future', takenAt: noon + 1, expected: noon },
  ])('library photo: $name', ({ takenAt, expected }) => { expect(mealTimeFromTaken(noon, takenAt)).toBe(expected); });
});

test('a recognized item starts as the plain estimate, always labels a recipe, and drops the Worker numbers', () => {
  const item = fromRecognized(recognizedItem(), () => 'new');
  expect(item).toEqual(foodItem({ id: 'new', preparation: null, assumptions: [], checkReasons: [] }));
  expect(itemNutrients(item).kcal).toBe(260);
  const recipe = fromRecognized(recognizedItem({ grounding: recipeItem().grounding, checkReasons: ['portionGuessed'] }), () => 'new');
  expect(recipe.checkReasons).toEqual(['portionGuessed', 'recipeEstimate']);
});

describe('accepted grams and nutrients', () => {
  test.each<[string, Partial<FoodItem>, number | null, boolean]>([
    ['the estimate', {}, 200, true],
    ['a multiplier', { multiplier: 1.5 }, 300, true],
    ['an exact weight', { multiplier: 1.5, exactAmount: 180 }, 180, true],
    ['g without portion grams', { portion: { text: '1 bowl', amount: 150, unit: 'g', grams: null }, multiplier: 2 }, 300, true],
    ['nothing measurable', { portion: { text: 'some', amount: null, unit: 'g', grams: null } }, null, true],
    ['ml by the record density', { portion: ml(), grounding: milk(1.2) }, 300, true],
    ['exact ml by the record density', { portion: ml({ grams: 500 }), grounding: milk(1.2), exactAmount: 100 }, 120, true],
    ['exact ml by the estimated portion', { portion: ml({ grams: 500 }), grounding: milk(null), exactAmount: 100 }, 200, true],
    ['ml with no density', { portion: ml(), grounding: milk(null) }, null, false],
    ['exact ml with no density', { portion: ml(), grounding: milk(null), exactAmount: 100 }, null, false],
  ])('%s', (_name, over, grams, exact) => {
    const item = foodItem(over);
    expect(acceptedGrams(item)).toBe(grams);
    expect(supportsExactAmount(item)).toBe(exact);
    expect(itemNutrients(item).kcal).toBe(grams === null ? null : 130 * grams / 100);
  });

  test.each<[string, Partial<FoodItem>, number | null, boolean]>([
    ['the whole recipe', {}, 190, true],
    ['half of it', { multiplier: 0.5 }, 95, true],
    ['an exact weight over the portion amount', { exactAmount: 300 }, 380, true],
    ['over the portion grams', { portion: { text: '1 plate', amount: null, unit: 'g', grams: 75 }, exactAmount: 150 }, 380, true],
    ['over the ingredient grams', { portion: { text: '1 plate', amount: null, unit: 'g', grams: null }, exactAmount: 75 }, 95, true],
    ['over a volume', { portion: ml(), exactAmount: 500 }, 380, true],
    ['with no base', { portion: ml({ amount: null }), exactAmount: 500 }, null, false],
  ])('a recipe scales whole: %s', (_name, over, kcal, exact) => {
    expect(itemNutrients(recipeItem(over)).kcal).toBe(kcal);
    expect(supportsExactAmount(recipeItem(over))).toBe(exact);
  });

  test('unknown stays unknown: a null basis, an ungrounded ingredient and an unmatched item', () => {
    const noProtein = foodItem({ grounding: { kind: 'direct', source: snapshot({ per100g: { kcal: 100, proteinG: null, carbsG: 0, fatG: 1 } }) } });
    expect(itemNutrients(noProtein)).toEqual({ kcal: 200, proteinG: null, carbsG: 0, fatG: 2 });
    const ungrounded = recipeItem({ grounding: { kind: 'recipe', ingredients: [{ name: 'rice', grams: 100, source: snapshot() }, { name: 'spice', grams: 2, source: null }] } });
    expect(itemNutrients(ungrounded)).toEqual(unknownNutrients);
    const unmatched = foodItem({ grounding: { kind: 'unmatched' } });
    expect(itemNutrients(unmatched)).toEqual(unknownNutrients);
    const totals = itemTotals([foodItem(), noProtein, unmatched]);
    expect(totals.kcal).toEqual({ known: 460, unknownCount: 1 });
    expect(totals.proteinG).toEqual({ known: 6, unknownCount: 2 });
    expect(remainingKcal(400, totals)).toBe(-60);
  });
});

describe('edits', () => {
  test('a portion edit accepts the portion and bumps the revision without touching the original', () => {
    const item = foodItem({ exactAmount: 90, checkReasons: ['portionGuessed', 'matchUncertain'] });
    expect(withMultiplier(item, 1.5)).toEqual({ ...item, multiplier: 1.5, exactAmount: null, checkReasons: ['matchUncertain'], userEdited: true, revision: 1 });
    expect(withExactAmount(item, 120)).toMatchObject({ exactAmount: 120, checkReasons: ['matchUncertain'], userEdited: true, revision: 1 });
    expect(withExactAmount(withMultiplier(item, 1.5), null)).toMatchObject({ multiplier: 1.5, exactAmount: null, revision: 2 });
    expect(item).toMatchObject({ exactAmount: 90, revision: 0, userEdited: false });
  });

  test('a swap keeps the accepted portion, is reversible, and clears the identity doubts', () => {
    const item = foodItem({
      multiplier: 1.5, checkReasons: ['portionGuessed', 'matchUncertain', 'identityUncertain'],
      alternatives: [{ name: 'Barley', source: snapshot({ fdcId: 9 }) }, { name: 'Dal', source: dal }],
    });
    const swapped = withAlternative(item, 1);
    expect(swapped).toMatchObject({ name: 'Dal', multiplier: 1.5, grounding: { kind: 'direct', source: dal }, checkReasons: ['portionGuessed'], userEdited: true, revision: 1 });
    expect(swapped?.alternatives).toEqual([item.alternatives[0], { name: 'Rice', source: snapshot() }]);
    expect(swapped && itemNutrients(swapped).kcal).toBe(360);
    expect(swapped && withAlternative(swapped, 1)).toMatchObject({ name: 'Rice', grounding: item.grounding, alternatives: item.alternatives });
    expect(withAlternative(item, 2)).toBeNull();
  });

  test('swapping a recipe for a direct match uses the alternative up', () => {
    const swapped = withAlternative(recipeItem({ alternatives: [{ name: 'Dal', source: dal }] }), 0);
    expect(swapped).toMatchObject({ grounding: { kind: 'direct', source: dal }, alternatives: [], checkReasons: [] });
    // The ingredients were the only weight this portion had, so the swap keeps it.
    const poured = recipeItem({ portion: ml(), alternatives: [{ name: 'Dal', source: dal }] });
    const weight = poured.grounding.kind === 'recipe' ? poured.grounding.ingredients.reduce((sum, { grams }) => sum + grams, 0) : 0;
    const direct = withAlternative(poured, 0);
    expect(direct && acceptedGrams(direct)).toBe(weight);
  });

  test('a clarification replaces everything but the id', () => {
    const next = withClarified(foodItem({ id: 'keep', multiplier: 2, revision: 4 }), recognizedItem({ name: 'Brown rice', checkReasons: ['matchUncertain'] }));
    expect(next).toEqual(foodItem({ id: 'keep', name: 'Brown rice', preparation: null, assumptions: [], checkReasons: ['matchUncertain'], userEdited: true, revision: 5 }));
  });

  test('nutrients unknown follows the item as it is now', () => {
    expect(effectiveCheckReasons(foodItem({ checkReasons: ['nutrientsUnknown', 'portionGuessed'] }))).toEqual(['portionGuessed']);
    expect(effectiveCheckReasons(foodItem({ checkReasons: [], grounding: { kind: 'unmatched' } }))).toEqual(['nutrientsUnknown']);
    // Unknown carbs or fat alone doesn't raise the badge.
    expect(effectiveCheckReasons(foodItem({ checkReasons: [], grounding: { kind: 'direct', source: snapshot({ per100g: { kcal: 1, proteinG: 1, carbsG: null, fatG: null } }) } }))).toEqual([]);
  });
});

test.each<[Partial<FoodItem>, string]>([
  [{}, '1 bowl'], [{ multiplier: 0.5 }, '½ × 1 bowl'], [{ multiplier: 0.75 }, '¾ × 1 bowl'], [{ multiplier: 1.5 }, '1½ × 1 bowl'],
  [{ multiplier: 2.25 }, '2¼ × 1 bowl'], [{ multiplier: 2 }, '2 × 1 bowl'], [{ multiplier: 1.2 }, '1.2 × 1 bowl'],
  [{ multiplier: 2, exactAmount: 180 }, '180 g'], [{ portion: ml(), exactAmount: 330.5 }, '330.5 ml'],
])('portion %j reads "%s"', (over, text) => { expect(portionLabel(foodItem(over))).toBe(text); });

test.each([
  { itemCount: 2, fragmentCount: 0, label: 'Confirm', enabled: true }, { itemCount: 1, fragmentCount: 1, label: 'Confirm without 1 item', enabled: true },
  { itemCount: 1, fragmentCount: 2, label: 'Confirm without 2 items', enabled: true }, { itemCount: 0, fragmentCount: 2, label: 'Confirm', enabled: false },
])('confirm with $itemCount items and $fragmentCount fragments', ({ itemCount, fragmentCount, label, enabled }) => {
  const state = confirmState({ itemCount, fragmentCount });
  expect(state).toMatchObject({ label, enabled });
  expect(state.hint === null).toBe(enabled);
});

test.each([
  ['photo', 0, false, 'food_photo_0_corrections'], ['photo', 1, false, 'food_photo_1_correction'], ['sentence', 2, false, 'food_sentence_2_plus_corrections'],
  ['sentence', 7, false, 'food_sentence_2_plus_corrections'], ['photo', 3, true, 'food_photo_resumed'],
] as const)('%s with %i corrections, resumed %s, is %s', (captureType, corrections, resumed, type) => {
  expect(captureMetricType({ captureType, corrections, resumed })).toBe(type);
});
