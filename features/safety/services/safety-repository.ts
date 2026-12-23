import type { DataWarningSignId, WarningSignId } from '@/lib/contracts/warning-signs';
import { parseRows, type SqlConnection } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { warningSignTier } from '../safety.catalogue';
import { SafetyError } from '../safety.errors';
import { episodeRowSchema, escalationRowSchema, openEpisodeRowSchema, type EscalationSource } from '../safety.schemas';
import type { DataSignParameters } from '../safety.types';

export function assertSafetyWritesAllowed(): void {
  if (!recordWritesAllowed()) throw new SafetyError('recordWritesBlocked');
}

// SQLite generates UUIDs: Hermes need not implement Web Crypto.
const newIdSql = `SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
  substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', abs(random() % 4) + 1, 1) ||
  substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))) AS id`;

/** Every caller passes its transaction connection, so a multi-statement change commits as one. */
export function createSafetyRepository(db: SqlConnection) {
  async function newId(): Promise<string> {
    const row = await db.getFirst<{ id: string }>(newIdSql);
    if (!row) throw new SafetyError('writeFailed');
    return row.id;
  }
  return {
    async insertEscalation(sign: WarningSignId, source: EscalationSource, occurredAt: number): Promise<string> {
      assertSafetyWritesAllowed();
      const id = await newId();
      await db.run('INSERT INTO escalation (id, warning_sign, tier, source, occurred_at, overridden) VALUES (?, ?, ?, ?, ?, 0)',
        [id, sign, warningSignTier[sign], source, occurredAt]);
      return id;
    },
    /** Only text cards can be overridden (SAFE-4); a data sign's row counts as not found. */
    async setOverridden(id: string): Promise<void> {
      assertSafetyWritesAllowed();
      const row = await db.getFirst<{ id: string }>("SELECT id FROM escalation WHERE id = ? AND source IN ('chatMatcher', 'chatModel', 'foodText')", [id]);
      if (!row) throw new SafetyError('escalationNotFound');
      await db.run('UPDATE escalation SET overridden = 1 WHERE id = ?', [id]);
    },
    async listEscalations() {
      return parseRows(escalationRowSchema, await db.getAll('SELECT * FROM escalation ORDER BY occurred_at, id'));
    },
    /** Never its details: an episode whose stored parameters are unreadable is still open, and a refresh repairs it. */
    async findOpenEpisode(sign: DataWarningSignId): Promise<{ id: string; dismissed: boolean } | null> {
      const row = await db.getFirst<{ id: string; dismissed: number }>(
        'SELECT id, dismissed_at IS NOT NULL AS dismissed FROM data_warning_episode WHERE warning_sign = ? AND cleared_at IS NULL', [sign]);
      return row && { id: row.id, dismissed: row.dismissed === 1 };
    },
    async openEpisode(sign: DataWarningSignId, parameters: DataSignParameters | null, raisedAt: number): Promise<void> {
      assertSafetyWritesAllowed();
      await db.run('INSERT INTO data_warning_episode (id, warning_sign, raised_at, cleared_at, dismissed_at, parameters_json) VALUES (?, ?, ?, NULL, NULL, ?)',
        [await newId(), sign, raisedAt, JSON.stringify(parameters)]);
    },
    async refreshEpisode(id: string, parameters: DataSignParameters | null): Promise<void> {
      assertSafetyWritesAllowed();
      await db.run('UPDATE data_warning_episode SET parameters_json = ? WHERE id = ?', [JSON.stringify(parameters), id]);
    },
    async clearEpisode(id: string, clearedAt: number): Promise<void> {
      assertSafetyWritesAllowed();
      await db.run('UPDATE data_warning_episode SET cleared_at = ? WHERE id = ?', [clearedAt, id]);
    },
    /** Dismissing twice, or after the condition cleared, changes nothing. */
    async dismissEpisode(id: string, dismissedAt: number): Promise<void> {
      assertSafetyWritesAllowed();
      await db.run('UPDATE data_warning_episode SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL', [dismissedAt, id]);
    },
    async listEpisodes() {
      return parseRows(episodeRowSchema, await db.getAll('SELECT * FROM data_warning_episode ORDER BY raised_at, id'));
    },
    async listOpenEpisodes() {
      return parseRows(openEpisodeRowSchema, await db.getAll('SELECT id, warning_sign, parameters_json FROM data_warning_episode WHERE cleared_at IS NULL AND dismissed_at IS NULL ORDER BY raised_at, id'));
    },
  };
}
export type SafetyRepository = ReturnType<typeof createSafetyRepository>;
