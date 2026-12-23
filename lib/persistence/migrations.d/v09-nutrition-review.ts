import type { Migration } from '../migrations';

/** Slice 10: Logged Day status, Nutrition review, estimate state. `due_day` is unique: a due period is reviewed at most once. */
export const nutritionReviewMigration: Migration = {
  version: 9,
  sql: `CREATE TABLE logged_day_mark (
  day TEXT PRIMARY KEY NOT NULL,
  mark TEXT NOT NULL CHECK (mark IN ('notFullyLogged', 'confirmedComplete')),
  marked_at INTEGER NOT NULL
);
CREATE TABLE nutrition_review (
  due_day TEXT PRIMARY KEY NOT NULL,
  ran_at INTEGER NOT NULL,
  raw_kcal REAL,
  smoothed_kcal REAL,
  under_floor_raised INTEGER NOT NULL CHECK (under_floor_raised IN (0, 1)),
  detail_json TEXT NOT NULL,
  CHECK ((raw_kcal IS NULL) = (smoothed_kcal IS NULL))
);
CREATE TABLE nutrition_estimate (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  smoothed_kcal REAL NOT NULL,
  review_due_day TEXT NOT NULL REFERENCES nutrition_review(due_day),
  updated_at INTEGER NOT NULL
);`,
};
