import {
  nutrientKeys, nutrientsForGrams, recipeNutrients, unknownNutrients,
  type CheckReason, type FdcSnapshot, type ItemGrounding, type Nutrients, type Portion, type RecipeIngredient, type RecognizedItem,
} from '../../../lib/contracts/ai-proxy';
import type { ExtractedItem } from './extract';
import type { SlotMatch } from './match';

const perVolumeAssumption = 'label values are per 100 ml, so 1 ml counts as 1 g';

/** A record's own volume conversion beats the model's guess at the weight. */
function gramsFor(item: ExtractedItem, gramsPerMl: number | null): number | null {
  if (item.unit === 'g') return item.amount ?? item.grams;
  return item.amount !== null && gramsPerMl !== null ? item.amount * gramsPerMl : item.grams;
}

const recipeWeight = (ingredients: readonly RecipeIngredient[]): number => ingredients.reduce((sum, { grams }) => sum + grams, 0);

function ground(item: ExtractedItem, match: SlotMatch, ingredients: RecipeIngredient[]): { grounding: ItemGrounding; grams: number | null; nutrients: Nutrients } {
  const source = match.fit === 'none' ? undefined : match.ranked[0];
  if (source) {
    const grams = gramsFor(item, source.gramsPerMl);
    return { grounding: { kind: 'direct', source }, grams, nutrients: nutrientsForGrams(source.per100g, grams) };
  }
  if (ingredients.length) {
    return {
      grounding: { kind: 'recipe', ingredients },
      grams: gramsFor(item, null) ?? recipeWeight(ingredients),
      nutrients: recipeNutrients(ingredients.map((part) => part.source ? nutrientsForGrams(part.source.per100g, part.grams) : unknownNutrients)),
    };
  }
  return { grounding: { kind: 'unmatched' }, grams: gramsFor(item, null), nutrients: unknownNutrients };
}

/** Steps 4 and 5 of FR-1: every nutrient is arithmetic over matched FDC records. An ungrounded part stays unknown, never 0. */
export function assembleItem(item: ExtractedItem, match: SlotMatch, ingredients: RecipeIngredient[]): RecognizedItem {
  const { grounding, grams, nutrients } = ground(item, match, ingredients);
  const checkReasons: CheckReason[] = [];
  if (item.portionGuessed || grams === null) checkReasons.push('portionGuessed');
  if (grounding.kind === 'direct' && match.fit === 'close') checkReasons.push('matchUncertain');
  if (item.identityUncertain) checkReasons.push('identityUncertain');
  if (grounding.kind === 'recipe') checkReasons.push('recipeEstimate');
  if (nutrientKeys.some((key) => nutrients[key] === null)) checkReasons.push('nutrientsUnknown');

  const perVolume = grounding.kind === 'direct' && grounding.source.dataType === 'Branded' && grounding.source.gramsPerMl !== null;
  const alternatives: FdcSnapshot[] = match.ranked.slice(grounding.kind === 'direct' ? 1 : 0).slice(0, 3);
  const portion: Portion = { text: item.portion, amount: item.amount, unit: item.unit, grams };
  return {
    name: item.name,
    preparation: item.preparation,
    portion,
    assumptions: perVolume ? [...item.assumptions, perVolumeAssumption] : item.assumptions,
    checkReasons,
    grounding,
    nutrients,
    alternatives: alternatives.map((source) => ({ name: source.description, source })),
  };
}
