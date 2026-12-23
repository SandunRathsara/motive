import type { PlanChangeKindDefinition, PlanChangeReviewInput } from '@/lib/contracts/plan-change';
import { getHealthEvidenceContext } from '@/features/health';
import { createPlanRepository, notifyPlanChangesCommitted, submitReviewIn, type PlanVersion } from '@/features/plan';
import type { SqlConnection, SqlExecutor } from '@/lib/persistence';
import { deviceOffset, type OffsetAt } from '@/lib/utils/time';
import { getExerciseById } from '../workouts.content';
import { evaluateDeload } from '../workouts.deload';
import { WorkoutsError } from '../workouts.errors';
import { evaluateFrequency } from '../workouts.frequency';
import {
  deloadSnapshotSchema, explainDeload, explainFrequency, frequencySnapshotSchema, type DeloadHealthContext, type DeloadSnapshot, type FrequencySnapshot,
} from '../workouts.plan-changes';
import { closedTrainingWeeks, completedCountsByWeek, trainingWeekBounds } from '../workouts.schedule';
import { activeDeload } from './deload-state';
import { loadEverySession, loadSessions, stallHistoryOf } from './session-reads';
import { createWorkoutRepository, inWorkoutTransaction } from './workout-repository';

/** Newest first; the last one is Plan v1. */
async function readVersions(tx: SqlConnection): Promise<PlanVersion[]> {
  const versions = await createPlanRepository(tx).listVersions();
  if (versions.skippedCount) throw new WorkoutsError('invalidRows', versions.skippedCount);
  return versions.rows;
}

/** Context only: a Health problem never stops a training review (TRN-11). */
async function healthContext(tx: SqlConnection, now: number): Promise<DeloadHealthContext | null> {
  try {
    const { label, asOf, sleep, hrv, restingHeartRate } = await getHealthEvidenceContext({ now }, tx);
    return { label, asOf, sleep, hrv, restingHeartRate };
  } catch { return null; }
}

/**
 * The weekly training review and its two kinds (TRN-10). Everything reads through the caller's transaction,
 * from the local record only, so it runs offline.
 */
export function createTrainingReview(options: { connection?: SqlExecutor; offsetAt?: OffsetAt } = {}) {
  const offsetAt = options.offsetAt ?? deviceOffset;

  const frequencyKind: PlanChangeKindDefinition<FrequencySnapshot> = {
    id: 'frequency', snapshotSchema: frequencySnapshotSchema, fields: ['weeklySessionTarget'], supersededByFields: ['weeklySessionTarget'],
    async evaluate(tx, now) {
      const versions = await readVersions(tx);
      const first = versions.at(-1);
      if (!first) return { status: 'noFire', reason: 'noPlan' };
      const counts = completedCountsByWeek(await loadEverySession(createWorkoutRepository(tx)), offsetAt);
      const evaluation = evaluateFrequency({
        currentTarget: versions[0].snapshot.weeklySessionTarget,
        weeks: closedTrainingWeeks(first.createdAt, now, offsetAt).filter((week) => week.startMs >= first.createdAt).map((week) => ({
          weekStartDay: week.startDay, completed: counts[week.startDay] ?? 0,
          // The target in effect at the week's start (PLAN-7).
          target: (versions.find((version) => version.createdAt <= week.startMs) ?? first).snapshot.weeklySessionTarget,
        })),
      });
      if (evaluation.status === 'noFire') return evaluation;
      const { candidate } = evaluation;
      return { status: 'candidate', candidate: {
        ...candidate, snapshot: { version: 1, ...candidate.snapshot, programStartedAt: first.createdAt, proposedTarget: candidate.after ?? 0 },
      } };
    },
    explain: explainFrequency,
  };

  const deloadKind: PlanChangeKindDefinition<DeloadSnapshot> = {
    // No user edit supersedes a pending Deload, only the next training review (PLAN-3).
    id: 'deload', snapshotSchema: deloadSnapshotSchema, fields: ['deload'], supersededByFields: [],
    async evaluate(tx, now) {
      const plan = (await readVersions(tx))[0]?.snapshot;
      if (!plan) return { status: 'noFire', reason: 'noPlan' };
      const history = stallHistoryOf(plan.trainingProgram, await loadSessions(createWorkoutRepository(tx)));
      const evaluation = evaluateDeload({
        exercises: history.map((entry) => ({ ...entry, name: getExerciseById(entry.exerciseId)?.name ?? entry.exerciseId })),
        weeklyTarget: plan.weeklySessionTarget, active: await activeDeload(tx, plan) !== null, lastDeloadAt: plan.deload?.appliedAt ?? null, now,
      });
      if (evaluation.status === 'noFire') return evaluation;
      const { candidate } = evaluation;
      // The decision is made; Health is attached afterwards, as context (TRN-11).
      return { status: 'candidate', candidate: { ...candidate, snapshot: { version: 1, ...candidate.snapshot, health: await healthContext(tx, now) } } };
    },
    explain: explainDeload,
    /** Nothing is left to end early once every session is done. */
    async canRevert(tx, change) {
      const plan = (await readVersions(tx))[0]?.snapshot;
      return plan !== undefined && (await activeDeload(tx, plan))?.changeNumber === change.number;
    },
  };

  const kinds: readonly PlanChangeKindDefinition[] = [deloadKind, frequencyKind];

  /** Reviews the training week that closed last, once; earlier unreviewed weeks are never replayed. Returns whether it ran. */
  async function reviewIn(tx: SqlConnection, now: number): Promise<boolean> {
    const first = (await readVersions(tx)).at(-1);
    const closed = trainingWeekBounds(trainingWeekBounds(now, offsetAt).startMs - 1, offsetAt);
    // No week has closed since the plan began.
    if (!first || first.createdAt >= closed.endMs) return false;
    if (await tx.getFirst('SELECT week_start_day FROM training_review WHERE week_start_day = ?', [closed.startDay])) return false;
    const inputs: PlanChangeReviewInput[] = [];
    for (const kind of kinds) inputs.push({ kind: kind.id, evaluation: await kind.evaluate(tx, now) });
    const outcomes = await submitReviewIn(tx, inputs, now);
    await tx.run('INSERT INTO training_review (week_start_day, ran_at, outcomes_json) VALUES (?, ?, ?)', [closed.startDay, now, JSON.stringify(outcomes)]);
    return true;
  }

  return {
    kinds, reviewIn,
    async runIfDue(now: number): Promise<void> {
      if (await inWorkoutTransaction((_repository, tx) => reviewIn(tx, now), options.connection)) notifyPlanChangesCommitted();
    },
  };
}

const trainingReview = createTrainingReview();
/** Registered by `features/reviews`. */
export const trainingPlanChangeKinds = trainingReview.kinds;
export const trainingOpenReview = { key: 'training' as const, runIfDue: trainingReview.runIfDue };
/** For back-dated verification seeds that run a real review at a past time. */
export const reviewTrainingIn = trainingReview.reviewIn;
