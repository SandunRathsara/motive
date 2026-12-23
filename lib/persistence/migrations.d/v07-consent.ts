import type { Migration } from '../migrations';

/**
 * Slice 7: append-only Consent, ordered by `id`. A revoke appends a copy of the grant with `revoked_at` set;
 * times are never ordered against each other, because a changed device clock must not block a revoke.
 */
export const consentMigration: Migration = {
  version: 7,
  sql: `CREATE TABLE consent (
  id INTEGER PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('foodRecognition', 'aiCoach')),
  provider TEXT NOT NULL CHECK (length(provider) > 0),
  terms_version TEXT NOT NULL CHECK (length(terms_version) > 0),
  granted_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX consent_kind ON consent(kind, id);
CREATE TRIGGER consent_no_update BEFORE UPDATE ON consent BEGIN SELECT RAISE(ABORT, 'consent is append-only'); END;
CREATE TRIGGER consent_no_delete BEFORE DELETE ON consent BEGIN SELECT RAISE(ABORT, 'consent is append-only'); END;`,
};
