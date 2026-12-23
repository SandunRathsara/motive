import { getDayIntakes } from '@/features/food';
import { appendVersionIn, createPlanRepository, notifyPlanChangesCommitted, submitReviewIn } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { evaluateDataSign } from '@/features/safety';
import { starterTrainingProgram } from '@/features/workouts';
import type { DayIntake } from '@/lib/contracts/day-intake';
import type { PlanChangeRecord, PlanChangeReviewInput, PlanChangeReviewOutcome } from '@/lib/contracts/plan-change';
import type { SeedFoodEntries } from '@/lib/contracts/verification-scenario';
import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { dayKey } from '@/lib/utils/time';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { fixtureProfile, nutritionFixtures } from '../nutrition.fixtures';
import { shiftDay } from '../nutrition.rules';
import { kcalSnapshotSchema, proteinSnapshotSchema, type KcalSnapshot } from '../nutrition.schemas';
import { createNutritionScenarios } from '../verification';
import { nutritionExportSection } from './export-section';
import { createNutritionReads } from './nutrition-reads';
import { createNutritionRepository } from './nutrition-repository';
import { createNutritionReview } from './nutrition-review';
import { kcalKind, proteinKind } from './plan-change-kinds';

jest.mock('@/features/food', () => ({ getDayIntakes: jest.fn(), foodKeys: { all: ['food'], intake: ['food', 'intake'], drafts: ['food', 'drafts'] } }));
jest.mock('@/features/safety', () => ({ evaluateDataSign: jest.fn() }));
jest.mock('@/features/plan', () => ({ ...jest.requireActual('@/features/plan'), submitReviewIn: jest.fn(), notifyPlanChangesCommitted: jest.fn() }));

const now = new Date(2026, 10, 22, 12).getTime(); // Plan v1 becomes 1 November, so this is its third due day.
let db: SqlExecutor;
let meals: { day: string; kcal: number | null }[];
const seedFood: SeedFoodEntries = async (_tx, entries) => { meals.push(...entries.map(({ mealTime, kcal }) => ({ day: dayKey(mealTime), kcal }))); };

function dayIntake(day: string): DayIntake {
  const entries = meals.filter((meal) => meal.day === day);
  const kcal = { known: entries.reduce((sum, meal) => sum + (meal.kcal ?? 0), 0), unknownCount: entries.filter((meal) => meal.kcal === null).length };
  const other = { known: 0, unknownCount: 0 };
  return { day, entryCount: entries.length, pendingDraftCount: 0, totals: { kcal, proteinG: other, carbsG: other, fatG: other } };
}
const seed = (id: string) => db.transaction((tx) => createNutritionScenarios(seedFood).find((scenario) => scenario.id === id)!.load(tx, now));
const reviews = async () => (await createNutritionRepository(db).listReviews()).rows;
const submitted = () => jest.mocked(submitReviewIn).mock.calls.at(-1)![1];

beforeEach(async () => {
  db = nodeExecutor();
  meals = [];
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
  await createProfileRepository(db).insert({ ...fixtureProfile, weightOrigin: { kind: 'typed' }, createdAt: now });
  await createPlanRepository(db).insertStartingEstimate({ valueKcal: 2632.5, createdAt: now });
  await createPlanRepository(db).insertInitial({
    goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2200, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
    weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
  }, now);
  jest.mocked(getDayIntakes).mockImplementation(async ({ from, to }) => {
    const days: DayIntake[] = [];
    for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(dayIntake(day));
    return days;
  });
  jest.mocked(submitReviewIn).mockImplementation(async (_tx, inputs: readonly PlanChangeReviewInput[]) => inputs.map(({ kind, evaluation }, index): PlanChangeReviewOutcome =>
    evaluation.status === 'noFire' ? { kind, outcome: 'noFire', reason: evaluation.reason } : { kind, outcome: 'proposed', number: index + 1 }));
  jest.mocked(evaluateDataSign).mockResolvedValue(undefined);
});
afterEach(async () => { await db.close(); jest.resetAllMocks(); useRecordLifecycle.setState({ phase: 'ready' }); });

test.each(nutritionFixtures.map((fixture) => [fixture.id, fixture] as const))('%s gives its hand-worked result', async (id, { expected, kcalTarget }) => {
  await seed(id);
  await createNutritionReview(db).runIfDue(now);
  const [review] = await reviews();
  expect(review).toMatchObject({ dueDay: '2026-11-22', ranAt: now, underFloorRaised: expected.underFloorRaised });
  const [kcal, protein] = submitted();
  if (expected.kcal.status === 'proposal') {
    const { after, direction, floorApplied = false, capApplied = false, guardrail = null, rateUnreachable = false, suggestedSlowerPreset = null } = expected.kcal;
    expect(review.kcal).toMatchObject({ outcome: 'proposed', number: 1, before: kcalTarget, after });
    if (kcal.evaluation.status !== 'candidate') throw new Error('expected a kcal candidate');
    expect(kcal.evaluation.candidate).toMatchObject({ before: kcalTarget, after, direction });
    expect(kcalSnapshotSchema.parse(kcal.evaluation.candidate.snapshot)).toMatchObject({ floorApplied, capApplied, guardrail, rateUnreachable, suggestedSlowerPreset });
  } else {
    expect(review.kcal).toMatchObject({ outcome: expected.kcal.reason, number: null, after: null });
    expect(kcal.evaluation).toEqual({ status: 'noFire', reason: expected.kcal.reason });
  }
  expect(review.protein.after).toBe(expected.proteinAfterG);
  if (expected.proteinAfterG !== null) {
    if (protein.evaluation.status !== 'candidate') throw new Error('expected a protein candidate');
    expect(proteinSnapshotSchema.parse(protein.evaluation.candidate.snapshot)).toMatchObject({ trendWeightThenKg: 80, proposedFloorG: expected.proteinAfterG });
  }
  expect(notifyPlanChangesCommitted).toHaveBeenCalledTimes(1);
});

test('the review damps from the starting estimate and stores the smoothed estimate with its source', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionReview(db).runIfDue(now);
  const { estimate } = await createNutritionRepository(db).readEstimate();
  expect(estimate).toMatchObject({ reviewDueDay: '2026-11-22', updatedAt: now });
  expect(estimate!.smoothedKcal).toBeCloseTo(2466.25, 6);
  expect((await createNutritionReads({ connection: db, now: () => now }).status()).estimateReviewed).toBe(true);
});

test('the first review waits for 04:00 on day 14, runs once, and an insufficient one keeps the 7-day cadence and the starting estimate', async () => {
  await seed('nutrition-no-change');
  const review = createNutritionReview(db);
  await review.runIfDue(new Date(2026, 10, 15, 3, 59).getTime());
  expect(await reviews()).toEqual([]);
  expect(evaluateDataSign).not.toHaveBeenCalled();
  await review.runIfDue(new Date(2026, 10, 15, 4).getTime());
  await review.runIfDue(new Date(2026, 10, 15, 5).getTime());
  await review.runIfDue(new Date(2026, 10, 21, 12).getTime());
  expect((await reviews()).map(({ dueDay, kcal }) => [dueDay, kcal.outcome])).toEqual([['2026-11-15', 'insufficientEvidence']]);
  expect((await createNutritionRepository(db).readEstimate()).estimate).toBeNull();
  await review.runIfDue(now);
  expect((await reviews()).map(({ dueDay }) => dueDay)).toEqual(['2026-11-22', '2026-11-15']);
});

test('missed due dates give one current review', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionReview(db).runIfDue(new Date(2026, 11, 8, 12).getTime());
  expect((await reviews()).map(({ dueDay }) => dueDay)).toEqual(['2026-12-06']);
});

test('a period whose review row became unreadable is not run again, and the row is reported', async () => {
  await seed('nutrition-kcal-decrease');
  const review = createNutritionReview(db);
  await review.runIfDue(now);
  await db.run("UPDATE nutrition_review SET detail_json = '{}'");
  await review.runIfDue(now + 3_600_000);
  expect(submitReviewIn).toHaveBeenCalledTimes(1);
  expect((await createNutritionReads({ connection: db, now: () => now }).expenditure()).skippedText).toMatch(/^1 unreadable entry/);
});

test('a failure while submitting leaves no partial review, and the next open runs it', async () => {
  await seed('nutrition-kcal-decrease');
  const review = createNutritionReview(db);
  jest.mocked(submitReviewIn).mockRejectedValueOnce(new Error('writeFailed'));
  await expect(review.runIfDue(now)).rejects.toThrow('writeFailed');
  expect(await reviews()).toEqual([]);
  expect((await createNutritionRepository(db).readEstimate()).estimate).toBeNull();
  expect(notifyPlanChangesCommitted).not.toHaveBeenCalled();
  expect(review.isIdle()).toBe(true);
  await review.runIfDue(now);
  expect(await reviews()).toHaveLength(1);
});

test('two Under-Floor reviews in a row raise the Warning Sign, and it stays raised on later opens until a review clears it', async () => {
  await seed('nutrition-under-floor');
  const review = createNutritionReview(db);
  await review.runIfDue(now);
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: false });
  // Seven more low days: the second review in a row.
  for (let day = '2026-11-22'; day < '2026-11-29'; day = shiftDay(day, 1)) meals.push({ day, kcal: 1600 });
  await review.runIfDue(new Date(2026, 10, 29, 12).getTime());
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } });
  await review.runIfDue(new Date(2026, 10, 30, 12).getTime());
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } });
  for (let day = '2026-11-29'; day < '2026-12-06'; day = shiftDay(day, 1)) meals.push({ day, kcal: 2300 });
  await review.runIfDue(new Date(2026, 11, 6, 12).getTime());
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: false });
});

test('an unreadable review never lets the reviews around it count as two in a row, or clear the sign (SAFE-5)', async () => {
  await seed('nutrition-under-floor');
  const review = createNutritionReview(db);
  const lowWeek = (from: string) => { for (let day = from; day < shiftDay(from, 7); day = shiftDay(day, 1)) meals.push({ day, kcal: 1600 }); };
  await review.runIfDue(now);
  lowWeek('2026-11-22');
  await review.runIfDue(new Date(2026, 10, 29, 12).getTime());
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } });
  jest.mocked(evaluateDataSign).mockClear();
  // The newest review is unreadable: the sign may still hold or not.
  await db.run("UPDATE nutrition_review SET detail_json = '{}' WHERE due_day = '2026-11-29'");
  await review.runIfDue(new Date(2026, 10, 30, 12).getTime());
  // It is now between two raised reviews, which were not consecutive.
  lowWeek('2026-11-29');
  await review.runIfDue(new Date(2026, 11, 6, 12).getTime());
  expect((await reviews()).map(({ dueDay, underFloorRaised }) => [dueDay, underFloorRaised])).toEqual([['2026-12-06', true], ['2026-11-22', true]]);
  expect(evaluateDataSign).not.toHaveBeenCalled();
  // Once two readable reviews follow each other, the damage no longer matters.
  lowWeek('2026-12-06');
  await review.runIfDue(new Date(2026, 11, 13, 12).getTime());
  expect(evaluateDataSign).toHaveBeenLastCalledWith('sustainedUnderFloor', { raised: true, parameters: { floorKcal: 1755 } });
});

test('a held candidate is re-evaluated from the stored review without a new review, and a target edit withdraws it', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionReview(db).runIfDue(now);
  const later = now + 86_400_000;
  expect(await db.transaction((tx) => kcalKind.evaluate(tx, later))).toMatchObject({ status: 'candidate', candidate: { before: 2250, after: 2050, direction: 'down' } });
  expect(await reviews()).toHaveLength(1);
  await db.transaction((tx) => appendVersionIn(tx, 'Your edit', { kcalTarget: 2400, kcalOrigin: 'yourEdit' }, now + 1000));
  expect(await db.transaction((tx) => kcalKind.evaluate(tx, later))).toEqual({ status: 'noFire', reason: 'targetChanged' });
  expect(await db.transaction((tx) => proteinKind.evaluate(tx, later))).toEqual({ status: 'noFire', reason: 'weightSteady' });
});

test('a waiting kcal change cannot be applied under a floor that has risen, or as a decrease while Under-Floor is raised', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionReview(db).runIfDue(now);
  const evaluation = await db.transaction((tx) => kcalKind.evaluate(tx, now));
  if (evaluation.status !== 'candidate') throw new Error('expected a kcal candidate');
  const canApply = (values: Partial<PlanChangeRecord<KcalSnapshot>> = {}) => db.transaction((tx) => kcalKind.canApply!(tx, {
    ...evaluation.candidate, number: 1, kind: 'kcal', state: 'proposed', createdAt: now, resolvedAt: null, appliedAt: null, supersededBy: null, ...values,
  }, now));
  expect(await canApply({ after: 1800 })).toBe(true);
  // 200 cm raises the floor from 1,755 to 1,880.
  await createProfileRepository(db).update({ sex: 'male', heightCm: 200, activityLevel: 1.5 });
  expect(await canApply({ after: 1800 })).toBe(false);
  expect(await canApply()).toBe(true);
  meals = meals.map((meal) => (meal.day >= '2026-11-15' ? { ...meal, kcal: 1600 } : meal));
  expect(await canApply()).toBe(false);
  expect(await canApply({ after: 2350, direction: 'up' })).toBe(true);
});

test('undoing a kcal increase stops at a floor that has risen, and is hidden once the floor reaches the increased target', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionReview(db).runIfDue(now);
  const evaluation = await db.transaction((tx) => kcalKind.evaluate(tx, now));
  if (evaluation.status !== 'candidate') throw new Error('expected a kcal candidate');
  const canRevert = (direction: 'up' | 'down', after: number) => db.transaction((tx) => kcalKind.canRevert!(tx, {
    ...evaluation.candidate, number: 1, kind: 'kcal', state: 'applied', createdAt: now, resolvedAt: now, appliedAt: now, supersededBy: null, direction, after,
  }, now));
  const revertTo = (value: number) => db.transaction((tx) => kcalKind.revertTo!(tx, value, now));
  expect(await revertTo(1800)).toBe(1800);
  expect(await canRevert('up', 1850)).toBe(true);
  // 200 cm raises the floor from 1,755 to 1,880.
  await createProfileRepository(db).update({ sex: 'male', heightCm: 200, activityLevel: 1.5 });
  const held = await revertTo(1800);
  expect(held).toBeGreaterThan(1850);
  expect(held).toBeLessThan(1900);
  expect(await revertTo(2200)).toBe(2200);
  expect(await canRevert('up', 1850)).toBe(false);
  expect(await canRevert('up', 2000)).toBe(true);
  expect(await canRevert('down', 1850)).toBe(true);
});

test('marking a day changes the evidence, undo restores it, and a blocked write is refused', async () => {
  await seed('nutrition-kcal-decrease');
  const reads = createNutritionReads({ connection: db, now: () => now });
  expect((await reads.expenditure()).figures).toContainEqual({ label: 'Logged Days', value: '21 of 21' });
  await reads.setMark('2026-11-20', 'notFullyLogged');
  expect((await reads.loggedDay('2026-11-20')).statusText).toBe('Not fully logged');
  const marked = await reads.expenditure();
  expect(marked.figures).toContainEqual({ label: 'Logged Days', value: '20 of 21' });
  expect(marked.excluded).toEqual(['1 day marked not fully logged']);
  await reads.setMark('2026-11-20', null);
  expect((await reads.loggedDay('2026-11-20')).statusText).toBe('Logged Day');
  useRecordLifecycle.setState({ phase: 'erasing' });
  await expect(reads.setMark('2026-11-20', 'notFullyLogged')).rejects.toMatchObject({ code: 'recordWritesBlocked' });
});

test('a mark with a damaged time still counts, and isn’t reported as left out (DATA-6)', async () => {
  await seed('nutrition-kcal-decrease');
  const reads = createNutritionReads({ connection: db, now: () => now });
  await reads.setMark('2026-11-20', 'notFullyLogged');
  const { skippedText } = await reads.expenditure();
  await db.run("UPDATE logged_day_mark SET marked_at = 'soon'");
  expect(await reads.loggedDay('2026-11-20')).toMatchObject({ statusText: 'Not fully logged' });
  expect((await reads.expenditure()).skippedText).toBe(skippedText);
});

test('the export carries marks, reviews and the estimate, and skips an unreadable row', async () => {
  await seed('nutrition-kcal-decrease');
  await createNutritionRepository(db).setMark('2026-11-20', 'confirmedComplete', now);
  await createNutritionReview(db).runIfDue(now);
  await db.run("INSERT INTO nutrition_review VALUES ('2026-01-01', 1, NULL, NULL, 0, '{}')");
  const { records, skippedCount } = await db.transaction((tx) => nutritionExportSection.read(tx));
  expect(records.map(({ kind }) => kind)).toEqual(['loggedDayMark', 'nutritionReview', 'expenditureEstimate']);
  expect(skippedCount).toBe(1);
});
