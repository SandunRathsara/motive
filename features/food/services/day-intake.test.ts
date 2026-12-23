import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { foodDraft, foodEntry, foodItem, noon, openFoodRecord, snapshot } from '../food.test-kit';
import { getConfirmedFoodItems, getDayIntakes } from './day-intake';
import { createFoodRepository, type FoodRepository } from './food-repository';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const range = { from: '2026-11-08', to: '2026-11-10' };
const monday = { from: '2026-11-09', to: '2026-11-09' };
const zero = { known: 0, unknownCount: 0 };
let db: SqlExecutor;
let repo: FoodRepository;
beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  db = await openFoodRecord();
  repo = createFoodRepository(db);
  jest.mocked(requireRecord).mockReturnValue(db);
});
afterEach(async () => { await db.close(); jest.restoreAllMocks(); });

test('one row per calendar day, empty days included; drafts are pending and never counted', async () => {
  await repo.insertEntry(foodEntry());
  await repo.replaceItems({ kind: 'entry', id: 'e1' }, [foodItem(), foodItem({ id: 'i2', multiplier: 0.5 })]);
  await repo.insertDraft(foodDraft());
  await repo.replaceItems({ kind: 'draft', id: 'd1' }, [foodItem({ id: 'i3' })]);
  await repo.insertDraft(foodDraft({ id: 'd2', day: '2026-11-10', state: 'couldntProcess' }));
  await repo.insertDraft(foodDraft({ id: 'd3', state: 'discardPending', discardPendingAt: noon, resumeState: 'reviewReady' }));
  const days = await getDayIntakes(range);
  expect(days).toEqual([
    { day: '2026-11-08', entryCount: 0, pendingDraftCount: 0, totals: { kcal: zero, proteinG: zero, carbsG: zero, fatG: zero } },
    { day: '2026-11-09', entryCount: 1, pendingDraftCount: 1, totals: {
      kcal: { known: 390, unknownCount: 0 }, proteinG: { known: 9, unknownCount: 0 }, carbsG: { known: 84, unknownCount: 0 }, fatG: { known: 1.5, unknownCount: 0 },
    } },
    { day: '2026-11-10', entryCount: 0, pendingDraftCount: 1, totals: { kcal: zero, proteinG: zero, carbsG: zero, fatG: zero } },
  ]);
  expect(await db.transaction((tx) => getDayIntakes(range, tx))).toEqual(days);
});

test('whatever cannot be read or matched is one unknown each, never a silently lower total', async () => {
  await repo.insertEntry(foodEntry());
  await repo.replaceItems({ kind: 'entry', id: 'e1' }, [
    foodItem(), foodItem({ id: 'broken' }), foodItem({ id: 'fatUnknown', grounding: { kind: 'direct', source: snapshot({ per100g: { kcal: 50, proteinG: 1, carbsG: 1, fatG: null } }) } }),
  ]);
  await db.run("UPDATE food_item SET check_reasons_json = '[\"other\"]' WHERE id = 'broken'");
  await repo.insertEntry(foodEntry({ id: 'empty' }));
  await repo.insertEntry(foodEntry({ id: 'unreadable' }));
  await db.run("UPDATE food_entry SET text = '' WHERE id = 'unreadable'");
  await repo.insertDraft(foodDraft());
  await db.run("UPDATE food_draft SET text = '' WHERE id = 'd1'");
  const [day] = await getDayIntakes(monday);
  expect(day).toMatchObject({ entryCount: 3, pendingDraftCount: 1, totals: { kcal: { known: 360, unknownCount: 3 }, fatG: { known: 1, unknownCount: 4 } } });
});

test.each([{ from: '2026-11-10', to: '2026-11-09' }, { from: '2026-02-30', to: '2026-03-01' }])('an invalid range is refused: %j', async (invalid) => {
  await expect(getDayIntakes(invalid)).rejects.toMatchObject({ name: 'FoodError', code: 'invalidState' });
  await expect(getConfirmedFoodItems(invalid)).rejects.toMatchObject({ code: 'invalidState' });
});

test('confirmed items come by meal time with their accepted portion and traced nutrients', async () => {
  await repo.insertEntry(foodEntry({ id: 'e2', mealTime: noon + 1, mealSlot: 'snack' }));
  await repo.replaceItems({ kind: 'entry', id: 'e2' }, [foodItem({ id: 'i2', name: 'Stew', grounding: { kind: 'unmatched' } })]);
  await repo.insertEntry(foodEntry());
  await repo.replaceItems({ kind: 'entry', id: 'e1' }, [foodItem({ multiplier: 1.5 })]);
  await repo.insertDraft(foodDraft());
  await repo.replaceItems({ kind: 'draft', id: 'd1' }, [foodItem({ id: 'i3' })]);
  expect(await getConfirmedFoodItems(monday)).toEqual([
    { itemId: 'i1', entryId: 'e1', day: '2026-11-09', mealSlot: 'lunch', name: 'Rice', portionText: '1½ × 1 bowl', nutrients: { kcal: 390, proteinG: 9, carbsG: 84, fatG: 1.5 } },
    { itemId: 'i2', entryId: 'e2', day: '2026-11-09', mealSlot: 'snack', name: 'Stew', portionText: '1 bowl', nutrients: { kcal: null, proteinG: null, carbsG: null, fatG: null } },
  ]);
});

test('a record that is not open is a typed read failure', async () => {
  jest.mocked(requireRecord).mockImplementation(() => { throw new Error('not ready'); });
  await expect(getDayIntakes(range)).rejects.toMatchObject({ name: 'FoodError', code: 'readFailed' });
  await expect(getConfirmedFoodItems(range)).rejects.toMatchObject({ name: 'FoodError', code: 'readFailed' });
});
