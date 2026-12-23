import type { Migration } from '../migrations';

/** Slice 11: Coach Thread and Coach Message. */
export const coachMigration: Migration = {
  version: 10,
  sql: 'SELECT 1;',
};
