import type { SqlExecutor, SqlValue } from './executor';
import { migrations } from './migrations';
import { migrateRecord } from './runner';
import { nodeExecutor } from './testing/node-executor';

const databases: SqlExecutor[] = [];
async function migrated(upTo = migrations.length) {
  const db = nodeExecutor(); databases.push(db);
  await db.exec('PRAGMA foreign_keys = ON');
  expect(await migrateRecord(db, async () => {}, migrations.slice(0, upTo))).toBeNull();
  return db;
}
afterEach(async () => { await Promise.all(databases.splice(0).map((db) => db.close())); });

type Row = Record<string, SqlValue>;
const insert = (db: SqlExecutor, table: string, row: Row) => {
  const columns = Object.keys(row);
  return db.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row));
};
const draft: Row = { id: 'd1', capture_type: 'sentence', text: 'rice', captured_at: 1, meal_time: 1, day: '2026-11-09', meal_slot: 'lunch', state: 'queued' };
const entry: Row = { id: 'e1', capture_type: 'photo', meal_time: 1, day: '2026-11-09', meal_slot: 'lunch', confirmed_at: 2 };
const item: Row = { id: 'i1', draft_id: 'd1', position: 0, name: 'Rice', portion_text: '1 bowl', portion_unit: 'g', grounding: 'direct', assumptions_json: '[]', check_reasons_json: '[]' };
const source: Row = { item_id: 'i1', position: 0, role: 'direct', fdc_id: 1 };
const alternative: Row = { item_id: 'i1', position: 0, name: 'Dal', fdc_id: 2 };

async function seeded() {
  const db = await migrated();
  await insert(db, 'food_draft', draft);
  await insert(db, 'food_entry', entry);
  await insert(db, 'food_item', item);
  await insert(db, 'food_item_source', source);
  await insert(db, 'food_item_alternative', alternative);
  await insert(db, 'food_fragment', { id: 'f1', draft_id: 'd1', position: 0, text: 'that' });
  return db;
}

test.each<[string, Row]>([
  ['food_draft', { ...draft, id: 'x', state: 'sent' }],
  ['food_draft', { ...draft, id: 'x', meal_slot: 'brunch' }],
  ['food_draft', { ...draft, id: 'x', text: null }],
  ['food_draft', { ...draft, id: 'x', state: 'discardPending' }],
  ['food_draft', { ...draft, id: 'x', state: 'discardPending', discard_pending_at: 5 }],
  ['food_draft', { ...draft, id: 'x', resume_state: 'queued' }],
  ['food_draft', { ...draft, id: 'x', active_input_ms: -1 }],
  ['food_entry', { ...entry, id: 'x', capture_type: 'barcode' }],
  ['food_entry', { ...entry, id: 'x', confirmed_at: null }],
  ['food_item', { ...item, id: 'x', multiplier: 0 }],
  ['food_item', { ...item, id: 'x', portion_unit: 'oz' }],
  ['food_item', { ...item, id: 'x', draft_id: 'missing' }],
  ['food_item', { ...item, id: 'x', draft_id: null }],
  ['food_item', { ...item, id: 'x', entry_id: 'e1' }],
  ['food_item_source', { ...source, position: 1, fdc_id: null }],
  ['food_item_source', { ...source, position: 1, role: 'ingredient' }],
  ['food_item_source', { ...source, position: 1, kcal_per_100g: -1 }],
  ['food_item_source', { ...source, position: 1, data_type: 'Other' }],
  ['food_item_source', source],
  ['food_item_alternative', { ...alternative, position: 3 }],
  ['food_fragment', { id: 'x', draft_id: 'missing', position: 0, text: 'that' }],
])('%s rejects %j', async (table, row) => {
  const db = await seeded();
  await expect(insert(db, table, row)).rejects.toThrow();
});

test('valid neighbours of the constraints are accepted', async () => {
  const db = await seeded();
  await insert(db, 'food_draft', { ...draft, id: 'd2', capture_type: 'photo', text: null });
  await insert(db, 'food_draft', { ...draft, id: 'd3', state: 'discardPending', discard_pending_at: 5, resume_state: 'queued' });
  // An ingredient FDC can't ground is stored without a snapshot: unknown, never 0.
  await insert(db, 'food_item_source', { item_id: 'i1', position: 1, role: 'ingredient', ingredient_name: 'spice', ingredient_grams: 2 });
  expect(await db.getFirst('SELECT fdc_id, kcal_per_100g FROM food_item_source WHERE position = 1')).toEqual({ fdc_id: null, kcal_per_100g: null });
});

test('an item has one owner, moves whole, and goes with its owner', async () => {
  const db = await seeded();
  await db.run("UPDATE food_item SET draft_id = NULL, entry_id = 'e1' WHERE id = 'i1'");
  await db.run("DELETE FROM food_draft WHERE id = 'd1'");
  expect(await db.getAll('SELECT id FROM food_fragment')).toEqual([]);
  expect(await db.getAll('SELECT item_id FROM food_item_source')).toHaveLength(1);
  await db.run("DELETE FROM food_entry WHERE id = 'e1'");
  for (const table of ['food_item', 'food_item_source', 'food_item_alternative']) expect(await db.getAll(`SELECT * FROM ${table}`)).toEqual([]);
});

test('gate_metric keeps its rows and index and accepts the food event types', async () => {
  const db = await migrated(7);
  const add = (id: string, type: string, duration: number | null) => db.run('INSERT INTO gate_metric VALUES (?, ?, ?, ?, ?)', [id, type, duration, '1+1', 5]);
  await add('m1', 'food_active_input', 900);
  await add('m2', 'unclean_exit', null);
  await expect(add('early', 'recognition_timeout', 1)).rejects.toThrow();
  expect(await migrateRecord(db, async () => {}, migrations)).toBeNull();
  expect(await db.getAll('SELECT * FROM gate_metric ORDER BY id')).toEqual([
    { id: 'm1', event_type: 'food_active_input', duration_ms: 900, build: '1+1', recorded_at: 5 },
    { id: 'm2', event_type: 'unclean_exit', duration_ms: null, build: '1+1', recorded_at: 5 },
  ]);
  const types = [
    'food_photo_0_corrections', 'food_photo_1_correction', 'food_photo_2_plus_corrections', 'food_photo_resumed',
    'food_sentence_0_corrections', 'food_sentence_1_correction', 'food_sentence_2_plus_corrections', 'food_sentence_resumed',
    'recognition_wait', 'recognition_timeout', 'recognition_failed', 'capture_to_confirmed_photo', 'capture_to_confirmed_sentence',
    'set_logging', 'set_edit',
  ];
  for (const type of types) await add(type, type, 1);
  await expect(add('bad', 'food_photo_3_corrections', 1)).rejects.toThrow();
  await expect(add('bad', 'capture_to_confirmed', 1)).rejects.toThrow();
  await expect(add('exit', 'unclean_exit', 4)).rejects.toThrow();
  expect(await db.getAll("SELECT name FROM sqlite_schema WHERE type = 'index' AND name = 'gate_metric_recorded_at'")).toHaveLength(1);
});
