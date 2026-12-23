import { z } from 'zod';
import { nutrientsSchema } from './nutrients';

export const fdcDataTypes = ['Survey (FNDDS)', 'Foundation', 'SR Legacy', 'Branded'] as const;
/** The permanent FDC snapshot a Food Entry keeps (FR-1, FOOD-10). */
export const fdcSnapshotSchema = z.object({
  fdcId: z.number().int().positive(),
  description: z.string().min(1),
  dataType: z.enum(fdcDataTypes),
  publicationVersion: z.string().min(1),
  per100g: nutrientsSchema,
  /** Grams per millilitre when the record supports a volume conversion. */
  gramsPerMl: z.number().positive().nullable(),
}).strict();
export type FdcSnapshot = z.infer<typeof fdcSnapshotSchema>;

/** `text` is the human portion ("1 bowl"); `amount` + `unit` is shown beneath it; `grams` drives the maths. */
export const portionSchema = z.object({
  text: z.string().min(1),
  amount: z.number().positive().nullable(),
  unit: z.enum(['g', 'ml']),
  grams: z.number().positive().nullable(),
}).strict();
export type Portion = z.infer<typeof portionSchema>;

export const recipeIngredientSchema = z.object({
  name: z.string().min(1),
  grams: z.number().positive(),
  /** Null when FDC can't ground the ingredient: its nutrients are unknown, never 0. */
  source: fdcSnapshotSchema.nullable(),
}).strict();
export type RecipeIngredient = z.infer<typeof recipeIngredientSchema>;

/** What an item's nutrients come from. Recipe ingredient grams are for the item's whole estimated portion. */
export const itemGroundingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), source: fdcSnapshotSchema }).strict(),
  z.object({ kind: z.literal('recipe'), ingredients: z.array(recipeIngredientSchema).min(1) }).strict(),
  z.object({ kind: z.literal('unmatched') }).strict(),
]);
export type ItemGrounding = z.infer<typeof itemGroundingSchema>;

export const checkReasons = ['portionGuessed', 'matchUncertain', 'identityUncertain', 'recipeEstimate', 'nutrientsUnknown'] as const;
export type CheckReason = typeof checkReasons[number];

/** A stored alternative: swapping applies `source` to the item's existing portion, offline. */
export const itemAlternativeSchema = z.object({ name: z.string().min(1), source: fdcSnapshotSchema }).strict();
export type ItemAlternative = z.infer<typeof itemAlternativeSchema>;

export const recognizedItemSchema = z.object({
  name: z.string().min(1),
  preparation: z.string().min(1).nullable(),
  portion: portionSchema,
  assumptions: z.array(z.string().min(1)),
  checkReasons: z.array(z.enum(checkReasons)),
  grounding: itemGroundingSchema,
  /** Computed by the Worker for the estimated portion; the device recomputes from `grounding` after edits. */
  nutrients: nutrientsSchema,
  alternatives: z.array(itemAlternativeSchema).max(3),
}).strict();
export type RecognizedItem = z.infer<typeof recognizedItemSchema>;

const sentence = z.string().trim().min(1).max(2_000);
const jpegBase64 = z.base64().min(1);
export const recognitionRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('photo'), imageBase64: jpegBase64, caption: sentence.optional() }).strict(),
  z.object({ mode: z.literal('sentence'), text: sentence }).strict(),
  /** Re-recognizes one item; the response holds exactly that item. */
  z.object({ mode: z.literal('clarification'), item: z.object({ name: z.string().min(1), preparation: z.string().nullable(), portion: portionSchema }).strict(), text: sentence }).strict(),
  z.object({ mode: z.literal('addItem'), text: sentence }).strict(),
  /** FOOD-7 Describe it: the draft's original input plus one added sentence. */
  z.object({ mode: z.literal('describe'), text: sentence, original: z.discriminatedUnion('type', [
    z.object({ type: z.literal('photo'), imageBase64: jpegBase64, caption: sentence.optional() }).strict(),
    z.object({ type: z.literal('sentence'), text: sentence }).strict(),
  ]) }).strict(),
]);
export type RecognitionRequest = z.infer<typeof recognitionRequestSchema>;

export const recognitionResponseSchema = z.object({
  outcome: z.enum(['recognized', 'nothingRecognized']),
  items: z.array(recognizedItemSchema),
  /** Text the model could not turn into an item (FOOD-5 grey chips). */
  unresolvedFragments: z.array(z.string().min(1)),
}).strict().refine((value) => (value.outcome === 'nothingRecognized') === (value.items.length === 0), { message: 'Outcome must match items' });
export type RecognitionResponse = z.infer<typeof recognitionResponseSchema>;

/** The app-side contract. Rejects only with `ProxyError`. */
export interface RecognitionService {
  recognize(request: RecognitionRequest, options?: { signal?: AbortSignal }): Promise<RecognitionResponse>;
}
