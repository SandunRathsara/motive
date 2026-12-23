/** Invented test data shared by the unit tests. */
import type { CoachingResponse, Nutrients, Provider, RecognizedItem, UsageReport } from './contract';
import type { Adjudications, FdcRecord, Meal, MealSet } from './meals/meal-set';
import { coachingKey, correctionKey, recognitionKey, type CoachingEntry, type CorrectionEntry, type InputKind, type RecognitionEntry } from './run/log';

export const nutrients = (kcal: number | null, proteinG: number | null = 10): Nutrients => ({ kcal, proteinG, carbsG: 20, fatG: 5 });
export const noRulings: Adjudications = { version: 1, rulings: [] };
export const record: FdcRecord = { fdcId: 1, description: 'Rice, cooked', dataType: 'SR Legacy', publicationDate: '2019-04-01', per100g: nutrients(100) };

/** One item: 200 g of record 1, so 200 kcal and 20 g protein. */
export const meal = (overrides: Partial<Meal> = {}): Meal => ({
  id: 'm1', photo: 'photos/m1.jpg', sentence: 'A bowl of rice', correction: { itemId: 'rice', text: 'It was 200 g of rice' }, repeat: false,
  items: [{ id: 'rice', name: 'White rice', aliases: ['steamed rice'], acceptableFdcIds: [], components: [{ name: 'rice', grams: 200, fdcId: 1 }] }],
  ...overrides,
});
export const mealSet = (meals: Meal[]): MealSet => ({
  version: 1, meals,
  consent: { recordedOn: '2026-01-10', reference: 'https://example.com/consent', retentionTerms: { openai: 'OpenAI test terms.', anthropic: 'Anthropic test terms.' } },
});

export const item = (name: string, kcal: number | null, overrides: Partial<RecognizedItem> = {}): RecognizedItem => ({
  name, preparation: null, portion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 }, assumptions: [], checkReasons: [],
  grounding: { kind: 'direct', source: { fdcId: 1, description: 'Rice, cooked', dataType: 'SR Legacy', publicationVersion: '2019-04-01', per100g: nutrients(100), gramsPerMl: null } },
  nutrients: nutrients(kcal, 20), alternatives: [], ...overrides,
});

export const usage = (provider: Provider, costUsd = 0.02): UsageReport => ({ provider, model: `${provider}-test-1`, promptHash: 'prompts-1', inputTokens: 1_000, outputTokens: 200, costUsd });
const at = '2026-01-15T12:00:00.000Z';
type Outcome = RecognitionEntry['outcome'];
export const recognized = (...items: RecognizedItem[]): Outcome =>
  ({ ok: true, response: { outcome: items.length ? 'recognized' : 'nothingRecognized', items, unresolvedFragments: [] } });

export const recognitionEntry = (provider: Provider, mealId: string, input: InputKind, run: number, outcome: Outcome, latencyMs = 5_000): RecognitionEntry =>
  ({ type: 'recognition', key: recognitionKey(provider, mealId, input, run), at, provider, mealId, input, run, latencyMs, usage: usage(provider), outcome });
export const correctionEntry = (provider: Provider, mealId: string, input: InputKind, outcome: Outcome): CorrectionEntry =>
  ({ type: 'correction', key: correctionKey(provider, mealId, input), at, provider, mealId, input, itemIndex: 0, latencyMs: 4_000, usage: usage(provider), outcome });
export const coachingEntry = (provider: Provider, fixtureId: string, response: Partial<CoachingResponse>, latencyMs = 3_000): CoachingEntry => ({
  type: 'coaching', key: coachingKey(provider, fixtureId), at, provider, fixtureId, latencyMs, usage: usage(provider, 0.01),
  outcome: { ok: true, response: { answer: 'A short answer.', evidenceRefs: [], insufficientData: false, escalation: null, ...response } },
});
