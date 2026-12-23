import type { SeedFoodEntries, VerificationScenario } from '@/lib/contracts/verification-scenario';
import type { SqlConnection } from '@/lib/persistence';
import { shiftCalendarDay, withClockTime } from './food.format';
import { initialProgress } from './food.machine';
import { fromRecognized, mealFields, withMultiplier } from './food.rules';
import type { FoodDraft, FoodItem } from './food.schemas';
import { createFoodRepository } from './services/food-repository';
import { newLocalId } from './services/local-id';
import { fixtureResponse } from './services/recognition-fixture';

const itemsFor = (text: string): FoodItem[] => fixtureResponse({ mode: 'sentence', text }).items.map((item) => fromRecognized(item, newLocalId));

async function seedEntry(tx: SqlConnection, mealTime: number, text: string, items = itemsFor(text)): Promise<void> {
  const repository = createFoodRepository(tx);
  const id = newLocalId();
  await repository.insertEntry({
    id, captureType: 'sentence', text, describedText: null, ...mealFields(mealTime), warningSign: null, escalationId: null,
    confirmedAt: mealTime + 60_000, revision: 0,
  });
  await repository.replaceItems({ kind: 'entry', id }, items);
}
/** Confirmed one-item entries for other features' scenarios. One 100 g portion each, so totals stay exact. */
export const seedFoodEntries: SeedFoodEntries = async (tx, entries) => {
  for (const { mealTime, name, kcal, proteinG } of entries) {
    const item = fromRecognized({
      name, preparation: null, assumptions: [], checkReasons: [], alternatives: [], nutrients: { kcal, proteinG, carbsG: null, fatG: null },
      portion: { text: '1 plate', amount: 100, unit: 'g', grams: 100 },
      grounding: { kind: 'direct', source: {
        fdcId: 900_100, description: name, dataType: 'Survey (FNDDS)', publicationVersion: 'fixture', gramsPerMl: null,
        per100g: { kcal, proteinG, carbsG: null, fatG: null },
      } },
    }, newLocalId);
    await seedEntry(tx, mealTime, name, [item]);
  }
};
async function seedDraft(tx: SqlConnection, mealTime: number, over: Partial<FoodDraft> & Pick<FoodDraft, 'text' | 'state'>): Promise<string> {
  const id = newLocalId();
  await createFoodRepository(tx).insertDraft({
    id, captureType: 'sentence', describedText: null, photoRef: null, capturedAt: mealTime, ...mealFields(mealTime), ...initialProgress,
    warningSign: null, escalationId: null, textChecked: true, activeInputMs: 0, corrections: 0, resumed: false, ...over,
  });
  return id;
}
/** The same clock time on an earlier calendar day. */
const daysAgo = (now: number, days: number, clock: string): number => {
  const mealTime = withClockTime(shiftCalendarDay(now, -days), clock);
  if (mealTime === null) throw new Error('invalidFixtureTime');
  return mealTime;
};

/** Back-dated food records for the verification build only (§10b); `features/verification` is the one loader. */
export const foodVerificationScenarios: readonly VerificationScenario[] = [
  {
    id: 'food-two-weeks', title: 'Food: two weeks of meals, today empty', group: 'food',
    async load(tx, now) {
      for (let day = 14; day >= 1; day--) {
        await seedEntry(tx, daysAgo(now, day, '08:15'), 'two eggs and milk', itemsFor('egg and milk').map((item) => (item.name === 'Egg' ? withMultiplier(item, 2) : item)));
        await seedEntry(tx, daysAgo(now, day, '13:05'), 'rice and chicken curry');
        // Every fourth dinner holds an item with unknown nutrients, so its day shows a partial total.
        await seedEntry(tx, daysAgo(now, day, '19:40'), day % 4 === 0 ? 'rice, egg and kola kanda' : 'rice and egg');
      }
    },
  },
  {
    id: 'food-review-states', title: 'Food: drafts in every review state', group: 'food',
    async load(tx, now) {
      const repository = createFoodRepository(tx);
      await seedEntry(tx, now - 60_000, 'kola kanda and milk');
      await seedEntry(tx, daysAgo(now, 1, '13:05'), 'rice and chicken curry');
      const ready = await seedDraft(tx, now - 50_000, { text: 'rice, chicken curry and the usual', state: 'reviewReady' });
      await repository.replaceItems({ kind: 'draft', id: ready }, itemsFor('rice and chicken curry'));
      await repository.replaceFragments(ready, [{ id: newLocalId(), text: 'the usual' }]);
      await seedDraft(tx, now - 40_000, { text: 'something unreadable', state: 'nothingRecognized' });
      await seedDraft(tx, now - 30_000, { text: 'rice and egg', state: 'awaitingConsent' });
      // A synthetic Warning Sign: the card shows beside the saved meal, and no escalation record is invented.
      const flagged = await seedDraft(tx, daysAgo(now, 1, '19:40'), { text: 'egg', state: 'reviewReady', warningSign: 'chestPain' });
      await repository.replaceItems({ kind: 'draft', id: flagged }, itemsFor('egg'));
    },
  },
];
