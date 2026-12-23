import type { Migration } from '../migrations';

/**
 * Slice 8: Escalation and Data Warning Episode (SAFE-6, SAFE-8). An escalation stores no message text and
 * no reference to its source. At most one episode per data Warning Sign is open at a time.
 */
export const safetyMigration: Migration = {
  version: 5,
  sql: `CREATE TABLE escalation (
  id TEXT PRIMARY KEY NOT NULL,
  warning_sign TEXT NOT NULL CHECK (warning_sign IN ('chestPain', 'fainting', 'severeBreathlessness', 'selfHarm', 'disorderedEating', 'medicalQuestion', 'suddenWeightChange', 'sustainedUnderFloor')),
  tier TEXT NOT NULL CHECK (tier IN ('urgent', 'clinician')),
  source TEXT NOT NULL CHECK (source IN ('chatMatcher', 'chatModel', 'foodText', 'weightData', 'underFloorData')),
  occurred_at INTEGER NOT NULL,
  overridden INTEGER NOT NULL DEFAULT 0 CHECK (overridden IN (0, 1)),
  CHECK (overridden = 0 OR source IN ('chatMatcher', 'chatModel', 'foodText'))
);
CREATE INDEX escalation_occurred_at ON escalation(occurred_at);
CREATE TABLE data_warning_episode (
  id TEXT PRIMARY KEY NOT NULL,
  warning_sign TEXT NOT NULL CHECK (warning_sign IN ('suddenWeightChange', 'sustainedUnderFloor')),
  raised_at INTEGER NOT NULL,
  cleared_at INTEGER,
  dismissed_at INTEGER,
  parameters_json TEXT NOT NULL
);
CREATE UNIQUE INDEX data_warning_episode_one_open ON data_warning_episode(warning_sign) WHERE cleared_at IS NULL;`,
};
