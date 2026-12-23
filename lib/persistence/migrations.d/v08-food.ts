import type { Migration } from '../migrations';

/** Slice 9: Food Drafts, entries, items, sources; gate metric event types. */
export const foodMigration: Migration = {
  version: 8,
  sql: 'SELECT 1;',
};
