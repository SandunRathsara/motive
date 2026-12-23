import type { MetricEventType } from '@/features/metrics';
import {
  checkReasons, nutrientsForGrams, recipeNutrients, scaleNutrients, sumNutrients, unknownNutrients,
  type CheckReason, type ItemGrounding, type Nutrients, type NutrientTotals, type RecognizedItem,
} from '@/lib/contracts/ai-proxy';
import type { MealSlot } from '@/lib/contracts/day-intake';
import { dayKey, deviceOffset, type OffsetAt } from '@/lib/utils/time';
import type { CaptureType, FoodItem } from './food.schemas';

const dayMinutes = 24 * 60;
const at = (hours: number, minutes = 0) => hours * 60 + minutes;

/** FOOD-8. Before 04:00 it is still the previous day's late night, so a snack and not an early breakfast. */
export function guessMealSlot(mealTime: number, offsetAt: OffsetAt = deviceOffset): MealSlot {
  const minutes = Math.floor(mealTime / 60_000) + offsetAt(mealTime);
  const local = ((minutes % dayMinutes) + dayMinutes) % dayMinutes;
  if (local >= at(4) && local < at(10, 30)) return 'breakfast';
  if (local >= at(10, 30) && local < at(15)) return 'lunch';
  if (local >= at(17) && local < at(22)) return 'dinner';
  return 'snack';
}

/** A library photo's taken time counts only within the 24 h before capture; a future one is a wrong clock. */
export function mealTimeFromTaken(capturedAt: number, takenAt: number | null): number {
  if (takenAt === null) return capturedAt;
  const age = capturedAt - takenAt;
  return age >= 0 && age <= 24 * 3_600_000 ? takenAt : capturedAt;
}

export function mealFields(mealTime: number, offsetAt: OffsetAt = deviceOffset) {
  return { mealTime, day: dayKey(mealTime, offsetAt), mealSlot: guessMealSlot(mealTime, offsetAt), mealSlotEdited: false };
}

const without = (reasons: readonly CheckReason[], removed: readonly CheckReason[]) => reasons.filter((reason) => !removed.includes(reason));

/** The Worker's own `nutrients` are ignored: numbers always derive from the stored snapshots. */
export function fromRecognized(item: RecognizedItem, newId: () => string): FoodItem {
  return {
    id: newId(), name: item.name, preparation: item.preparation, portion: item.portion, multiplier: 1, exactAmount: null,
    grounding: item.grounding, assumptions: item.assumptions,
    checkReasons: item.grounding.kind === 'recipe' ? [...without(item.checkReasons, ['recipeEstimate']), 'recipeEstimate'] : item.checkReasons,
    alternatives: item.alternatives, userEdited: false, revision: 0,
  };
}

/** Grams per ml: the FDC record's own conversion first, then the one implied by the estimated portion. */
function gramsPerMl({ portion, grounding }: FoodItem): number | null {
  if (grounding.kind === 'direct' && grounding.source.gramsPerMl !== null) return grounding.source.gramsPerMl;
  return portion.unit === 'ml' && portion.amount !== null && portion.grams !== null ? portion.grams / portion.amount : null;
}

/** Grams of the estimate itself, before the multiplier. */
function estimatedGrams(item: FoodItem): number | null {
  const { amount, unit, grams } = item.portion;
  if (grams !== null || amount === null) return grams;
  if (unit === 'g') return amount;
  const density = gramsPerMl(item);
  return density === null ? null : amount * density;
}

type RecipeGrounding = Extract<ItemGrounding, { kind: 'recipe' }>;

/** The whole recipe expressed in `portion.unit`; null when an exact amount can't be compared with it. */
function recipeBase({ portion }: FoodItem, recipe: RecipeGrounding): number | null {
  if (portion.amount !== null) return portion.amount;
  if (portion.unit === 'ml') return null;
  return portion.grams ?? recipe.ingredients.reduce((sum, ingredient) => sum + ingredient.grams, 0);
}

function recipeFactor(item: FoodItem, recipe: RecipeGrounding): number | null {
  if (item.exactAmount === null) return item.multiplier;
  const base = recipeBase(item, recipe);
  return base === null ? null : item.exactAmount / base;
}

/** Grams the owner accepted. Null when the amount can't be turned into grams. */
export function acceptedGrams(item: FoodItem): number | null {
  const { grounding, portion, exactAmount } = item;
  if (exactAmount !== null && portion.unit === 'g') return exactAmount;
  if (grounding.kind === 'recipe') {
    const base = portion.grams ?? (portion.unit === 'g' ? recipeBase(item, grounding) : null);
    const factor = recipeFactor(item, grounding);
    return base === null || factor === null ? null : base * factor;
  }
  if (exactAmount !== null) {
    const density = gramsPerMl(item);
    return density === null ? null : exactAmount * density;
  }
  const estimate = estimatedGrams(item);
  return estimate === null ? null : estimate * item.multiplier;
}

/** Whether a weighed amount can drive this item's numbers. */
export function supportsExactAmount(item: FoodItem): boolean {
  if (item.grounding.kind === 'recipe') return recipeBase(item, item.grounding) !== null;
  return item.portion.unit === 'g' || gramsPerMl(item) !== null;
}

/** Unrounded; rounding happens only at display (FOOD-4). */
export function itemNutrients(item: FoodItem): Nutrients {
  const { grounding } = item;
  if (grounding.kind === 'direct') return nutrientsForGrams(grounding.source.per100g, acceptedGrams(item));
  if (grounding.kind === 'unmatched') return unknownNutrients;
  const factor = recipeFactor(item, grounding);
  if (factor === null) return unknownNutrients;
  return scaleNutrients(recipeNutrients(grounding.ingredients.map(({ source, grams }) =>
    source ? nutrientsForGrams(source.per100g, grams) : unknownNutrients)), factor);
}

const edited = (item: FoodItem, change: Partial<FoodItem>): FoodItem => ({ ...item, ...change, userEdited: true, revision: item.revision + 1 });

export function withMultiplier(item: FoodItem, multiplier: number): FoodItem {
  return edited(item, { multiplier, exactAmount: null, checkReasons: without(item.checkReasons, ['portionGuessed']) });
}

/** Null returns to the multiplier. Clearing alone accepts nothing, so it leaves the reasons as they are. */
export function withExactAmount(item: FoodItem, amount: number | null): FoodItem {
  return edited(item, amount === null ? { exactAmount: null }
    : { exactAmount: amount, checkReasons: without(item.checkReasons, ['portionGuessed']) });
}

/** Offline identity swap (FOOD-5): the accepted portion stays, and a replaced direct match stays available. */
export function withAlternative(item: FoodItem, index: number): FoodItem | null {
  const chosen = item.alternatives[index];
  if (!chosen) return null;
  const { grounding, portion } = item;
  return edited(item, {
    name: chosen.name,
    // A recipe can know its weight only through its ingredients, which this swap drops.
    portion: grounding.kind === 'recipe' && portion.grams === null
      ? { ...portion, grams: (portion.unit === 'g' ? portion.amount : null) ?? grounding.ingredients.reduce((sum, { grams }) => sum + grams, 0) } : portion,
    grounding: { kind: 'direct', source: chosen.source },
    alternatives: grounding.kind === 'direct'
      ? item.alternatives.map((alternative, position) => position === index ? { name: item.name, source: grounding.source } : alternative)
      : item.alternatives.filter((_, position) => position !== index),
    checkReasons: without(item.checkReasons, ['matchUncertain', 'identityUncertain', 'recipeEstimate', 'nutrientsUnknown']),
  });
}

/** A clarification replaces everything but the item's identity in the list. */
export function withClarified(item: FoodItem, recognized: RecognizedItem): FoodItem {
  return edited({ ...fromRecognized(recognized, () => item.id), revision: item.revision }, {});
}

/** `nutrientsUnknown` follows the item as it is now, because a swap or an exact amount can change it. */
export function effectiveCheckReasons(item: FoodItem): CheckReason[] {
  const { kcal, proteinG } = itemNutrients(item);
  return checkReasons.filter((reason) => reason === 'nutrientsUnknown' ? kcal === null || proteinG === null : item.checkReasons.includes(reason));
}
export const checkReasonText: Record<CheckReason, string> = {
  portionGuessed: 'portion guessed', matchUncertain: 'match uncertain', identityUncertain: 'identity uncertain',
  recipeEstimate: 'estimated from a typical recipe', nutrientsUnknown: 'nutrients unknown',
};

export const itemTotals = (items: readonly FoodItem[]): NutrientTotals => sumNutrients(items.map(itemNutrients));
/** Negative over target. With unknown items the known kcal is a lower bound, so this is an upper bound. */
export const remainingKcal = (target: number, totals: NutrientTotals): number => target - totals.kcal.known;

const glyphs = new Map([[0.25, '¼'], [0.5, '½'], [0.75, '¾']]);
const plain = (value: number) => String(Math.round(value * 100) / 100);
function multiplierText(multiplier: number): string {
  const whole = Math.floor(multiplier);
  const glyph = glyphs.get(multiplier - whole);
  return glyph ? `${whole || ''}${glyph}` : plain(multiplier);
}
/** "1 bowl", "1½ × 1 bowl", or "180 g" for an exact amount. */
export function portionLabel({ portion, multiplier, exactAmount }: FoodItem): string {
  if (exactAmount !== null) return `${plain(exactAmount)} ${portion.unit}`;
  return multiplier === 1 ? portion.text : `${multiplierText(multiplier)} × ${portion.text}`;
}

/** Check badges never reach this: only an empty draft blocks Confirm (FOOD-6, FOOD-7). */
export function confirmState({ itemCount, fragmentCount }: { itemCount: number; fragmentCount: number }): { label: string; enabled: boolean; hint: string | null } {
  if (itemCount === 0) return { label: 'Confirm', enabled: false, hint: 'Add at least one item to confirm this meal.' };
  const label = fragmentCount === 0 ? 'Confirm' : `Confirm without ${fragmentCount} ${fragmentCount === 1 ? 'item' : 'items'}`;
  return { label, enabled: true, hint: null };
}

/** The correction count and "left and resumed" live in the event type (DATA-8). */
export function captureMetricType({ captureType, corrections, resumed }: { captureType: CaptureType; corrections: number; resumed: boolean }): MetricEventType {
  if (resumed) return `food_${captureType}_resumed` as const;
  if (corrections === 0) return `food_${captureType}_0_corrections` as const;
  return corrections === 1 ? `food_${captureType}_1_correction` as const : `food_${captureType}_2_plus_corrections` as const;
}
