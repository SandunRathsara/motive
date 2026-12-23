import type { Migration } from '../migrations';

/** Slice 8: Escalation and Data Warning Episode. */
export const safetyMigration: Migration = {
  version: 5,
  sql: 'SELECT 1;',
};
