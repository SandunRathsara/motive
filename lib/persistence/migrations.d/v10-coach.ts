import type { Migration } from '../migrations';

/**
 * Slice 11: Coach Thread and Coach Message. `kind` says which columns a message carries. Plan Change numbers,
 * escalation ids and cited sources are plain references without foreign keys, because a cited source may be deleted.
 */
export const coachMigration: Migration = {
  version: 10,
  sql: `CREATE TABLE coach_thread (
  id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  plan_change_number INTEGER CHECK (plan_change_number IS NULL OR plan_change_number > 0),
  closed_at INTEGER,
  closed_by_escalation INTEGER NOT NULL DEFAULT 0 CHECK (closed_by_escalation IN (0, 1)),
  CHECK (closed_by_escalation = 0 OR closed_at IS NOT NULL)
);
CREATE INDEX coach_thread_created_at ON coach_thread(created_at);
CREATE TABLE coach_message (
  id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL REFERENCES coach_thread(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position > 0),
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'answer', 'fallback', 'escalation')),
  text TEXT NOT NULL CHECK (length(text) > 0),
  created_at INTEGER NOT NULL,
  send_state TEXT CHECK (send_state IN ('sending', 'sent', 'notSentMatched', 'notSentFailed')),
  citations_json TEXT,
  insufficient_data INTEGER CHECK (insufficient_data IN (0, 1)),
  fallback_reason TEXT,
  warning_sign TEXT,
  escalation_source TEXT CHECK (escalation_source IN ('chatMatcher', 'chatModel')),
  escalation_id TEXT,
  overridden INTEGER CHECK (overridden IN (0, 1)),
  UNIQUE (thread_id, position),
  CHECK ((kind = 'owner') = (send_state IS NOT NULL)),
  CHECK ((kind = 'answer') = (citations_json IS NOT NULL) AND (kind = 'answer') = (insufficient_data IS NOT NULL)),
  CHECK ((kind = 'fallback') = (fallback_reason IS NOT NULL)),
  CHECK ((kind = 'escalation') = (warning_sign IS NOT NULL) AND (kind = 'escalation') = (escalation_source IS NOT NULL)
    AND (kind = 'escalation') = (overridden IS NOT NULL) AND (kind = 'escalation' OR escalation_id IS NULL))
);`,
};
