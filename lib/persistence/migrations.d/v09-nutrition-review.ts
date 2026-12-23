import type { Migration } from '../migrations';

/** Slice 10: Logged Day status, Nutrition review, estimate state. */
export const nutritionReviewMigration: Migration = {
  version: 9,
  sql: 'SELECT 1;',
};
