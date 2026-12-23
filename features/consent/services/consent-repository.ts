import { parseRows, type SqlConnection } from '@/lib/persistence';
import { consentRowSchema, type ConsentKind, type ConsentRecord } from '../consent.schemas';

/** Append-only: there is no update or delete, and the table's triggers refuse both. */
export function createConsentRepository(db: SqlConnection) {
  return {
    /** An unreadable latest row is null, never an older grant. */
    async latest(kind: ConsentKind): Promise<ConsentRecord | null> {
      return parseRows(consentRowSchema, await db.getAll('SELECT * FROM consent WHERE kind = ? ORDER BY id DESC LIMIT 1', [kind])).rows[0] ?? null;
    },
    async append({ kind, provider, termsVersion, grantedAt, revokedAt }: Omit<ConsentRecord, 'id'>): Promise<void> {
      await db.run('INSERT INTO consent (kind, provider, terms_version, granted_at, revoked_at) VALUES (?, ?, ?, ?, ?)',
        [kind, provider, termsVersion, grantedAt, revokedAt]);
    },
    async list() { return parseRows(consentRowSchema, await db.getAll('SELECT * FROM consent ORDER BY id')); },
  };
}
