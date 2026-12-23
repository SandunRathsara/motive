import { z } from 'zod';

/** `null` is unknown and must display as "—"; it is never coerced to 0 (FOOD-4). */
export const nutrientsSchema = z.object({
  kcal: z.number().nonnegative().nullable(),
  proteinG: z.number().nonnegative().nullable(),
  carbsG: z.number().nonnegative().nullable(),
  fatG: z.number().nonnegative().nullable(),
}).strict();
export type Nutrients = z.infer<typeof nutrientsSchema>;
export const nutrientKeys = ['kcal', 'proteinG', 'carbsG', 'fatG'] as const;
export type NutrientKey = typeof nutrientKeys[number];

export const unknownNutrients: Nutrients = { kcal: null, proteinG: null, carbsG: null, fatG: null };

const mapNutrients = (value: (key: NutrientKey) => number | null): Nutrients =>
  ({ kcal: value('kcal'), proteinG: value('proteinG'), carbsG: value('carbsG'), fatG: value('fatG') });

/** Nutrients of `grams` of a record stated per 100 g. Unknown grams or an unknown basis stay unknown. No rounding. */
export function nutrientsForGrams(per100g: Nutrients, grams: number | null): Nutrients {
  return mapNutrients((key) => {
    const basis = per100g[key];
    return basis === null || grams === null ? null : basis * grams / 100;
  });
}

export function scaleNutrients(nutrients: Nutrients, multiplier: number): Nutrients {
  return mapNutrients((key) => {
    const value = nutrients[key];
    return value === null ? null : value * multiplier;
  });
}

/** `known` sums only known parts; when `unknownCount` > 0 the total is a lower bound ("≥ 42 g · 1 item unknown"). */
export interface PartialTotal { known: number; unknownCount: number }
export type NutrientTotals = Record<NutrientKey, PartialTotal>;

export function sumNutrients(parts: readonly Nutrients[]): NutrientTotals {
  const total = (key: NutrientKey): PartialTotal => parts.reduce<PartialTotal>((sum, part) => {
    const value = part[key];
    return value === null ? { ...sum, unknownCount: sum.unknownCount + 1 } : { ...sum, known: sum.known + value };
  }, { known: 0, unknownCount: 0 });
  return { kcal: total('kcal'), proteinG: total('proteinG'), carbsG: total('carbsG'), fatG: total('fatG') };
}

/** A Recipe Estimate is one item: any unknown ingredient makes that nutrient unknown for the whole item. */
export function recipeNutrients(ingredients: readonly Nutrients[]): Nutrients {
  if (!ingredients.length) return unknownNutrients;
  const totals = sumNutrients(ingredients);
  return mapNutrients((key) => totals[key].unknownCount ? null : totals[key].known);
}
