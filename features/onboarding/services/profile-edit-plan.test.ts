import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { createNutritionEdits, withdrawKcalBelowFloorIn } from '@/features/nutrition';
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

describe('a pending kcal proposal of 1,800', () => {
  const edit = (heightCm: number) => editProfile({ sex: 'male', heightCm, activityLevel: 1.5 }, { connection: db, now: () => now + 1000, alsoIn: withdrawKcalBelowFloorIn });
  const change = () => db.getFirst('SELECT state, superseded_by, resolved_at FROM plan_change WHERE number = 1');
  const pending = { state: 'proposed', superseded_by: null, resolved_at: null };
  beforeEach(async () => {
    await db.run("INSERT INTO plan_change VALUES (1, 'kcal', 'down', 'proposed', 2050, 1800, '{}', ?, NULL, NULL, NULL)", [now]);
  });

  test('is withdrawn when the edit raises the floor above it, without touching the plan', async () => {
    const before = await createPlanStore({ connection: db }).list();
    await edit(200); // Floor 1,880 kcal.
    expect(await change()).toEqual({ state: 'superseded', superseded_by: 'userEdit', resolved_at: now + 1000 });
    expect(await createPlanStore({ connection: db }).list()).toEqual(before);
  });

  test('stays when it still clears the floor', async () => {
    await edit(181); // Floor 1,761.25 kcal.
    expect(await change()).toEqual(pending);
  });

  test('rolls the Profile back when it cannot be withdrawn', async () => {
    await db.exec("CREATE TRIGGER fail_change BEFORE UPDATE ON plan_change BEGIN SELECT RAISE(ABORT, 'injected'); END");
    await expect(edit(200)).rejects.toMatchObject({ code: 'writeFailed' });
    expect(await change()).toEqual(pending);
    expect(await db.getFirst('SELECT height_cm FROM profile')).toEqual({ height_cm: 180 });
  });
});
