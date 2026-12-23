import type { Migration } from '../migrations';

/**
 * Issue 32: Profile editing. `age` is the age as recorded, and `age_recorded_at` is when that was, so the
 * current age can be derived (ONB-5). The table is rebuilt because SQLite cannot add a NOT NULL column
 * without a default, and a default date would silently produce a wrong age.
 */
export const profileEditMigration: Migration = {
  version: 11,
  sql: `CREATE TABLE profile_v11 (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sex TEXT NOT NULL,
  age INTEGER NOT NULL,
  age_recorded_at INTEGER NOT NULL,
  height_cm REAL NOT NULL,
  activity_level REAL NOT NULL,
  weight_kg REAL NOT NULL,
  weight_origin_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
INSERT INTO profile_v11 (id, sex, age, age_recorded_at, height_cm, activity_level, weight_kg, weight_origin_json, created_at)
SELECT id, sex, age, created_at, height_cm, activity_level, weight_kg, weight_origin_json, created_at FROM profile;
DROP TABLE profile;
ALTER TABLE profile_v11 RENAME TO profile;`,
};
