import { recognitionResponseSchema, type RecognitionRequest } from '@/lib/contracts/ai-proxy';
import { dayKey } from '@/lib/utils/time';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { shiftDay } from './food.format';
import { openFoodRecord } from './food.test-kit';
import { getDayIntakes } from './services/day-intake';
import { createFoodRepository } from './services/food-repository';
import { fixtureResponse } from './services/recognition-fixture';
import { foodVerificationScenarios } from './verification';

const now = new Date(2026, 10, 9, 12).getTime();
async function load(id: string) {
  useRecordLifecycle.setState({ phase: 'ready' });
  const db = await openFoodRecord();
  await db.transaction(async (tx) => { await foodVerificationScenarios.find((scenario) => scenario.id === id)?.load(tx, now); });
  return db;
}

test('scenario ids are unique and grouped as food', () => {
  expect(new Set(foodVerificationScenarios.map(({ id }) => id)).size).toBe(foodVerificationScenarios.length);
  expect(foodVerificationScenarios.every(({ group }) => group === 'food')).toBe(true);
});

test('two weeks: three meals a day, partial totals on some days, and nothing today', async () => {
  const db = await load('food-two-weeks');
  const today = dayKey(now);
  const days = await getDayIntakes({ from: shiftDay(today, -14), to: today }, db);
  expect(days.map(({ entryCount }) => entryCount)).toEqual([...Array.from({ length: 14 }, () => 3), 0]);
  expect(days.filter(({ totals }) => totals.kcal.unknownCount > 0)).toHaveLength(3);
  await db.close();
});

test('review states: every stored row is readable', async () => {
  const db = await load('food-review-states');
  const drafts = await createFoodRepository(db).listDrafts();
  expect(drafts.skippedCount).toBe(0);
  expect(drafts.rows.map(({ state }) => state).sort()).toEqual(['awaitingConsent', 'nothingRecognized', 'reviewReady', 'reviewReady']);
  await db.close();
});

test.each<[string, RecognitionRequest, string[], string[]]>([
  ['a photo without a caption', { mode: 'photo', imageBase64: 'AAAA' }, ['Chicken curry', 'Rice'], []],
  ['a sentence with a fragment', { mode: 'sentence', text: 'Rice and the usual' }, ['Rice'], ['the usual']],
  ['unknown words', { mode: 'sentence', text: 'something' }, [], []],
  ['Describe it', { mode: 'describe', text: 'it was kola kanda', original: { type: 'sentence', text: 'something' } }, ['Kola kanda'], []],
  ['a clarification', { mode: 'clarification', text: 'egg and milk', item: { name: 'Rice', preparation: null, portion: { text: '1 bowl', amount: null, unit: 'g', grams: null } } }, ['Egg'], []],
])('the fixture adapter answers %s within the contract', (_name, request, names, fragments) => {
  const response = recognitionResponseSchema.parse(fixtureResponse(request));
  expect(response.items.map((item) => item.name)).toEqual(names);
  expect(response.unresolvedFragments).toEqual(fragments);
});
