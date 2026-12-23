import path from 'node:path';
import { z } from 'zod';
import { fdcDataTypes, nutrientsForGrams, nutrientsSchema, recipeNutrients, type Nutrients } from '../contract';
import { readJson } from '../files';

/** FR-1 protocol steps 1–4. */
export const protocol = { meals: 40, weighedMeals: 30, unweighedMeals: 10, repeatMeals: 10, repeatRuns: 3 } as const;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'Use lowercase letters, digits and hyphens');
const fdcId = z.number().int().positive();
const text = z.string().trim().min(1).max(2_000);

export const componentSchema = z.object({ name: z.string().min(1), grams: z.number().positive(), fdcId }).strict();

/** One line a person would log. A composite dish is one item, with its weighed components beneath it (FOOD-3). */
export const referenceItemSchema = z.object({
  id,
  name: z.string().min(1),
  /** Other names that mean the same food, used to recognize it in a provider's answer. */
  aliases: z.array(z.string().min(1)).default([]),
  /** FDC records you would also accept as a direct match. */
  acceptableFdcIds: z.array(fdcId).default([]),
  /** Left out only for an unweighed restaurant or takeaway meal. */
  components: z.array(componentSchema).min(1).optional(),
}).strict();
export type ReferenceItem = z.infer<typeof referenceItemSchema>;

export const mealSchema = z.object({
  id,
  photo: z.string().regex(/^[\w-][\w ./-]*\.(?:jpe?g|png|heic)$/i, 'Use a .jpg, .png or .heic path inside the meal folder')
    .refine((value) => !value.split('/').includes('..'), 'The photo must be inside the meal folder'),
  sentence: text,
  /** Written before any run; both providers get the same sentence. `itemId` is the item it corrects. */
  correction: z.object({ itemId: id, text }).strict(),
  /** One of the 10 repeatability meals. */
  repeat: z.boolean().default(false),
  items: z.array(referenceItemSchema).min(1),
}).strict().superRefine((meal, context) => {
  const ids = meal.items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['items'], message: 'Item ids must be unique within a meal' });
  if (!ids.includes(meal.correction.itemId)) context.addIssue({ code: 'custom', path: ['correction', 'itemId'], message: 'No item has this id' });
  const weighed = meal.items.filter((item) => item.components).length;
  if (weighed !== 0 && weighed !== meal.items.length) context.addIssue({ code: 'custom', path: ['items'], message: 'Weigh every item of a meal, or none' });
});
export type Meal = z.infer<typeof mealSchema>;

export const isWeighed = (meal: Meal): boolean => meal.items.every((item) => item.components !== undefined);

const retention = z.string().trim().min(1);
export const mealSetSchema = z.object({
  version: z.literal(1),
  /** Your recorded consent for the benchmark runs. Nothing real is sent without it. */
  consent: z.object({
    recordedOn: z.iso.date(),
    /** Link to where it is recorded: the "FR-1 benchmark meal set" issue. */
    reference: z.url(),
    /** Each provider's exact API retention terms, as you accepted them. */
    retentionTerms: z.object({ openai: retention, anthropic: retention }).strict(),
  }).strict(),
  meals: z.array(mealSchema),
}).strict().superRefine(({ meals }, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', path: ['meals'], message });
  const weighed = meals.filter(isWeighed).length;
  if (new Set(meals.map((meal) => meal.id)).size !== meals.length) issue('Meal ids must be unique');
  if (meals.length < protocol.meals) issue(`FR-1 needs ${protocol.meals} meals; this set has ${meals.length}`);
  if (weighed < protocol.weighedMeals) issue(`FR-1 needs at least ${protocol.weighedMeals} weighed meals; this set has ${weighed}`);
  if (meals.length - weighed > protocol.unweighedMeals) issue(`FR-1 allows at most ${protocol.unweighedMeals} unweighed meals; this set has ${meals.length - weighed}`);
  const repeats = meals.filter((meal) => meal.repeat).length;
  if (repeats !== protocol.repeatMeals) issue(`Mark exactly ${protocol.repeatMeals} meals with "repeat": true; this set has ${repeats}`);
});
export type MealSet = z.infer<typeof mealSetSchema>;

/** The FDC records your components point at, saved once so scoring never depends on the network. */
export const fdcRecordSchema = z.object({
  fdcId, description: z.string().min(1), dataType: z.enum(fdcDataTypes), publicationDate: z.string().min(1), per100g: nutrientsSchema,
}).strict();
export type FdcRecord = z.infer<typeof fdcRecordSchema>;
export const fdcRecordsSchema = z.object({ version: z.literal(1), records: z.array(fdcRecordSchema) }).strict();

export const adjudicationsSchema = z.object({
  version: z.literal(1),
  /** Your ruling on a name the automatic matcher couldn't place: an item id, or null for "not in this meal". */
  rulings: z.array(z.object({ meal: id, recognized: z.string().min(1), itemId: id.nullable() }).strict()),
}).strict();
export type Adjudications = z.infer<typeof adjudicationsSchema>;

export const mealFiles = (directory: string) => ({
  dishes: path.join(directory, 'dishes.json'),
  coverageCandidates: path.join(directory, 'coverage-candidates.json'),
  mealSet: path.join(directory, 'meal-set.json'),
  records: path.join(directory, 'fdc-records.json'),
});

export const readMealSet = (directory: string): MealSet => readJson(mealFiles(directory).mealSet, mealSetSchema);
export const readRecords = (directory: string): FdcRecord[] => readJson(mealFiles(directory).records, fdcRecordsSchema).records;

export const referencedFdcIds = (mealSet: MealSet): number[] =>
  [...new Set(mealSet.meals.flatMap((meal) => meal.items.flatMap((item) => (item.components ?? []).map((component) => component.fdcId))))];

/** Reference records that can't anchor a kcal and protein comparison: missing, or without either value. */
export function unusableRecords(mealSet: MealSet, records: readonly FdcRecord[]): number[] {
  const byId = new Map(records.map((record) => [record.fdcId, record]));
  return referencedFdcIds(mealSet).filter((wanted) => {
    const record = byId.get(wanted);
    return !record || record.per100g.kcal === null || record.per100g.proteinG === null;
  });
}

/** Reference nutrients from the owner's weights and FDC records; null for an unweighed meal. */
export function referenceNutrients(meal: Meal, records: readonly FdcRecord[]): Nutrients | null {
  if (!isWeighed(meal)) return null;
  const byId = new Map(records.map((record) => [record.fdcId, record]));
  return recipeNutrients(meal.items.flatMap((item) => (item.components ?? []).map((component) => {
    const record = byId.get(component.fdcId);
    if (!record) throw new Error(`No FDC record ${component.fdcId}`);
    return nutrientsForGrams(record.per100g, component.grams);
  })));
}
