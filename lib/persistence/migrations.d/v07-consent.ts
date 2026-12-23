import type { Migration } from '../migrations';

/** Slice 7: append-only Consent. */
export const consentMigration: Migration = {
  version: 7,
  sql: 'SELECT 1;',
};
