import { z } from 'zod';

/** FR-1: a cuisine must work if it is about 10% or more of meals. */
export const requiredCuisineSharePct = 10;

const fdcId = z.number().int().positive();
export const dishesSchema = z.object({
  version: z.literal(1),
  dishes: z.array(z.object({
    name: z.string().min(1),
    cuisine: z.string().min(1),
    brand: z.string().min(1).nullable(),
    /** Rough share of your meals. All dishes together should come to about 100. */
    mealSharePct: z.number().positive().max(100),
    coverage: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('unchecked'), ingredients: z.array(z.string().min(1)).default([]) }).strict(),
      z.object({ kind: z.literal('direct'), fdcId }).strict(),
      /** One ungrounded ingredient leaves the whole Recipe Estimate unknown, so it isn't covered. */
      z.object({ kind: z.literal('recipe'), ingredients: z.array(z.object({ name: z.string().min(1), fdcId: fdcId.nullable() }).strict()).min(1) }).strict(),
      z.object({ kind: z.literal('none') }).strict(),
    ]),
  }).strict()).min(1),
}).strict().superRefine(({ dishes }, context) => {
  const total = dishes.reduce((sum, dish) => sum + dish.mealSharePct, 0);
  if (total < 90 || total > 110) context.addIssue({ code: 'custom', path: ['dishes'], message: `Meal shares come to ${total}%, not about 100%` });
});
export type Dishes = z.infer<typeof dishesSchema>;
type Dish = Dishes['dishes'][number];

export interface CuisineCoverage { cuisine: string; sharePct: number; required: boolean; uncovered: string[] }
export interface CoverageResult { cuisines: CuisineCoverage[]; brands: { name: string; covered: boolean }[]; unchecked: string[]; passed: boolean }

const isCovered = ({ coverage }: Dish): boolean =>
  coverage.kind === 'direct' || (coverage.kind === 'recipe' && coverage.ingredients.every((ingredient) => ingredient.fdcId !== null));

/** Step 0 passes when every dish is checked and each required cuisine has no uncovered dish. */
export function assessCoverage({ dishes }: Dishes): CoverageResult {
  const cuisines = [...Map.groupBy(dishes, (dish) => dish.cuisine.trim().toLowerCase())].map(([cuisine, members]) => {
    const sharePct = members.reduce((sum, dish) => sum + dish.mealSharePct, 0);
    return { cuisine, sharePct, required: sharePct >= requiredCuisineSharePct, uncovered: members.filter((dish) => !isCovered(dish)).map((dish) => dish.name) };
  }).sort((a, b) => b.sharePct - a.sharePct);
  const unchecked = dishes.filter((dish) => dish.coverage.kind === 'unchecked').map((dish) => dish.name);
  return {
    cuisines,
    brands: dishes.filter((dish) => dish.brand !== null).map((dish) => ({ name: `${dish.brand} ${dish.name}`, covered: isCovered(dish) })),
    unchecked,
    passed: unchecked.length === 0 && cuisines.every((cuisine) => !cuisine.required || cuisine.uncovered.length === 0),
  };
}

/** Everything step 0 looks up for the owner to choose from. Branded records only when a brand is named (FR-1). */
export function coverageQueries({ dishes }: Dishes): { query: string; branded: boolean }[] {
  return dishes.flatMap(({ name, brand, coverage }) => coverage.kind !== 'unchecked' ? [] : [
    { query: brand ? `${brand} ${name}` : name, branded: brand !== null },
    ...coverage.ingredients.map((ingredient) => ({ query: ingredient, branded: false })),
  ]);
}
