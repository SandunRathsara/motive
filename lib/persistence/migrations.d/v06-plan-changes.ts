import type { Migration } from '../migrations';

/**
 * Slice 6. Plan Changes keep their frozen snapshot as JSON with no key to sessions or sets (PLAN-11).
 * Suppression has no table: it follows from declined and reverted changes (PLAN-9). `plan_change_hold` names
 * the kinds waiting for the slot, never their values (PLAN-5). `deload_completion` gets one row when a Deload
 * has run all its sessions; applied and reverted Deloads are Plan Versions.
 */
export const planChangesMigration: Migration = {
  version: 6,
  sql: `CREATE TABLE plan_change (
  number INTEGER PRIMARY KEY NOT NULL CHECK (number > 0),
  kind TEXT NOT NULL CHECK (kind IN ('kcal', 'deload', 'frequency', 'protein')),
  direction TEXT CHECK (direction IN ('up', 'down')),
  state TEXT NOT NULL CHECK (state IN ('proposed', 'applied', 'declined', 'superseded', 'reverted')),
  before_value REAL,
  after_value REAL,
  snapshot_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  applied_at INTEGER,
  superseded_by TEXT CHECK (superseded_by IN ('nextReview', 'userEdit')),
  CHECK ((kind = 'deload') = (direction IS NULL)),
  CHECK ((state = 'proposed') = (resolved_at IS NULL)),
  CHECK ((state IN ('applied', 'reverted')) = (applied_at IS NOT NULL)),
  CHECK ((state = 'superseded') = (superseded_by IS NOT NULL))
);
CREATE UNIQUE INDEX plan_change_one_pending ON plan_change((1)) WHERE state = 'proposed';
CREATE TABLE plan_change_hold (
  kind TEXT PRIMARY KEY NOT NULL CHECK (kind IN ('kcal', 'deload', 'frequency', 'protein')),
  held_at INTEGER NOT NULL
);
CREATE TABLE training_review (
  week_start_day TEXT PRIMARY KEY NOT NULL,
  ran_at INTEGER NOT NULL,
  outcomes_json TEXT NOT NULL
);
CREATE TABLE deload_completion (
  change_number INTEGER PRIMARY KEY NOT NULL REFERENCES plan_change(number),
  sessions INTEGER NOT NULL CHECK (sessions BETWEEN 1 AND 6),
  completed_at INTEGER NOT NULL
);`,
};
