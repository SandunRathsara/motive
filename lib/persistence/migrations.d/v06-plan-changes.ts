import type { Migration } from '../migrations';

/** Slice 6: Plan Change, Suppression, Training review, Deload state. */
export const planChangesMigration: Migration = {
  version: 6,
  sql: 'SELECT 1;',
};
