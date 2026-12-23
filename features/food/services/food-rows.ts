import { z } from 'zod';
import type { FdcSnapshot } from '@/lib/contracts/ai-proxy';
import { storedJsonSchema } from '@/lib/contracts/stored-json';
import type { SqlValue } from '@/lib/persistence';
import {
  foodDraftSchema, foodEntrySchema, foodFragmentSchema, foodItemSchema, type FoodDraft, type FoodEntry, type FoodItem,
} from '../food.schemas';

/** Column values of one row, keyed by column name. */
export type FoodRow = Record<string, SqlValue>;
type Scalar = string | number | boolean | null;

const mealColumns = {
  id: 'id', captureType: 'capture_type', text: 'text', describedText: 'described_text',
  mealTime: 'meal_time', day: 'day', mealSlot: 'meal_slot', mealSlotEdited: 'meal_slot_edited',
  warningSign: 'warning_sign', escalationId: 'escalation_id', revision: 'revision',
};
/** Field → column. Typed by the domain keys, so a new field can't be stored or read by halves. */
const draftColumns: Record<keyof FoodDraft, string> = {
  ...mealColumns,
  state: 'state', attempts: 'attempts', nextRetryAt: 'next_retry_at', errorCode: 'error_code',
  discardPendingAt: 'discard_pending_at', resumeState: 'resume_state', photoRef: 'photo_ref', capturedAt: 'captured_at',
  textChecked: 'text_checked', activeInputMs: 'active_input_ms', corrections: 'corrections', resumed: 'resumed',
};
const entryColumns: Record<keyof FoodEntry, string> = { ...mealColumns, confirmedAt: 'confirmed_at' };
const flagColumns = new Set(['meal_slot_edited', 'text_checked', 'resumed']);

const toSql = (value: Scalar): SqlValue => typeof value === 'boolean' ? Number(value) : value;
/** Any other stored value stays as it is, and the domain schema rejects it. */
const fromFlag = (value: unknown): unknown => value === 1 ? true : value === 0 ? false : value;

function toRow<Field extends string>(columns: Record<Field, string>, value: Record<Field, Scalar>): FoodRow {
  const row: FoodRow = {};
  for (const field of Object.keys(columns) as Field[]) row[columns[field]] = toSql(value[field]);
  return row;
}
const storedFields = (columns: Record<string, string>) => z.looseObject({}).transform((row): unknown =>
  Object.fromEntries(Object.entries(columns).map(([field, column]) => [field, flagColumns.has(column) ? fromFlag(row[column]) : row[column]])));

export const draftRowSchema = storedFields(draftColumns).pipe(foodDraftSchema);
export const entryRowSchema = storedFields(entryColumns).pipe(foodEntrySchema);
export const fragmentRowSchema = storedFields({ id: 'id', text: 'text' }).pipe(foodFragmentSchema);
export const draftToRow = (draft: FoodDraft): FoodRow => toRow(draftColumns, draft);
export const entryToRow = (entry: FoodEntry): FoodRow => toRow(entryColumns, entry);

// ---- Items: one food_item row with its food_item_source and food_item_alternative rows. ----
const nullableNumber = z.number().nullable();
const nullableText = z.string().nullable();
const snapshotColumns = {
  fdc_id: nullableNumber, description: nullableText, data_type: nullableText, publication_version: nullableText,
  kcal_per_100g: nullableNumber, protein_g_per_100g: nullableNumber, carbs_g_per_100g: nullableNumber, fat_g_per_100g: nullableNumber,
  grams_per_ml: nullableNumber,
};
const sourceRowSchema = z.object({
  item_id: z.string(), position: z.number(), role: z.string(), ingredient_name: nullableText, ingredient_grams: nullableNumber, ...snapshotColumns,
}).strict();
const alternativeRowSchema = z.object({ item_id: z.string(), position: z.number(), name: z.string(), ...snapshotColumns }).strict();
type SourceRow = z.infer<typeof sourceRowSchema>;
type SnapshotRow = Pick<SourceRow, keyof typeof snapshotColumns>;

/** A row without an FDC id has no snapshot: that ingredient's nutrients are unknown. */
const snapshotOf = (row: SnapshotRow): unknown => row.fdc_id === null ? null : {
  fdcId: row.fdc_id, description: row.description, dataType: row.data_type, publicationVersion: row.publication_version,
  per100g: { kcal: row.kcal_per_100g, proteinG: row.protein_g_per_100g, carbsG: row.carbs_g_per_100g, fatG: row.fat_g_per_100g },
  gramsPerMl: row.grams_per_ml,
};
const snapshotToRow = (source: FdcSnapshot | null): FoodRow => source === null ? {} : {
  fdc_id: source.fdcId, description: source.description, data_type: source.dataType, publication_version: source.publicationVersion,
  kcal_per_100g: source.per100g.kcal, protein_g_per_100g: source.per100g.proteinG, carbs_g_per_100g: source.per100g.carbsG, fat_g_per_100g: source.per100g.fatG,
  grams_per_ml: source.gramsPerMl,
};

/** Null (an invalid item) when the stored sources don't fit the grounding kind; nothing is guessed. */
function groundingOf(kind: string, sources: readonly SourceRow[]): unknown {
  const role = kind === 'recipe' ? 'ingredient' : 'direct';
  if (sources.some((source) => source.role !== role)) return null;
  if (kind === 'recipe') return { kind, ingredients: sources.map((row) => ({ name: row.ingredient_name, grams: row.ingredient_grams, source: snapshotOf(row) })) };
  if (kind === 'direct') return sources.length === 1 ? { kind, source: snapshotOf(sources[0]) } : null;
  return sources.length === 0 ? { kind } : null;
}

const ownerId = z.string().min(1);
const storedItemSchema = z.object({
  owner: z.discriminatedUnion('kind', [z.object({ kind: z.literal('draft'), id: ownerId }).strict(), z.object({ kind: z.literal('entry'), id: ownerId }).strict()]),
  item: foodItemSchema,
}).strict();
export type StoredItem = z.infer<typeof storedItemSchema>;

/** `sources` and `alternatives` are the item's raw child rows in position order, so one bad child skips the whole item. */
export const itemRowSchema = z.object({
  id: z.string(), draft_id: nullableText, entry_id: nullableText, position: z.number(),
  name: z.string(), preparation: nullableText,
  portion_text: z.string(), portion_amount: nullableNumber, portion_unit: z.string(), portion_grams: nullableNumber,
  multiplier: z.number(), exact_amount: nullableNumber, grounding: z.string(),
  assumptions_json: storedJsonSchema, check_reasons_json: storedJsonSchema, user_edited: z.number(), revision: z.number(),
  sources: z.array(sourceRowSchema), alternatives: z.array(alternativeRowSchema),
}).strict().transform((row): unknown => ({
  owner: row.draft_id !== null ? { kind: 'draft', id: row.draft_id } : { kind: 'entry', id: row.entry_id },
  item: {
    id: row.id, name: row.name, preparation: row.preparation,
    portion: { text: row.portion_text, amount: row.portion_amount, unit: row.portion_unit, grams: row.portion_grams },
    multiplier: row.multiplier, exactAmount: row.exact_amount,
    grounding: groundingOf(row.grounding, row.sources),
    assumptions: row.assumptions_json, checkReasons: row.check_reasons_json,
    alternatives: row.alternatives.map((alternative) => ({ name: alternative.name, source: snapshotOf(alternative) })),
    userEdited: fromFlag(row.user_edited), revision: row.revision,
  },
})).pipe(storedItemSchema);

/** The food_item row without its owner and position, which edits never change. */
export const itemToRow = (item: FoodItem): FoodRow => ({
  id: item.id, name: item.name, preparation: item.preparation,
  portion_text: item.portion.text, portion_amount: item.portion.amount, portion_unit: item.portion.unit, portion_grams: item.portion.grams,
  multiplier: item.multiplier, exact_amount: item.exactAmount, grounding: item.grounding.kind,
  assumptions_json: JSON.stringify(item.assumptions), check_reasons_json: JSON.stringify(item.checkReasons),
  user_edited: toSql(item.userEdited), revision: item.revision,
});
/** In `assumptions_json` it is not JSON, so the row reads as an unreadable item wherever items are read. */
export const keptFragmentMark = 'unreadable food_fragment';
export interface StoredFragment { id: string; position: number; text: SqlValue }
/** A `food_item` row that carries an unreadable fragment as it is stored, because an entry has no fragments of its own. */
export const keptFragmentRow = ({ id, position, text }: StoredFragment, entryId: string): FoodRow => ({
  id, entry_id: entryId, position, name: text, portion_text: '', portion_unit: 'g', grounding: 'unmatched',
  assumptions_json: keptFragmentMark, check_reasons_json: '[]',
});
export function sourceRows({ id, grounding }: FoodItem): FoodRow[] {
  if (grounding.kind === 'unmatched') return [];
  if (grounding.kind === 'direct') return [{ item_id: id, position: 0, role: 'direct', ...snapshotToRow(grounding.source) }];
  return grounding.ingredients.map(({ name, grams, source }, position) =>
    ({ item_id: id, position, role: 'ingredient', ingredient_name: name, ingredient_grams: grams, ...snapshotToRow(source) }));
}
export const alternativeRows = ({ id, alternatives }: FoodItem): FoodRow[] =>
  alternatives.map(({ name, source }, position) => ({ item_id: id, position, name, ...snapshotToRow(source) }));
