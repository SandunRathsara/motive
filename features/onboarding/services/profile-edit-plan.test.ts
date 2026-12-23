import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { createNutritionEdits } from '@/features/nutrition';
import { createPlanStore } from '@/features/plan';
import { editProfile } from '@/features/profile';
import { completeOnboarding } from './complete-onboarding';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const now = new Date(2026, 10, 8, 12).getTime();
const inputs = {
  sex: 'male', age: 35, heightCm: 180, activityLevel: 1.5, weightKg: 80,
  weightOrigin: { kind: 'typed' }, goal: 'fatLoss', ratePreset: -0.5, weeklySessionTarget: 3,
} as const;
let db: SqlExecutor;
beforeEach(async () => {
  db = nodeExecutor();
  jest.mocked(requireRecord).mockReturnValue(db);
  expect(await migrateRecord(db, async () => {})).toBeNull();
  await completeOnboarding(inputs, { connection: db, now: () => now });
});
afterEach(async () => { await db.close(); });

test('a Profile edit moves the live floor but creates no Plan Version and changes no target', async () => {
  const before = await createPlanStore({ connection: db }).list();
  await editProfile({ sex: 'male', heightCm: 200, activityLevel: 1.7 }, { connection: db, now: () => now });
  expect(await createPlanStore({ connection: db }).list()).toEqual(before);
  await expect(createNutritionEdits({ connection: db, now: () => now }).editKcalTarget(1879))
    .rejects.toMatchObject({ code: 'belowFloor', floor: { kcal: 1880, reason: 'bmr' } });
});

test('the floor used by nutrition edits follows the current age', async () => {
  const twoYearsOn = new Date(2028, 10, 9, 12).getTime();
  const edits = createNutritionEdits({ connection: db, now: () => twoYearsOn });
  await expect(edits.editKcalTarget(1744)).rejects.toMatchObject({ code: 'belowFloor', floor: { kcal: 1745 } });
  expect((await edits.editKcalTarget(1745)).version?.snapshot.kcalTarget).toBe(1745);
});
