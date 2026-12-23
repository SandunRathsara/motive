import { createPlanRepository, listPlanChanges } from '@/features/plan';
import { declinePlanChangeIn, revertPlanChangeIn } from '@/features/plan/verification';
import { starterTrainingProgram, workoutService } from '@/features/workouts';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { verificationLoader } from '../verification.gate';
import { loadVerificationScenario, verificationScenarios } from './verification-loader';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
let db: SqlExecutor;

beforeEach(async () => {
  db = nodeExecutor();
  jest.mocked(requireRecord).mockReturnValue(db);
  await db.exec('PRAGMA foreign_keys = ON');
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
  await createPlanRepository(db).insertInitial({
    goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2250, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80,
    weeklySessionTarget: 3, trainingProgram: starterTrainingProgram,
  }, Date.now());
});
afterEach(async () => { await db.close(); });

const summary = async () => (await listPlanChanges()).map(({ change }) => [change.number, change.kind, change.state, change.after]);
const revert = (number: number, now: number) => db.transaction((tx) => revertPlanChangeIn(tx, number, now));

// Seeds are relative to now, so the ends of a training week are where they could go wrong.
describe.each([
  ['Monday just after 04:00', new Date(2026, 11, 7, 4, 5).getTime()],
  ['Wednesday evening', new Date(2026, 11, 9, 20).getTime()],
  ['the last hour of the week', new Date(2026, 11, 14, 3, 30).getTime()],
])('loaded on %s', (_, now) => {
  test.each<[string, unknown[]]>([
    ['frequency-down', [[1, 'frequency', 'proposed', 3]]],
    ['frequency-up', [[1, 'frequency', 'proposed', 5]]],
    ['deload-due', [[1, 'deload', 'proposed', 4]]],
    ['deload-active', [[1, 'deload', 'applied', 4]]],
    ['not-now-13', [[1, 'frequency', 'declined', 3]]],
    ['not-now-15', [[2, 'frequency', 'proposed', 3], [1, 'frequency', 'declined', 3]]],
    ['apply-6', [[1, 'frequency', 'applied', 3]]],
    ['apply-8', [[1, 'frequency', 'applied', 3]]],
    ['pending-and-held', [[1, 'deload', 'proposed', 4]]],
    // No training proposal may take the slot or push Today's targets down in the nutrition flows.
    ['nutrition-kcal-decrease', [[1, 'kcal', 'proposed', 2050]]],
    ['nutrition-insufficient', []],
  ])('%s', async (id, expected) => {
    await loadVerificationScenario(id, now);
    expect(await summary()).toEqual(expected);
  });

  test('an active Deload shapes the next session and can be reverted', async () => {
    await loadVerificationScenario('deload-active', now);
    expect(await workoutService.startSession(starterTrainingProgram.rotation[0].id)).toMatchObject({ deload: true });
    await expect(revert(1, now)).resolves.toMatchObject({ version: { source: 'Revert' } });
  });

  test('Revert is still there 6 days after Apply', async () => {
    await loadVerificationScenario('apply-6', now);
    await expect(revert(1, now)).resolves.toMatchObject({ version: { snapshot: { weeklySessionTarget: 4 } } });
  });

  test('the 8-day-old change is past its Revert window', async () => {
    await loadVerificationScenario('apply-8', now);
    await expect(revert(1, now)).rejects.toMatchObject({ code: 'notRevertible' });
  });

  test('declining the pending Deload brings up the held Frequency Change', async () => {
    await loadVerificationScenario('pending-and-held', now);
    await db.transaction((tx) => declinePlanChangeIn(tx, 1, now));
    expect(await summary()).toEqual([[2, 'frequency', 'proposed', 3], [1, 'deload', 'declined', 4]]);
  });
});

test('every scenario has its own id', () => {
  expect(new Set(verificationScenarios.map(({ id }) => id)).size).toBe(verificationScenarios.length);
});

test('fixtures never mix with other data: a used record is refused and left as it was', async () => {
  await loadVerificationScenario('frequency-down');
  const before = await db.getAll('SELECT * FROM workout_session');
  await expect(loadVerificationScenario('deload-due')).rejects.toMatchObject({ code: 'recordNotFresh' });
  expect(await db.getAll('SELECT * FROM workout_session')).toEqual(before);
  await expect(loadVerificationScenario('nope')).rejects.toMatchObject({ code: 'unknownScenario' });
});

test('without the verification variant the gate is closed', () => { expect(verificationLoader).toBeNull(); });
