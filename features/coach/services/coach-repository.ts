import type { z } from 'zod';
import { parseRows, requireRecord, type SqlConnection, type SqlExecutor } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { CoachError } from '../coach.errors';
import {
  coachMessageRowSchema, coachMessageSchema, coachThreadRowSchema, coachThreadSchema, coachThreadSummaryRowSchema,
  type CoachMessage, type CoachThread, type SendState,
} from '../coach.schemas';

type NewMessage<M> = M extends CoachMessage ? Omit<M, 'position'> : never;

function assertWritesAllowed() { if (!recordWritesAllowed()) throw new CoachError('recordWritesBlocked'); }

/** Plain data access over the two chat tables. It owns no rules; the coach service composes it inside one transaction. */
export function createCoachRepository(connection?: SqlConnection) {
  const db = () => connection ?? requireRecord();
  const read = async <T>(work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (error) { throw error instanceof CoachError ? error : new CoachError('readFailed'); }
  };
  const write = async (work: () => Promise<void>): Promise<void> => {
    assertWritesAllowed();
    try { await work(); } catch (error) { throw error instanceof CoachError ? error : new CoachError('writeFailed'); }
  };
  const valid = <T>(schema: z.ZodType<T>, input: unknown): T => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new CoachError('invalidState');
    return parsed.data;
  };
  const one = <T>(schema: z.ZodType<T>, raw: unknown): T | null => {
    if (raw === null || raw === undefined) return null;
    const { rows, skippedCount } = parseRows(schema, [raw]);
    if (skippedCount) throw new CoachError('readFailed');
    return rows[0] ?? null;
  };
  return {
    getThread: (id: string) => read(async () => one(coachThreadRowSchema, await db().getFirst('SELECT * FROM coach_thread WHERE id = ?', [id]))),
    latestThread: () => read(async () => one(coachThreadRowSchema, await db().getFirst('SELECT * FROM coach_thread ORDER BY created_at DESC, id DESC LIMIT 1'))),
    listThreads: () => read(async () => parseRows(coachThreadRowSchema, await db().getAll('SELECT * FROM coach_thread ORDER BY created_at, id'))),
    /** Newest first, with the opening question. */
    listSummaries: () => read(async () => parseRows(coachThreadSummaryRowSchema, await db().getAll(
      `SELECT id, created_at, plan_change_number, closed_by_escalation,
  (SELECT text FROM coach_message WHERE thread_id = coach_thread.id AND kind = 'owner' ORDER BY position LIMIT 1) AS first_question
FROM coach_thread ORDER BY created_at DESC, id DESC`,
    ))),
    getMessage: (id: string) => read(async () => one(coachMessageRowSchema, await db().getFirst('SELECT * FROM coach_message WHERE id = ?', [id]))),
    /** Chronological; every thread when no id is given. */
    listMessages: (threadId?: string) => read(async () => parseRows(coachMessageRowSchema, await db().getAll(
      `SELECT * FROM coach_message${threadId === undefined ? '' : ' WHERE thread_id = ?'} ORDER BY thread_id, position`, threadId === undefined ? [] : [threadId],
    ))),

    insertThread: (input: CoachThread) => write(async () => {
      const thread = valid(coachThreadSchema, input);
      await db().run('INSERT INTO coach_thread (id, created_at, plan_change_number, closed_at, closed_by_escalation) VALUES (?, ?, ?, ?, ?)',
        [thread.id, thread.createdAt, thread.planChangeNumber, thread.closedAt, thread.closedByEscalation ? 1 : 0]);
    }),
    /** Appends after the thread's last message. */
    appendMessage: (input: NewMessage<CoachMessage>) => write(async () => {
      const last = await db().getFirst<{ position: number | null }>('SELECT MAX(position) AS position FROM coach_message WHERE thread_id = ?', [input.threadId]);
      const message = valid(coachMessageSchema, { ...input, position: (last?.position ?? 0) + 1 });
      const answer = message.kind === 'answer' ? message : null, escalation = message.kind === 'escalation' ? message : null;
      await db().run(
        `INSERT INTO coach_message (id, thread_id, position, kind, text, created_at, send_state, citations_json, insufficient_data,
  fallback_reason, warning_sign, escalation_source, escalation_id, overridden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [message.id, message.threadId, message.position, message.kind, message.text, message.createdAt, message.kind === 'owner' ? message.sendState : null,
          answer && JSON.stringify(answer.citations), answer && (answer.insufficientData ? 1 : 0), message.kind === 'fallback' ? message.reason : null,
          escalation && escalation.sign, escalation && escalation.source, escalation && escalation.escalationId, escalation && (escalation.overridden ? 1 : 0)],
      );
    }),
    setSendState: (id: string, state: SendState) => write(() => db().run("UPDATE coach_message SET send_state = ? WHERE id = ? AND kind = 'owner'", [state, id])),
    markOverridden: (id: string) => write(() => db().run("UPDATE coach_message SET overridden = 1 WHERE id = ? AND kind = 'escalation'", [id])),
    /** A text escalation closes its thread (SAFE-4); the override reopens it (D6). */
    setClosedByEscalation: (id: string, closedAt: number | null) => write(() =>
      db().run('UPDATE coach_thread SET closed_at = ?, closed_by_escalation = ? WHERE id = ?', [closedAt, closedAt === null ? 0 : 1, id])),
  };
}
export type CoachRepository = ReturnType<typeof createCoachRepository>;

/** One atomic unit; nothing is observable as saved before it resolves. Nested transactions are unsupported. */
export async function inCoachTransaction<T>(work: (repository: CoachRepository) => Promise<T>, executor?: SqlExecutor): Promise<T> {
  assertWritesAllowed();
  try {
    return await (executor ?? requireRecord()).transaction(async (tx) => {
      assertWritesAllowed();
      return work(createCoachRepository(tx));
    });
  } catch (error) { throw error instanceof CoachError ? error : new CoachError('writeFailed'); }
}

/** Local ids only need to be unique; Hermes isn't assumed to provide Web Crypto. */
export function createCoachId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    return (char === 'x' ? value : (value & 3) | 8).toString(16);
  });
}
