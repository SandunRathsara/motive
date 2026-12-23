import { createPlanRepository } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { createWorkoutRepository, starterTrainingProgram } from '@/features/workouts';
import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';

/** Test-only: a migrated record, onboarded at `onboardedAt` unless it is null. */
export async function openCoachRecord(onboardedAt: number | null): Promise<SqlExecutor> {
  const db = nodeExecutor();
  await db.exec('PRAGMA foreign_keys = ON');
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
  if (onboardedAt === null) return db;
  await createProfileRepository(db).insert({ sex: 'male', age: 35, heightCm: 180, activityLevel: 1.5, weightKg: 80, weightOrigin: { kind: 'typed' }, createdAt: onboardedAt });
  const plans = createPlanRepository(db);
  await plans.insertStartingEstimate({ valueKcal: 2632.5, createdAt: onboardedAt });
  await plans.insertInitial({
    goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2250, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
    weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
  }, onboardedAt);
  return db;
}

/** One session of the first starter template with a single working set, finished or still running. */
export async function seedCoachSession(db: SqlExecutor, id: string, startedAt: number, state: 'completed' | 'active' = 'completed') {
  const repository = createWorkoutRepository(db);
  const [template] = starterTrainingProgram.rotation, [exercise] = template.exercises;
  const finished = state === 'completed';
  await repository.insertSession({
    id, templateId: template.id, startedAt, endedAt: finished ? startedAt + 3_600_000 : null, completed: finished, deload: false,
    prescription: { templateName: template.name, exercises: template.exercises },
  });
  await repository.insertSet({
    id: `${id}-set`, sessionId: id, templateExerciseId: exercise.id, exerciseId: exercise.exerciseId, index: 0, type: 'working',
    loadKg: 62.5, reps: 8, committedAt: startedAt + 60_000, editedAt: null,
  });
}
