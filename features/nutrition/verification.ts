import { createPlanRepository } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { createWorkoutRepository, type SessionTemplate } from '@/features/workouts';
import type { SeedFoodEntries, VerificationScenario } from '@/lib/contracts/verification-scenario';
import type { SqlConnection } from '@/lib/persistence';
import { dayKey } from '@/lib/utils/time';
import { NutritionReviewError } from './nutrition.errors';
import { fixtureDays, fixtureProfile, fixtureStartingEstimateKcal, nutritionFixtures, type NutritionFixture } from './nutrition.fixtures';
import { reviewWindow, shiftDay } from './nutrition.rules';
import { createNutritionRepository } from './services/nutrition-repository';

/** Kept out of the public index: only `features/verification` may import this module (§10b). */
type LocalTime = (daysAgo: number, hour: number) => number;
const daysAgoList = Array.from({ length: fixtureDays }, (_, index) => fixtureDays - index);

async function seedWeights(tx: SqlConnection, fixture: NutritionFixture, now: number, at: LocalTime) {
  for (const daysAgo of [...daysAgoList, 0]) {
    const kg = fixture.weightKg(daysAgo);
    if (kg === null) continue;
    const uuid = `00000000-0000-4000-8000-${String(daysAgo + 1).padStart(12, '0')}`;
    const time = Math.min(now, at(daysAgo, 7));
    await tx.run(`INSERT INTO health_sample (id, hk_uuid, type, start_ms, end_ms, value, unit, source_bundle_id, source_name, device_present, user_entered)
      VALUES (?, ?, 'bodyMass', ?, ?, ?, 'kg', 'dev.motive.verification', 'Verification scale', 0, 0)`, [uuid, uuid, time, time, kg]);
  }
}

/** Three sessions at one load, the last two under the rep range, so every exercise of the template stalls (TRN-6). */
async function seedStalledSessions(tx: SqlConnection, template: SessionTemplate, at: LocalTime) {
  const repository = createWorkoutRepository(tx);
  for (const [order, daysAgo] of [12, 9, 6].entries()) {
    const id = `nutrition-seed-session-${order + 1}`;
    const startedAt = at(daysAgo, 18);
    await repository.insertSession({
      id, templateId: template.id, startedAt, endedAt: startedAt + 3_600_000, completed: true, deload: false,
      prescription: { templateName: template.name, exercises: template.exercises },
    });
    let sets = 0;
    for (const exercise of template.exercises) {
      for (let index = 0; index < exercise.workingSets; index++) {
        sets += 1;
        await repository.insertSet({
          id: `${id}-${sets}`, sessionId: id, templateExerciseId: exercise.id, exerciseId: exercise.exerciseId, index, type: 'working',
          loadKg: 60, reps: Math.max(1, exercise.repRange.min - (order === 0 ? 0 : 1)), committedAt: startedAt + sets * 60_000, editedAt: null,
        });
      }
    }
  }
}

async function load(fixture: NutritionFixture, seedFood: SeedFoodEntries, tx: SqlConnection, now: number) {
  const today = dayKey(now);
  const at: LocalTime = (daysAgo, hour) => new Date(`${shiftDay(today, -daysAgo)}T${String(hour).padStart(2, '0')}:00:00`).getTime();
  const plans = createPlanRepository(tx);
  const current = (await plans.listVersions()).rows[0];
  if (!current) throw new NutritionReviewError('invalidRecord');
  const createdAt = at(fixtureDays, 12);

  // The onboarded record is rewritten as if setup had happened three weeks ago with the fixture's inputs.
  await tx.run('DELETE FROM plan_version');
  await tx.run('DELETE FROM starting_estimate');
  await tx.run('DELETE FROM profile');
  await createProfileRepository(tx).insert({ ...fixtureProfile, weightOrigin: { kind: 'typed' }, createdAt });
  await plans.insertStartingEstimate({ valueKcal: fixtureStartingEstimateKcal, createdAt });
  await plans.insertInitial({
    ...fixture.selection, kcalTarget: fixture.kcalTarget, kcalOrigin: 'startingEstimate', proteinFloorG: fixture.proteinFloorG,
    proteinBasisWeightKg: fixture.proteinBasisWeightKg, weeklySessionTarget: current.snapshot.weeklySessionTarget, trainingProgram: current.snapshot.trainingProgram,
  }, createdAt);

  await seedWeights(tx, fixture, now, at);
  await seedFood(tx, daysAgoList.flatMap((daysAgo) => {
    const kcal = fixture.intakeKcal(daysAgo);
    return kcal === null ? [] : [{ mealTime: at(daysAgo, 13), name: 'Verification meal', kcal, proteinG: 140 }];
  }));

  if (fixture.priorUnderFloorReview) {
    const dueDay = shiftDay(today, -7);
    await createNutritionRepository(tx).insertReview({
      version: 1, dueDay, ranAt: at(7, 8), window: reviewWindow(dueDay), ...fixture.selection,
      loggedDays: 13, weighIns: 14, firstWeekWeighIns: 0, lastWeekWeighIns: 7,
      excluded: { noEntries: 8, notFullyLogged: 0, pendingReview: 0, unknownKcal: 0, probablyIncomplete: 0 },
      rawKcal: null, smoothedKcal: null, meanIntakeKcal: null, slopeKgPerWeek: null, slopePctPerWeek: null,
      floorKcal: 1755, underFloorRaised: true, underFloorMeanKcal: 1600,
      kcal: { outcome: 'insufficientEvidence', number: null, before: fixture.kcalTarget, after: null, guardrail: null, rateUnreachable: false, suggestedSlowerPreset: null },
      protein: { outcome: 'weightSteady', number: null, before: fixture.proteinFloorG, after: null },
    });
  }
  if (fixture.stalledTraining) await seedStalledSessions(tx, current.snapshot.trainingProgram.rotation[0], at);
}

/** One scenario per hand-worked fixture. The due review itself runs on the next foreground open. */
export const createNutritionScenarios = (seedFood: SeedFoodEntries): VerificationScenario[] => nutritionFixtures.map((fixture) => ({
  id: fixture.id, title: fixture.title, group: 'nutrition', load: (tx, now) => load(fixture, seedFood, tx, now),
}));
