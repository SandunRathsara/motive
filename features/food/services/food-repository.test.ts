import type { SqlExecutor } from '@/lib/persistence';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { dal, foodDraft, foodEntry, foodItem, noon, openFoodRecord, recipeItem, snapshot } from '../food.test-kit';
import { createFoodRepository, inFoodTransaction } from './food-repository';

const databases: SqlExecutor[] = [];
async function open() {
  const db = await openFoodRecord(); databases.push(db);
  return { db, repo: createFoodRepository(db) };
}
const draftOwner = { kind: 'draft', id: 'd1' } as const;
const entryOwner = { kind: 'entry', id: 'e1' } as const;
const count = async (db: SqlExecutor, table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

beforeEach(() => { jest.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(async () => {
  jest.restoreAllMocks();
  useRecordLifecycle.setState({ phase: 'ready' });
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

test('a draft round-trips every field, updates as a whole row and deletes with its children', async () => {
  const { db, repo } = await open();
  const photo = foodDraft({
    captureType: 'photo', text: null, describedText: 'with dal', photoRef: 'd1.jpg', mealSlotEdited: true, state: 'discardPending', revision: 2, attempts: 3,
    nextRetryAt: noon + 5, errorCode: 'timeout', discardPendingAt: noon + 9, resumeState: 'couldntProcess', warningSign: 'chestPain', escalationId: 'x1',
    textChecked: false, activeInputMs: 0, corrections: 1, resumed: true,
  });
  await repo.insertDraft(photo);
  expect(await repo.getDraft('d1')).toEqual(photo);
  await repo.updateDraft(foodDraft());
  expect(await repo.getDraft('d1')).toEqual(foodDraft());
  await expect(repo.updateDraft(foodDraft({ id: 'nope' }))).rejects.toMatchObject({ name: 'FoodError', code: 'notFound' });
  await repo.replaceItems(draftOwner, [foodItem({ alternatives: [{ name: 'Dal', source: dal }] }), recipeItem()]);
  await repo.replaceFragments('d1', [{ id: 'f1', text: 'something' }]);
  expect(await repo.deleteDraft('d1')).toBe(true);
  expect(await repo.deleteDraft('d1')).toBe(false);
  expect(await repo.getDraft('d1')).toBeNull();
  for (const table of ['food_item', 'food_item_source', 'food_item_alternative', 'food_fragment']) expect(await count(db, table)).toBe(0);
});

test('drafts list oldest first and filter by state and day', async () => {
  const { repo } = await open();
  await repo.insertDraft(foodDraft({ id: 'late', capturedAt: noon + 2, state: 'queued' }));
  await repo.insertDraft(foodDraft({ id: 'early', capturedAt: noon + 1, day: '2026-11-08' }));
  const ids = async (filter?: Parameters<typeof repo.listDrafts>[0]) => (await repo.listDrafts(filter)).rows.map((row) => row.id);
  expect(await ids()).toEqual(['early', 'late']);
  expect(await ids({ states: ['queued', 'inFlight'] })).toEqual(['late']);
  expect(await ids({ states: [] })).toEqual([]);
  expect(await ids({ states: ['reviewReady'], day: '2026-11-09' })).toEqual([]);
});

test('items keep every grounding kind, their order and an ungrounded ingredient as unknown', async () => {
  const { repo } = await open();
  await repo.insertDraft(foodDraft());
  const direct = foodItem({
    exactAmount: 180, multiplier: 1.5, userEdited: true, revision: 3,
    grounding: { kind: 'direct', source: snapshot({ per100g: { kcal: 0, proteinG: null, carbsG: null, fatG: 2.5 }, gramsPerMl: 1.03 }) },
    alternatives: [{ name: 'Dal', source: dal }, { name: 'Barley', source: snapshot({ fdcId: 9 }) }],
  });
  const recipe = recipeItem({ grounding: { kind: 'recipe', ingredients: [{ name: 'dal', grams: 50.5, source: dal }, { name: 'spice', grams: 2, source: null }] } });
  const unmatched = foodItem({ id: 'u1', preparation: null, portion: { text: 'some', amount: null, unit: 'ml', grams: null }, grounding: { kind: 'unmatched' }, assumptions: [], checkReasons: [] });
  await repo.replaceItems(draftOwner, [unmatched, direct]);
  await repo.appendItems(draftOwner, [recipe]);
  expect(await repo.listItems(draftOwner)).toEqual({ rows: [unmatched, direct, recipe], skippedCount: 0 });
  expect(await repo.getItem('r1')).toEqual({ item: recipe, owner: draftOwner });
  expect(await repo.getItem('nope')).toBeNull();

  const swapped = foodItem({ name: 'Dal', grounding: { kind: 'direct', source: dal }, revision: 4 });
  await repo.updateItem(swapped);
  expect((await repo.listItems(draftOwner)).rows).toEqual([unmatched, swapped, recipe]);
  await expect(repo.updateItem(foodItem({ id: 'nope' }))).rejects.toMatchObject({ code: 'notFound' });
  expect(await repo.deleteItem('i1')).toBe(true);
  expect(await repo.deleteItem('i1')).toBe(false);
  expect((await repo.listItems(draftOwner)).rows).toEqual([unmatched, recipe]);
});

test('fragments replace, delete and belong to an existing draft', async () => {
  const { repo } = await open();
  await repo.insertDraft(foodDraft());
  await repo.replaceFragments('d1', [{ id: 'f2', text: 'the usual' }, { id: 'f1', text: 'a bit of that' }]);
  expect((await repo.readDraft('d1'))?.fragments).toEqual([{ id: 'f2', text: 'the usual' }, { id: 'f1', text: 'a bit of that' }]);
  expect(await repo.deleteFragment('f2')).toBe(true);
  expect(await repo.deleteFragment('f2')).toBe(false);
  expect(await repo.readDraft('d1')).toEqual({ draft: foodDraft(), items: [], fragments: [{ id: 'f1', text: 'a bit of that' }], skippedCount: 0 });
  await expect(repo.replaceFragments('nope', [])).rejects.toMatchObject({ code: 'notFound' });
  await expect(repo.replaceItems({ kind: 'entry', id: 'nope' }, [])).rejects.toMatchObject({ code: 'notFound' });
  expect(await repo.readDraft('nope')).toBeNull();
});

test('Confirm moves the items to the entry in one transaction; a failure leaves the draft as it was', async () => {
  const { db, repo } = await open();
  await repo.insertDraft(foodDraft());
  await repo.replaceItems(draftOwner, [foodItem(), recipeItem()]);
  await expect(inFoodTransaction(async (inside) => {
    await inside.insertEntry(foodEntry());
    await inside.moveItems(draftOwner, entryOwner);
    await inside.deleteDraft('d1');
    throw new Error('disk');
  }, db)).rejects.toMatchObject({ name: 'FoodError', code: 'writeFailed' });
  expect((await repo.readDraft('d1'))?.items).toEqual([foodItem(), recipeItem()]);
  expect(await repo.getEntry('e1')).toBeNull();

  await inFoodTransaction(async (inside) => {
    await inside.insertEntry(foodEntry());
    await inside.moveItems(draftOwner, entryOwner);
    await inside.deleteDraft('d1');
  }, db);
  expect(await repo.readDraft('d1')).toBeNull();
  expect(await repo.readEntry('e1')).toEqual({ entry: foodEntry(), items: [foodItem(), recipeItem()], skippedCount: 0 });
  await repo.updateEntry(foodEntry({ mealSlot: 'dinner', mealSlotEdited: true, revision: 1 }));
  expect(await repo.getEntry('e1')).toEqual(foodEntry({ mealSlot: 'dinner', mealSlotEdited: true, revision: 1 }));
  expect(await repo.deleteEntry('e1')).toBe(true);
  expect(await repo.deleteEntry('e1')).toBe(false);
  expect(await count(db, 'food_item_source')).toBe(0);
});

test('entries of a range come by meal time, each with its own items', async () => {
  const { repo } = await open();
  await repo.insertEntry(foodEntry({ id: 'e2', mealTime: noon + 1 }));
  await repo.insertEntry(foodEntry());
  await repo.insertEntry(foodEntry({ id: 'e3', day: '2026-11-10', mealTime: noon + 2 }));
  await repo.replaceItems(entryOwner, [foodItem()]);
  await repo.replaceItems({ kind: 'entry', id: 'e3' }, [foodItem({ id: 'i3' })]);
  const { rows, skippedCount } = await repo.listEntries({ from: '2026-11-09', to: '2026-11-09' });
  expect(rows.map(({ entry, items }) => [entry.id, items.map((item) => item.id)])).toEqual([['e1', ['i1']], ['e2', []]]);
  expect(skippedCount).toBe(0);
  expect((await repo.listEntries()).rows).toHaveLength(3);
});

test('invalid rows are skipped and counted, never deleted, and their photos stay referenced', async () => {
  const { db, repo } = await open();
  await repo.insertEntry(foodEntry());
  await repo.insertEntry(foodEntry({ id: 'e2' }));
  await repo.replaceItems(entryOwner, [foodItem({ id: 'ok' }), foodItem({ id: 'badSource' }), foodItem({ id: 'badAlternative', alternatives: [{ name: 'Dal', source: dal }] }), foodItem({ id: 'badJson' }), recipeItem({ id: 'noSource' })]);
  await db.run("UPDATE food_item_source SET description = '' WHERE item_id = 'badSource'");
  await db.run("UPDATE food_item_alternative SET fdc_id = NULL WHERE item_id = 'badAlternative'");
  await db.run("UPDATE food_item SET assumptions_json = 'nope' WHERE id = 'badJson'");
  await db.run("DELETE FROM food_item_source WHERE item_id = 'noSource'");
  await db.run("UPDATE food_entry SET day = 'someday' WHERE id = 'e2'");
  const listed = await repo.listEntries();
  expect(listed.skippedCount).toBe(1);
  expect(listed.rows).toMatchObject([{ entry: { id: 'e1' }, items: [{ id: 'ok' }], skippedCount: 4 }]);
  await expect(repo.getEntry('e2')).rejects.toMatchObject({ code: 'invalidRows', skippedCount: 1 });
  await expect(repo.getItem('badJson')).rejects.toMatchObject({ code: 'invalidRows' });
  expect(await count(db, 'food_item')).toBe(5);

  await repo.insertDraft(foodDraft({ captureType: 'photo', photoRef: 'd1.jpg' }));
  await db.run("UPDATE food_draft SET day = 'someday', photo_ref = 'broken ref' WHERE id = 'd1'");
  expect(await repo.photoRefs()).toEqual(['broken ref']);
  expect(await repo.listDrafts()).toEqual({ rows: [], skippedCount: 1 });
});

test('invalid input is refused before any write, and a multi-row write is all or nothing', async () => {
  const { repo } = await open();
  await repo.insertDraft(foodDraft());
  await expect(repo.insertDraft(foodDraft({ id: 'd2', photoRef: '/private/photo.jpg' }))).rejects.toMatchObject({ code: 'invalidState' });
  await repo.replaceItems(draftOwner, [foodItem()]);
  await expect(repo.replaceItems(draftOwner, [foodItem({ multiplier: 0 })])).rejects.toMatchObject({ code: 'invalidState' });
  await expect(repo.replaceItems(draftOwner, [foodItem({ id: 'same' }), foodItem({ id: 'same' })])).rejects.toMatchObject({ code: 'writeFailed' });
  expect((await repo.listItems(draftOwner)).rows).toEqual([foodItem()]);
});

test.each(['erasing', 'erase-blocked'] as const)('writes are refused while %s; reads still work', async (phase) => {
  const { db, repo } = await open();
  useRecordLifecycle.setState({ phase });
  await expect(repo.insertDraft(foodDraft())).rejects.toMatchObject({ code: 'recordWritesBlocked' });
  await expect(inFoodTransaction(async () => {}, db)).rejects.toMatchObject({ code: 'recordWritesBlocked' });
  expect(await repo.getDraft('d1')).toBeNull();
});
