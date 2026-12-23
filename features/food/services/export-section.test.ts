import { toIsoWithOffset } from '@/lib/utils/time';
import type { SqlExecutor } from '@/lib/persistence';
import { dal, foodDraft, foodEntry, foodItem, noon, openFoodRecord, recipeItem, snapshot } from '../food.test-kit';
import { foodExportSection } from './export-section';
import { createFoodRepository } from './food-repository';

let db: SqlExecutor;
beforeEach(async () => { jest.spyOn(console, 'info').mockImplementation(() => {}); db = await openFoodRecord(); });
afterEach(async () => { await db.close(); jest.restoreAllMocks(); });

test('entries export full provenance and drafts export as text with an opaque photo reference', async () => {
  const repo = createFoodRepository(db);
  await repo.insertEntry(foodEntry());
  await repo.replaceItems({ kind: 'entry', id: 'e1' }, [foodItem({ multiplier: 1.5, userEdited: true, alternatives: [{ name: 'Dal', source: dal }] }), recipeItem()]);
  await repo.insertDraft(foodDraft({ captureType: 'photo', text: 'lunch', photoRef: 'd1.jpg', state: 'queued' }));
  await repo.replaceFragments('d1', [{ id: 'f1', text: 'something green' }]);
  await repo.insertDraft(foodDraft({ id: 'gone', state: 'discardPending', discardPendingAt: noon, resumeState: 'queued' }));

  const { records, skippedCount } = await db.transaction((tx) => foodExportSection.read(tx));
  expect(skippedCount).toBe(0);
  expect(records).toHaveLength(2);
  expect(records[0]).toEqual({
    kind: 'entry', id: 'e1', captureType: 'sentence', text: 'a bowl of rice', describedText: null,
    mealTime: toIsoWithOffset(noon), day: '2026-11-09', mealSlot: 'lunch', mealSlotEdited: false, warningSign: null, escalationId: null,
    confirmedAt: toIsoWithOffset(noon + 60_000),
    items: [{
      id: 'i1', name: 'Rice', preparation: 'boiled',
      acceptedPortion: { text: '1½ × 1 bowl', multiplier: 1.5, exactAmount: null, unit: 'g', grams: 300 },
      estimatedPortion: { text: '1 bowl', amount: 200, unit: 'g', grams: 200 },
      nutrients: { kcal: 390, proteinG: 9, carbsG: 84, fatG: 1.5 },
      assumptions: ['assumed no oil'], checkReasons: ['portionGuessed'], userEdited: true,
      grounding: { kind: 'direct', source: snapshot() }, alternatives: [{ name: 'Dal', source: dal }],
    }, expect.objectContaining({ id: 'r1', grounding: recipeItem().grounding, checkReasons: ['recipeEstimate'] })],
  });
  expect(records[1]).toMatchObject({
    kind: 'draft', id: 'd1', captureType: 'photo', text: 'lunch', photo: 'd1.jpg', state: 'queued', capturedAt: toIsoWithOffset(noon),
    items: [], fragments: ['something green'],
  });
});

test('unreadable entries, drafts and items are skipped and counted', async () => {
  const repo = createFoodRepository(db);
  await repo.insertEntry(foodEntry());
  await repo.replaceItems({ kind: 'entry', id: 'e1' }, [foodItem()]);
  await db.run("UPDATE food_item SET name = '' WHERE id = 'i1'");
  await repo.insertEntry(foodEntry({ id: 'e2' }));
  await db.run("UPDATE food_entry SET day = 'someday' WHERE id = 'e2'");
  await repo.insertDraft(foodDraft());
  await db.run("UPDATE food_draft SET day = 'someday' WHERE id = 'd1'");
  expect(await foodExportSection.read(db)).toMatchObject({ records: [{ id: 'e1', items: [] }], skippedCount: 3 });
});

test('the section claims every food table', async () => {
  const tables = await db.getAll<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'food_*' ORDER BY name");
  expect([...foodExportSection.tables].sort()).toEqual(tables.map(({ name }) => name));
  expect(foodExportSection).toMatchObject({ key: 'food', version: 1, owner: 'food' });
});
