import type { Migration } from '../migrations';

/** Issue 32: Profile editing. */
export const profileEditMigration: Migration = {
  version: 11,
  sql: 'SELECT 1;',
};
