import { z } from 'zod';
import { parseRows, requireRecord, type SqlConnection, type SqlExecutor, type SqlValue } from '@/lib/persistence';
import { recordWritesAllowed } from '@/store/record-lifecycle';
import { WorkoutsError } from '../workouts.errors';
import {
  progressionCacheEntrySchema, progressionCacheRowSchema, setEntryRowSchema, setEntrySchema, workoutSessionRowSchema, workoutSessionSchema,
  type ProgressionCacheEntry, type SetEntry, type WorkoutSession,
} from '../workouts.schemas';

export interface SessionFilter {
  templateId?: string;
  status?: 'active' | 'finished';
  /** Inclusive lower bound on started_at. */
  startedFromMs?: number;
  /** Exclusive upper bound on started_at. */
  startedBeforeMs?: number;
  /** Default `desc` (newest first). */
  order?: 'asc' | 'desc';
}

export type SessionRange = Pick<SessionFilter, 'startedFromMs' | 'startedBeforeMs'>;

export interface SetFilter {
  sessionId?: string;
  sessionIds?: readonly string[];
  templateExerciseId?: string;
  exerciseId?: string;
  /** Inclusive lower bound on committed_at. */
  committedFromMs?: number;
  /** Exclusive upper bound on committed_at. */
  committedBeforeMs?: number;
}

/** What was skipped, by where it belongs. An unreadable session's own sets are not listed again. */
export interface UnreadableTraining {
  /** Completed sessions only: one that never counted, or was never finished, changes no figure. */
  sessions: { id: string; startedAt: number; deload: boolean }[];
  /** Sets of readable sessions. */
  sets: { sessionId: string; templateExerciseId: string; startedAt: number }[];
}

/** One `set_entry` row as stored, keyed by column. */
export type StoredSetRow = Readonly<Record<string, SqlValue>>;

export type SessionPatch = Partial<Pick<WorkoutSession, 'endedAt' | 'completed' | 'deload'>>;
export type SetPatch = Partial<Pick<SetEntry, 'index' | 'type' | 'loadKg' | 'reps' | 'editedAt'>>;

export function assertWorkoutWritesAllowed() {
  if (!recordWritesAllowed()) throw new WorkoutsError('recordWritesBlocked');
}

const addClause = (clauses: string[], params: SqlValue[], sql: string, value: SqlValue | undefined) => {
  if (value === undefined) return;
  clauses.push(sql); params.push(value);
};
const where = (clauses: readonly string[]) => (clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '');

/**
 * Plain data access over the training-log tables. Every write is validated first; reads validate rows
 * (lists skip and count invalid ones, single reads throw `invalidRows`). It owns no business rules:
 * start/log/finish/recompute orchestration belongs to the service, which composes these inside
 * {@link inWorkoutTransaction}.
 */
export function createWorkoutRepository(connection?: SqlConnection) {
  const db = () => connection ?? requireRecord();
  const read = async <T>(work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (error) {
      if (error instanceof WorkoutsError) throw error;
      throw new WorkoutsError('readFailed');
    }
  };
  const write = async <T>(work: () => Promise<T>): Promise<T> => {
    assertWorkoutWritesAllowed();
    try { return await work(); } catch (error) {
      if (error instanceof WorkoutsError) throw error;
      throw new WorkoutsError('writeFailed');
    }
  };
  const valid = <T>(schema: z.ZodType<T>, input: unknown): T => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new WorkoutsError('invalidState');
    return parsed.data;
  };
  const one = <T>(schema: z.ZodType<T>, raw: unknown): T | null => {
    if (raw === null || raw === undefined) return null;
    const { rows, skippedCount } = parseRows(schema, [raw]);
    if (skippedCount) throw new WorkoutsError('invalidRows', skippedCount);
    return rows[0] ?? null;
  };

  const repository = {
    async getSession(id: string): Promise<WorkoutSession | null> {
      return read(async () => one(workoutSessionRowSchema, await db().getFirst('SELECT * FROM workout_session WHERE id = ?', [id])));
    },
    async findActiveSession(): Promise<WorkoutSession | null> {
      return read(async () => one(workoutSessionRowSchema, await db().getFirst('SELECT * FROM workout_session WHERE ended_at IS NULL')));
    },
    async listSessions(filter: SessionFilter = {}) {
      return read(async () => {
        const clauses: string[] = []; const params: SqlValue[] = [];
        addClause(clauses, params, 'template_id = ?', filter.templateId);
        if (filter.status === 'active') clauses.push('ended_at IS NULL');
        if (filter.status === 'finished') clauses.push('ended_at IS NOT NULL');
        addClause(clauses, params, 'started_at >= ?', filter.startedFromMs);
        addClause(clauses, params, 'started_at < ?', filter.startedBeforeMs);
        const direction = filter.order === 'asc' ? 'ASC' : 'DESC';
        return parseRows(workoutSessionRowSchema, await db().getAll(
          `SELECT * FROM workout_session${where(clauses)} ORDER BY started_at ${direction}, id ${direction}`, params,
        ));
      });
    },
    /** Sessions started in the range (oldest first) and their sets (by commit time), with what was skipped (DATA-6), in one read of each table. */
    async readTraining({ startedFromMs, startedBeforeMs }: SessionRange = {}): Promise<{ sessions: WorkoutSession[]; sets: SetEntry[]; unreadable: UnreadableTraining }> {
      return read(async () => {
        const clauses: string[] = []; const params: SqlValue[] = [];
        addClause(clauses, params, 'started_at >= ?', startedFromMs);
        addClause(clauses, params, 'started_at < ?', startedBeforeMs);
        const storedSessions = await db().getAll<{ id: string; started_at: number; completed: number; deload: number }>(
          `SELECT * FROM workout_session${where(clauses)} ORDER BY started_at, id`, params);
        const storedSets = await db().getAll<{ id: string; session_id: string; template_exercise_id: string }>(
          `SELECT * FROM set_entry${clauses.length ? ` WHERE session_id IN (SELECT id FROM workout_session${where(clauses)})` : ''} ORDER BY committed_at, set_index, id`, params);
        const sessions = parseRows(workoutSessionRowSchema, storedSessions).rows;
        const sets = parseRows(setEntryRowSchema, storedSets).rows;
        const startOf = new Map(sessions.map((session) => [session.id, session.startedAt]));
        const readableSets = new Set(sets.map((set) => set.id));
        return {
          sessions, sets,
          unreadable: {
            sessions: storedSessions.filter((row) => row.completed === 1 && !startOf.has(row.id))
              .map((row) => ({ id: row.id, startedAt: row.started_at, deload: row.deload === 1 })),
            sets: storedSets.flatMap((row) => {
              const startedAt = startOf.get(row.session_id);
              return startedAt === undefined || readableSets.has(row.id) ? []
                : [{ sessionId: row.session_id, templateExerciseId: row.template_exercise_id, startedAt }];
            }),
          },
        };
      });
    },
    /** The sessions and sets that `listSessions` and `listSets` skip, for sessions started in the range. */
    async listUnreadable(range: SessionRange = {}): Promise<UnreadableTraining> {
      return (await repository.readTraining(range)).unreadable;
    },
    /**
     * Completed Deload sessions since `sinceMs`, by the stored flags alone, so one that can't be read counts too.
     * When its start is the damaged value, its end places it.
     */
    async countCompletedDeloads(sinceMs: number): Promise<number> {
      return read(async () => (await db().getFirst<{ done: number }>(
        'SELECT count(*) AS done FROM workout_session WHERE completed = 1 AND deload = 1 AND (started_at >= ? OR (started_at < 0 AND ended_at >= ?))', [sinceMs, sinceMs],
      ))?.done ?? 0);
    },
    /** By the stored type alone, so a working set that can't be read counts too: the table allows no type but the two (TRN-2, TRN-4). */
    async hasWorkingSet(sessionId: string): Promise<boolean> {
      return read(async () => await db().getFirst("SELECT id FROM set_entry WHERE session_id = ? AND type = 'working'", [sessionId]) !== null);
    },
    /**
     * At most one session may be active; a second is `activeSessionExists`. An unreadable active one can't be resumed,
     * so it doesn't count: it is closed as not completed, which frees the slot and keeps its row and sets (DATA-6).
     */
    async insertSession(input: WorkoutSession): Promise<void> {
      const session = valid(workoutSessionSchema, input);
      return write(async () => {
        if (session.endedAt === null) {
          const active = await db().getFirst('SELECT * FROM workout_session WHERE ended_at IS NULL');
          if (active && workoutSessionRowSchema.safeParse(active).success) throw new WorkoutsError('activeSessionExists');
          if (active) await db().run('UPDATE workout_session SET ended_at = started_at WHERE ended_at IS NULL');
        }
        await db().run(
          'INSERT INTO workout_session (id, template_id, started_at, ended_at, completed, deload, prescription_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [session.id, session.templateId, session.startedAt, session.endedAt, session.completed ? 1 : 0, session.deload ? 1 : 0, JSON.stringify(session.prescription)],
        );
      });
    },
    async updateSession(id: string, patch: SessionPatch): Promise<WorkoutSession> {
      return write(async () => {
        const current = one(workoutSessionRowSchema, await db().getFirst('SELECT * FROM workout_session WHERE id = ?', [id]));
        if (!current) throw new WorkoutsError('notFound');
        const next = valid(workoutSessionSchema, { ...current, ...patch });
        await db().run('UPDATE workout_session SET ended_at = ?, completed = ?, deload = ? WHERE id = ?',
          [next.endedAt, next.completed ? 1 : 0, next.deload ? 1 : 0, id]);
        return next;
      });
    },
    /** Removes the session and its set entries. Returns false when it did not exist. */
    async deleteSession(id: string): Promise<boolean> {
      return write(async () => {
        await db().run('DELETE FROM set_entry WHERE session_id = ?', [id]);
        return (await db().getFirst('DELETE FROM workout_session WHERE id = ? RETURNING id', [id])) !== null;
      });
    },

    async getSet(id: string): Promise<SetEntry | null> {
      return read(async () => one(setEntryRowSchema, await db().getFirst('SELECT * FROM set_entry WHERE id = ?', [id])));
    },
    /** Chronological by commit time. */
    async listSets(filter: SetFilter = {}) {
      return read(async () => {
        const clauses: string[] = []; const params: SqlValue[] = [];
        addClause(clauses, params, 'session_id = ?', filter.sessionId);
        if (filter.sessionIds) {
          if (!filter.sessionIds.length) return { rows: [] as SetEntry[], skippedCount: 0 };
          clauses.push(`session_id IN (${filter.sessionIds.map(() => '?').join(', ')})`);
          params.push(...filter.sessionIds);
        }
        addClause(clauses, params, 'template_exercise_id = ?', filter.templateExerciseId);
        addClause(clauses, params, 'exercise_id = ?', filter.exerciseId);
        addClause(clauses, params, 'committed_at >= ?', filter.committedFromMs);
        addClause(clauses, params, 'committed_at < ?', filter.committedBeforeMs);
        return parseRows(setEntryRowSchema, await db().getAll(
          `SELECT * FROM set_entry${where(clauses)} ORDER BY committed_at ASC, set_index ASC, id ASC`, params,
        ));
      });
    },
    /** The stored rows that `listSets` skips, for putting them back exactly as they were. */
    async listUnreadableSetRows(sessionId: string): Promise<StoredSetRow[]> {
      return read(async () => (await db().getAll<StoredSetRow>('SELECT * FROM set_entry WHERE session_id = ? ORDER BY committed_at, id', [sessionId]))
        .filter((row) => !setEntryRowSchema.safeParse(row).success));
    },
    /** Unvalidated on purpose: only for rows from `listUnreadableSetRows`, so an undo loses nothing (DATA-6). */
    async restoreSetRow(row: StoredSetRow): Promise<void> {
      const columns = Object.keys(row);
      return write(async () => { await db().run(`INSERT INTO set_entry (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row)); });
    },
    async insertSet(input: SetEntry): Promise<void> {
      const entry = valid(setEntrySchema, input);
      return write(async () => {
        if (!await db().getFirst('SELECT id FROM workout_session WHERE id = ?', [entry.sessionId])) throw new WorkoutsError('notFound');
        await db().run(
          'INSERT INTO set_entry (id, session_id, template_exercise_id, exercise_id, set_index, type, load_kg, reps, committed_at, edited_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [entry.id, entry.sessionId, entry.templateExerciseId, entry.exerciseId, entry.index, entry.type, entry.loadKg, entry.reps, entry.committedAt, entry.editedAt],
        );
      });
    },
    async updateSet(id: string, patch: SetPatch): Promise<SetEntry> {
      return write(async () => {
        const current = one(setEntryRowSchema, await db().getFirst('SELECT * FROM set_entry WHERE id = ?', [id]));
        if (!current) throw new WorkoutsError('notFound');
        const next = valid(setEntrySchema, { ...current, ...patch });
        await db().run('UPDATE set_entry SET set_index = ?, type = ?, load_kg = ?, reps = ?, edited_at = ? WHERE id = ?',
          [next.index, next.type, next.loadKg, next.reps, next.editedAt, id]);
        return next;
      });
    },
    async deleteSet(id: string): Promise<boolean> {
      return write(async () => (await db().getFirst('DELETE FROM set_entry WHERE id = ? RETURNING id', [id])) !== null);
    },

    async getProgression(templateExerciseId: string): Promise<ProgressionCacheEntry | null> {
      return read(async () => one(progressionCacheRowSchema, await db().getFirst('SELECT * FROM progression_cache WHERE template_exercise_id = ?', [templateExerciseId])));
    },
    async listProgression() {
      return read(async () => parseRows(progressionCacheRowSchema, await db().getAll('SELECT * FROM progression_cache ORDER BY template_exercise_id')));
    },
    /** Insert or replace the single cache row of a Template Exercise. */
    async putProgression(input: ProgressionCacheEntry): Promise<void> {
      const entry = valid(progressionCacheEntrySchema, input);
      return write(async () => {
        await db().run(
          `INSERT INTO progression_cache (template_exercise_id, recommended_sets_json, stall_json, source_session_ids_json, updated_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(template_exercise_id) DO UPDATE SET recommended_sets_json = excluded.recommended_sets_json,
  stall_json = excluded.stall_json, source_session_ids_json = excluded.source_session_ids_json, updated_at = excluded.updated_at`,
          [entry.templateExerciseId, JSON.stringify(entry.recommendedSets), JSON.stringify(entry.stallCounters), JSON.stringify(entry.sourceSessionIds), entry.updatedAt],
        );
      });
    },
    async deleteProgression(templateExerciseId: string): Promise<void> {
      return write(async () => { await db().run('DELETE FROM progression_cache WHERE template_exercise_id = ?', [templateExerciseId]); });
    },
    async clearProgression(): Promise<void> {
      return write(async () => { await db().run('DELETE FROM progression_cache'); });
    },
  };
  return repository;
}
export type WorkoutRepository = ReturnType<typeof createWorkoutRepository>;

/**
 * One atomic unit. The callback receives a repository bound to the transaction connection and that
 * connection itself, so other features' repositories (for example the plan store) can join the same
 * transaction. Nested transactions are unsupported. Any failure rolls everything back and surfaces as
 * a typed `WorkoutsError`; nothing is observable as saved before the callback resolves.
 */
export async function inWorkoutTransaction<T>(
  work: (repository: WorkoutRepository, tx: SqlConnection) => Promise<T>,
  executor?: SqlExecutor,
): Promise<T> {
  assertWorkoutWritesAllowed();
  try {
    return await Promise.resolve().then(() => (executor ?? requireRecord()).transaction(async (tx) => {
      assertWorkoutWritesAllowed();
      return work(createWorkoutRepository(tx), tx);
    }));
  } catch (error) {
    if (error instanceof WorkoutsError) throw error;
    throw new WorkoutsError('writeFailed');
  }
}
