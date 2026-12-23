import { migrations, type SqlExecutor } from '@/lib/persistence';
import type { FdcSnapshot, RecognizedItem } from '@/lib/contracts/ai-proxy';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import type { FoodDraft, FoodEntry, FoodItem } from './food.schemas';

/** Test-only builders shared by the food tests. */
export const noon = Date.UTC(2026, 10, 9, 12); // Monday 9 Nov 2026
export const utc = () => 0;

export const snapshot = (over: Partial<FdcSnapshot> = {}): FdcSnapshot => ({
  fdcId: 1, description: 'Rice, cooked', dataType: 'Survey (FNDDS)', publicationVersion: '2024-10-31',
  per100g: { kcal: 130, proteinG: 3, carbsG: 28, fatG: 0.5 }, gramsPerMl: null, ...over,
});
/** 200 g of rice: 260 kcal, 6 g protein, 56 g carbs, 1 g fat. */
export const foodItem = (over: Partial<FoodItem> = {}): FoodItem => ({
  id: 'i1', name: 'Rice', preparation: 'boiled', portion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 },
  multiplier: 1, exactAmount: null, grounding: { kind: 'direct', source: snapshot() },
  assumptions: ['assumed no oil'], checkReasons: ['portionGuessed'], alternatives: [], userEdited: false, revision: 0, ...over,
});
/** 100 g of rice and 50 g of dal: 190 kcal, 7 g protein. */
export const dal = snapshot({ fdcId: 2, description: 'Dal, cooked', per100g: { kcal: 120, proteinG: 8, carbsG: 20, fatG: 1 } });
export const recipeItem = (over: Partial<FoodItem> = {}): FoodItem => foodItem({
  id: 'r1', name: 'Dal rice', portion: { text: '1 plate', amount: 150, unit: 'g', grams: 150 },
  grounding: { kind: 'recipe', ingredients: [{ name: 'rice', grams: 100, source: snapshot() }, { name: 'dal', grams: 50, source: dal }] },
  checkReasons: ['recipeEstimate'], ...over,
});
export const recognizedItem = (over: Partial<RecognizedItem> = {}): RecognizedItem => ({
  name: 'Rice', preparation: null, portion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 }, assumptions: [], checkReasons: [],
  grounding: { kind: 'direct', source: snapshot() }, nutrients: { kcal: 9999, proteinG: 9999, carbsG: null, fatG: null }, alternatives: [], ...over,
});
export const foodDraft = (over: Partial<FoodDraft> = {}): FoodDraft => ({
  id: 'd1', captureType: 'sentence', text: 'a bowl of rice', describedText: null, photoRef: null,
  capturedAt: noon, mealTime: noon, day: '2026-11-09', mealSlot: 'lunch', mealSlotEdited: false,
  state: 'reviewReady', revision: 0, attempts: 0, nextRetryAt: null, errorCode: null, discardPendingAt: null, resumeState: null,
  warningSign: null, escalationId: null, textChecked: true, activeInputMs: 1200, corrections: 0, resumed: false, ...over,
});
export const foodEntry = (over: Partial<FoodEntry> = {}): FoodEntry => ({
  id: 'e1', captureType: 'sentence', text: 'a bowl of rice', describedText: null,
  mealTime: noon, day: '2026-11-09', mealSlot: 'lunch', mealSlotEdited: false,
  warningSign: null, escalationId: null, confirmedAt: noon + 60_000, revision: 0, ...over,
});

export async function openFoodRecord(): Promise<SqlExecutor> {
  const db = nodeExecutor();
  await db.exec('PRAGMA foreign_keys = ON');
  await migrateRecord(db, async () => {}, migrations);
  return db;
}
