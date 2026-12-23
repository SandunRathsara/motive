import { z } from 'zod';
import type { DayRange } from '@/lib/contracts/day-intake';
import { parseRows, requireRecord, type SqlConnection, type SqlExecutor, type SqlParams, type SqlValue } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { FoodError } from '../food.errors';
import {
  foodDraftSchema, foodEntrySchema, foodFragmentSchema, foodItemSchema,
  type DraftState, type DraftWithItems, type EntryWithItems, type FoodDraft, type FoodEntry, type FoodFragment, type FoodItem, type FoodOwner,
} from '../food.schemas';
import {
  alternativeRows, draftRowSchema, draftToRow, entryRowSchema, entryToRow, fragmentRowSchema, itemRowSchema, itemToRow, keptFragmentMark, keptFragmentRow,
  sourceRows, type FoodRow, type StoredFragment, type StoredItem,
} from './food-rows';

export interface DraftFilter { states?: readonly DraftState[]; day?: string }
export interface FoodDayCounts { entries: ReadonlyMap<string, number>; pendingDrafts: ReadonlyMap<string, number> }

export function assertFoodWritesAllowed() {
  if (!recordWritesAllowed()) throw new FoodError('recordWritesBlocked');
}

const ownerColumn = { draft: 'draft_id', entry: 'entry_id' } as const;
const ownerTable = { draft: 'food_draft', entry: 'food_entry' } as const;
const placeholders = (values: readonly unknown[]) => values.map(() => '?').join(', ');

async function insertRow(db: SqlConnection, table: string, row: FoodRow): Promise<void> {
  const columns = Object.keys(row);
  await db.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders(columns)})`, Object.values(row));
}
async function updateRow(db: SqlConnection, table: string, id: string, row: FoodRow): Promise<void> {
  const assignments = Object.keys(row).map((column) => `${column} = ?`).join(', ');
  if (await db.getFirst(`UPDATE ${table} SET ${assignments} WHERE id = ? RETURNING id`, [...Object.values(row), id]) === null) throw new FoodError('notFound');
}
async function deleteRow(db: SqlConnection, table: string, id: string): Promise<boolean> {
  return (await db.getFirst(`DELETE FROM ${table} WHERE id = ? RETURNING id`, [id])) !== null;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row); else groups.set(key(row), [row]);
  }
  return groups;
}

interface RawItemRow { id: string; draft_id: string | null; entry_id: string | null }
/** `where` is a condition on food_item. Three queries whatever the number of items or owners. */
async function readItems(db: SqlConnection, where: string, params: SqlParams) {
  const children = (table: string) => db.getAll<{ item_id: string }>(
    `SELECT * FROM ${table} WHERE item_id IN (SELECT id FROM food_item WHERE ${where}) ORDER BY position`, params,
  );
  const stored = await db.getAll<RawItemRow>(`SELECT * FROM food_item WHERE ${where} ORDER BY position, id`, params);
  const sources = groupBy(await children('food_item_source'), (row) => row.item_id);
  const alternatives = groupBy(await children('food_item_alternative'), (row) => row.item_id);
  const { rows, skippedCount } = parseRows(itemRowSchema, stored.map((row) =>
    ({ ...row, sources: sources.get(row.id) ?? [], alternatives: alternatives.get(row.id) ?? [] })));
  return { stored, rows, skippedCount };
}
async function ownedItems(db: SqlConnection, owner: FoodOwner): Promise<{ rows: FoodItem[]; skippedCount: number }> {
  const { rows, skippedCount } = await readItems(db, `${ownerColumn[owner.kind]} = ?`, [owner.id]);
  return { rows: rows.map(({ item }) => item), skippedCount };
}
async function readFragments(db: SqlConnection, draftId: string) {
  const stored = await db.getAll<StoredFragment>('SELECT * FROM food_fragment WHERE draft_id = ? ORDER BY position, id', [draftId]);
  return { stored, ...parseRows(fragmentRowSchema, stored) };
}
async function insertFragments(db: SqlConnection, draftId: string, fragments: readonly FoodFragment[], firstPosition: number) {
  for (const [index, { id, text }] of fragments.entries()) await insertRow(db, 'food_fragment', { id, draft_id: draftId, position: firstPosition + index, text });
}

async function insertParts(db: SqlConnection, item: FoodItem) {
  for (const row of sourceRows(item)) await insertRow(db, 'food_item_source', row);
  for (const row of alternativeRows(item)) await insertRow(db, 'food_item_alternative', row);
}
async function insertItems(db: SqlConnection, owner: FoodOwner, items: readonly FoodItem[], firstPosition: number) {
  for (const [index, item] of items.entries()) {
    await insertRow(db, 'food_item', { ...itemToRow(item), [ownerColumn[owner.kind]]: owner.id, position: firstPosition + index });
    await insertParts(db, item);
  }
}
/** Explicit as well as by cascade: foreign keys are a per-connection setting. */
async function deleteParts(db: SqlConnection, where: string, params: SqlParams) {
  for (const table of ['food_item_source', 'food_item_alternative']) {
    await db.run(`DELETE FROM ${table} WHERE item_id IN (SELECT id FROM food_item WHERE ${where})`, params);
  }
}
async function deleteItems(db: SqlConnection, owner: FoodOwner) {
  const where = `${ownerColumn[owner.kind]} = ?`;
  await deleteParts(db, where, [owner.id]);
  await db.run(`DELETE FROM food_item WHERE ${where}`, [owner.id]);
}
async function deleteItemById(db: SqlConnection, id: string): Promise<boolean> {
  await deleteParts(db, 'id = ?', [id]);
  return deleteRow(db, 'food_item', id);
}
/** The position after the owner's last row, readable or not. */
async function nextPosition(db: SqlConnection, table: 'food_item' | 'food_fragment', owner: FoodOwner): Promise<number> {
  const last = await db.getFirst<{ position: number | null }>(`SELECT MAX(position) AS position FROM ${table} WHERE ${ownerColumn[owner.kind]} = ?`, [owner.id]);
  return (last?.position ?? -1) + 1;
}
async function requireOwner(db: SqlConnection, owner: FoodOwner) {
  if (await db.getFirst(`SELECT id FROM ${ownerTable[owner.kind]} WHERE id = ?`, [owner.id]) === null) throw new FoodError('notFound');
}

/** Parents first, the order the rows can be inserted in again. */
const entryTables = [
  ['food_entry', 'id = ?'], ['food_item', 'entry_id = ?'],
  ['food_item_source', 'item_id IN (SELECT id FROM food_item WHERE entry_id = ?)'],
  ['food_item_alternative', 'item_id IN (SELECT id FROM food_item WHERE entry_id = ?)'],
] as const;
/** Opaque: only `restoreRows` reads it. */
export type StoredRows = readonly { table: string; rows: readonly FoodRow[] }[];

const isExecutor = (connection: SqlConnection): connection is SqlExecutor => 'transaction' in connection;

/**
 * Plain data access over the food tables. Every write is validated first; reads validate rows (lists skip
 * and count invalid ones, single reads throw `invalidRows`). Only deleting a draft, entry or item by id deletes
 * a row that can't be read (DATA-6). It owns no business rules. An item is several
 * rows, so each call is one atomic unit of its own; a repository given a transaction connection joins that
 * transaction instead, which is how the service composes calls inside {@link inFoodTransaction}.
 */
export function createFoodRepository(connection?: SqlConnection) {
  const atomic = <T>(work: (db: SqlConnection) => Promise<T>): Promise<T> => {
    const target = connection ?? requireRecord();
    return isExecutor(target) ? target.transaction(work) : work(target);
  };
  const read = async <T>(work: (db: SqlConnection) => Promise<T>): Promise<T> => {
    try { return await atomic(work); } catch (error) {
      if (error instanceof FoodError) throw error;
      throw new FoodError('readFailed');
    }
  };
  const write = async <T>(work: (db: SqlConnection) => Promise<T>): Promise<T> => {
    assertFoodWritesAllowed();
    // Checked again inside: an erase may have started while this call waited in the queue.
    try { return await atomic(async (db) => { assertFoodWritesAllowed(); return work(db); }); } catch (error) {
      if (error instanceof FoodError) throw error;
      throw new FoodError('writeFailed');
    }
  };
  const valid = <T>(schema: z.ZodType<T>, input: unknown): T => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new FoodError('invalidState');
    return parsed.data;
  };
  const only = <T>({ rows, skippedCount }: { rows: T[]; skippedCount: number }): T | null => {
    if (skippedCount) throw new FoodError('invalidRows', skippedCount);
    return rows[0] ?? null;
  };
  const draftById = async (db: SqlConnection, id: string): Promise<FoodDraft | null> =>
    only(parseRows(draftRowSchema, await db.getAll('SELECT * FROM food_draft WHERE id = ?', [id])));
  const entryById = async (db: SqlConnection, id: string): Promise<FoodEntry | null> =>
    only(parseRows(entryRowSchema, await db.getAll('SELECT * FROM food_entry WHERE id = ?', [id])));

  const repository = {
    async insertDraft(input: FoodDraft): Promise<void> {
      const draft = valid(foodDraftSchema, input);
      await write((db) => insertRow(db, 'food_draft', draftToRow(draft)));
    },
    async getDraft(id: string): Promise<FoodDraft | null> { return read((db) => draftById(db, id)); },
    /** Replaces the whole row. */
    async updateDraft(input: FoodDraft): Promise<void> {
      const draft = valid(foodDraftSchema, input);
      await write((db) => updateRow(db, 'food_draft', draft.id, draftToRow(draft)));
    },
    async deleteDraft(id: string): Promise<boolean> {
      return write(async (db) => {
        await deleteItems(db, { kind: 'draft', id });
        await db.run('DELETE FROM food_fragment WHERE draft_id = ?', [id]);
        return deleteRow(db, 'food_draft', id);
      });
    },
    /** Oldest captured first, the order the queue sends in. */
    async listDrafts({ states, day }: DraftFilter = {}): Promise<{ rows: FoodDraft[]; skippedCount: number }> {
      const clauses: string[] = []; const params: SqlValue[] = [];
      if (states) { clauses.push(`state IN (${placeholders(states)})`); params.push(...states); }
      if (day !== undefined) { clauses.push('day = ?'); params.push(day); }
      const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
      return read(async (db) => parseRows(draftRowSchema, await db.getAll(`SELECT * FROM food_draft${where} ORDER BY captured_at, id`, params)));
    },
    async readDraft(id: string): Promise<DraftWithItems | null> {
      return read(async (db) => {
        const draft = await draftById(db, id);
        if (!draft) return null;
        const items = await ownedItems(db, { kind: 'draft', id });
        const fragments = await readFragments(db, id);
        return { draft, items: items.rows, fragments: fragments.rows, skippedCount: items.skippedCount + fragments.skippedCount };
      });
    },
    /** Of every stored draft, readable or not, so a photo sweep never deletes the photo of one that can't be read. */
    async photoRefs(): Promise<string[]> {
      return read(async (db) => (await db.getAll<{ photo_ref: string }>('SELECT photo_ref FROM food_draft WHERE photo_ref IS NOT NULL')).map((row) => row.photo_ref));
    },

    async insertEntry(input: FoodEntry): Promise<void> {
      const entry = valid(foodEntrySchema, input);
      await write((db) => insertRow(db, 'food_entry', entryToRow(entry)));
    },
    async getEntry(id: string): Promise<FoodEntry | null> { return read((db) => entryById(db, id)); },
    /** Replaces the whole row. */
    async updateEntry(input: FoodEntry): Promise<void> {
      const entry = valid(foodEntrySchema, input);
      await write((db) => updateRow(db, 'food_entry', entry.id, entryToRow(entry)));
    },
    async deleteEntry(id: string): Promise<boolean> {
      return write(async (db) => {
        await deleteItems(db, { kind: 'entry', id });
        return deleteRow(db, 'food_entry', id);
      });
    },
    /** The entry's stored rows as they are, readable or not, so undoing its delete brings back exactly what was there. */
    async copyEntry(id: string): Promise<StoredRows> {
      return read(async (db) => {
        const copy: { table: string; rows: FoodRow[] }[] = [];
        for (const [table, where] of entryTables) copy.push({ table, rows: await db.getAll<FoodRow>(`SELECT * FROM ${table} WHERE ${where}`, [id]) });
        return copy;
      });
    },
    /** Puts back what `copyEntry` or `copyFragments` took. */
    async restoreRows(copy: StoredRows): Promise<void> {
      await write(async (db) => { for (const { table, rows } of copy) for (const row of rows) await insertRow(db, table, row); });
    },
    async readEntry(id: string): Promise<EntryWithItems | null> {
      return read(async (db) => {
        const entry = await entryById(db, id);
        if (!entry) return null;
        const items = await ownedItems(db, { kind: 'entry', id });
        return { entry, items: items.rows, skippedCount: items.skippedCount };
      });
    },
    /** By meal time; every entry when `range` is left out. The outer count is unreadable entries, each entry's own is its unreadable items. */
    async listEntries(range?: DayRange): Promise<{ rows: EntryWithItems[]; skippedCount: number }> {
      const where = range ? 'day BETWEEN ? AND ?' : 'day IS NOT NULL';
      const params: SqlParams = range ? [range.from, range.to] : [];
      return read(async (db) => {
        const entries = parseRows(entryRowSchema, await db.getAll(`SELECT * FROM food_entry WHERE ${where} ORDER BY meal_time, id`, params));
        const items = await readItems(db, `entry_id IN (SELECT id FROM food_entry WHERE ${where})`, params);
        const stored = groupBy(items.stored, (row) => row.entry_id ?? '');
        const readable = groupBy(items.rows, ({ owner }) => owner.id);
        return {
          rows: entries.rows.map((entry) => {
            const own = (readable.get(entry.id) ?? []).map(({ item }) => item);
            return { entry, items: own, skippedCount: (stored.get(entry.id)?.length ?? 0) - own.length };
          }),
          skippedCount: entries.skippedCount,
        };
      });
    },
    /** Every stored row of a day counts, readable or not. A draft being discarded no longer does. */
    async countDays({ from, to }: DayRange): Promise<FoodDayCounts> {
      return read(async (db) => {
        const count = async (table: string, condition = '') => new Map((await db.getAll<{ day: string; count: number }>(
          `SELECT day, COUNT(*) AS count FROM ${table} WHERE day BETWEEN ? AND ?${condition} GROUP BY day`, [from, to],
        )).map((row) => [row.day, row.count] as const));
        return { entries: await count('food_entry'), pendingDrafts: await count('food_draft', " AND state != 'discardPending'") };
      });
    },

    async listItems(owner: FoodOwner): Promise<{ rows: FoodItem[]; skippedCount: number }> { return read((db) => ownedItems(db, owner)); },
    async getItem(itemId: string): Promise<StoredItem | null> { return read(async (db) => only(await readItems(db, 'id = ?', [itemId]))); },
    /** Replaces the readable ones; a row that can't be read stays. */
    async replaceItems(owner: FoodOwner, input: readonly FoodItem[]): Promise<void> {
      const items = valid(z.array(foodItemSchema), input);
      await write(async (db) => {
        await requireOwner(db, owner);
        for (const { id } of (await ownedItems(db, owner)).rows) await deleteItemById(db, id);
        await insertItems(db, owner, items, 0);
      });
    },
    async appendItems(owner: FoodOwner, input: readonly FoodItem[]): Promise<void> {
      const items = valid(z.array(foodItemSchema), input);
      await write(async (db) => {
        await requireOwner(db, owner);
        await insertItems(db, owner, items, await nextPosition(db, 'food_item', owner));
      });
    },
    /** The item keeps its owner and position; its sources and alternatives are rewritten. */
    async updateItem(input: FoodItem): Promise<void> {
      const item = valid(foodItemSchema, input);
      await write(async (db) => {
        await updateRow(db, 'food_item', item.id, itemToRow(item));
        await deleteParts(db, 'id = ?', [item.id]);
        await insertParts(db, item);
      });
    },
    async deleteItem(id: string): Promise<boolean> {
      return write((db) => deleteItemById(db, id));
    },
    /** Confirm and its undo: rows change owner instead of being copied, so an unreadable one is never lost. Fragments kept by `keepUnreadableFragments` stay with the entry. */
    async moveItems(from: FoodOwner, to: FoodOwner): Promise<void> {
      await write(async (db) => {
        await requireOwner(db, to);
        await db.run(`UPDATE food_item SET draft_id = ?, entry_id = ? WHERE ${ownerColumn[from.kind]} = ? AND assumptions_json != ?`,
          [to.kind === 'draft' ? to.id : null, to.kind === 'entry' ? to.id : null, from.id, keptFragmentMark]);
      });
    },

    /** Replaces the readable ones; a row that can't be read stays. */
    async replaceFragments(draftId: string, input: readonly FoodFragment[]): Promise<void> {
      const fragments = valid(z.array(foodFragmentSchema), input);
      await write(async (db) => {
        await requireOwner(db, { kind: 'draft', id: draftId });
        for (const { id } of (await readFragments(db, draftId)).rows) await deleteRow(db, 'food_fragment', id);
        await insertFragments(db, draftId, fragments, 0);
      });
    },
    async appendFragments(draftId: string, input: readonly FoodFragment[]): Promise<void> {
      const fragments = valid(z.array(foodFragmentSchema), input);
      const owner = { kind: 'draft', id: draftId } as const;
      await write(async (db) => {
        await requireOwner(db, owner);
        await insertFragments(db, draftId, fragments, await nextPosition(db, 'food_fragment', owner));
      });
    },
    /** The draft's stored fragments as they are, readable or not, for the undo of Confirm. */
    async copyFragments(draftId: string): Promise<StoredRows> {
      return read(async (db) => [{ table: 'food_fragment', rows: await db.getAll<FoodRow>('SELECT * FROM food_fragment WHERE draft_id = ?', [draftId]) }]);
    },
    /**
     * Confirm: fragments belong only to drafts, so one that can't be read is kept with the entry as an unreadable
     * item, which every read, total and export already counts.
     */
    async keepUnreadableFragments(draftId: string, entryId: string): Promise<void> {
      await write(async (db) => {
        const { stored, rows } = await readFragments(db, draftId);
        const readable = new Set(rows.map(({ id }) => id));
        for (const row of stored) if (!readable.has(row.id)) await insertRow(db, 'food_item', keptFragmentRow(row, entryId));
      });
    },
    async deleteFragment(id: string): Promise<boolean> { return write((db) => deleteRow(db, 'food_fragment', id)); },
  };
  return repository;
}
export type FoodRepository = ReturnType<typeof createFoodRepository>;

/**
 * One atomic unit. The callback receives a repository bound to the transaction connection and that connection
 * itself, so another feature's write (an escalation record) can join. Nested transactions are unsupported. Any
 * failure rolls everything back as a typed `FoodError`; nothing may be called saved before this resolves.
 */
export async function inFoodTransaction<T>(
  work: (repository: FoodRepository, tx: SqlConnection) => Promise<T>,
  executor?: SqlExecutor,
): Promise<T> {
  assertFoodWritesAllowed();
  try {
    return await (executor ?? requireRecord()).transaction(async (tx) => {
      assertFoodWritesAllowed();
      return work(createFoodRepository(tx), tx);
    });
  } catch (error) {
    if (error instanceof FoodError) throw error;
    throw new FoodError('writeFailed');
  }
}
