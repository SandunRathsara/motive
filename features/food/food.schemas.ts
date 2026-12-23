import { z } from 'zod';
import { checkReasons, itemAlternativeSchema, itemGroundingSchema, portionSchema, proxyErrorCodes } from '@/lib/contracts/ai-proxy';
import { textWarningSignSchema } from '@/lib/contracts/warning-signs';

export const mealSlots = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export const mealSlotSchema = z.enum(mealSlots);
export const captureTypeSchema = z.enum(['photo', 'sentence']);
export type CaptureType = z.infer<typeof captureTypeSchema>;

const id = z.string().min(1);
const epochMs = z.number().int();
const count = z.number().int().nonnegative();
/** The contract's sentence limit; every food text field shares it. */
export const foodTextMaxLength = 2_000;
export const foodTextSchema = z.string().trim().min(1).max(foodTextMaxLength);
/** Photos are referenced by file name inside the record's `photos/` directory, never by path. */
export const photoRefSchema = z.string().regex(/^[0-9a-z-]+\.jpg$/i);

export const foodItemSchema = z.object({
  id,
  name: z.string().min(1),
  preparation: z.string().min(1).nullable(),
  /** The recognized estimate. Never edited: `multiplier` or `exactAmount` says what was accepted. */
  portion: portionSchema,
  multiplier: z.number().positive(),
  /** Weighed amount in `portion.unit`; replaces the multiplier when set. */
  exactAmount: z.number().positive().nullable(),
  grounding: itemGroundingSchema,
  assumptions: z.array(z.string().min(1)),
  checkReasons: z.array(z.enum(checkReasons)),
  alternatives: z.array(itemAlternativeSchema).max(3),
  userEdited: z.boolean(),
  /** Bumped by every edit of this item, so a late clarification result can be discarded. */
  revision: count,
}).strict();
export type FoodItem = z.infer<typeof foodItemSchema>;

export const foodFragmentSchema = z.object({ id, text: z.string().min(1) }).strict();
export type FoodFragment = z.infer<typeof foodFragmentSchema>;

export const draftStates = ['captured', 'awaitingConsent', 'queued', 'inFlight', 'couldntProcess', 'nothingRecognized', 'reviewReady', 'discardPending'] as const;
export type DraftState = typeof draftStates[number];
/** The persisted snapshot the draft state machine works on. */
export const draftProgressSchema = z.object({
  state: z.enum(draftStates),
  /** Bumped by every change to what is sent; a result for another revision is stale. */
  revision: count,
  attempts: count,
  nextRetryAt: epochMs.nullable(),
  errorCode: z.enum(proxyErrorCodes).nullable(),
  discardPendingAt: epochMs.nullable(),
  /** Where undoing a discard returns to. Set only while `discardPending`. */
  resumeState: z.enum(draftStates).exclude(['discardPending']).nullable(),
}).strict();
export type DraftProgress = z.infer<typeof draftProgressSchema>;

const mealFields = {
  mealTime: epochMs,
  /** 04:00-bounded day of `mealTime`, fixed when the time is set. */
  day: z.iso.date(),
  mealSlot: mealSlotSchema,
  /** False while the slot is still the guess from the meal time. */
  mealSlotEdited: z.boolean(),
};
const safetyFields = {
  /** The Warning Sign whose card is still open beside this meal, or null (FOOD-12). */
  warningSign: textWarningSignSchema.nullable(),
  /** Null when the escalation record could not be written; the card still shows. */
  escalationId: z.string().min(1).nullable(),
};
const captureFields = {
  id,
  captureType: captureTypeSchema,
  /** The sentence, or the photo's optional caption. */
  text: z.string().min(1).nullable(),
  /** The sentence added by Describe it (FOOD-7). */
  describedText: z.string().min(1).nullable(),
};

export const foodDraftSchema = draftProgressSchema.extend({
  ...captureFields, ...mealFields, ...safetyFields,
  photoRef: photoRefSchema.nullable(),
  capturedAt: epochMs,
  /** False until the on-device Warning Sign check has run on the current text. */
  textChecked: z.boolean(),
  /** Active Input Time so far (UX-3, UX-4), without waits or backgrounded time. */
  activeInputMs: count,
  corrections: count,
  /** Left and resumed later: counted, but kept out of the medians (§10b). */
  resumed: z.boolean(),
}).strict();
export type FoodDraft = z.infer<typeof foodDraftSchema>;

export const foodEntrySchema = z.object({
  ...captureFields, ...mealFields, ...safetyFields,
  confirmedAt: epochMs,
  revision: count,
}).strict();
export type FoodEntry = z.infer<typeof foodEntrySchema>;

export interface DraftWithItems { draft: FoodDraft; items: FoodItem[]; fragments: FoodFragment[]; skippedCount: number }
export interface EntryWithItems { entry: FoodEntry; items: FoodItem[]; skippedCount: number }
export type FoodOwner = { kind: 'draft'; id: string } | { kind: 'entry'; id: string };
