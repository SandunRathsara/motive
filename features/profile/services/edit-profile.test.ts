import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { editProfile } from './edit-profile';
import { createProfileRepository } from './profile-repository';

const recorded = new Date(2026, 10, 8, 12).getTime();
const yearsLater = (years: number) => new Date(2026 + years, 10, 9, 12).getTime();
const original = { sex: 'male', age: 35, heightCm: 180, activityLevel: 1.5, weightKg: 80, weightOrigin: { kind: 'typed' }, createdAt: recorded } as const;
let db: SqlExecutor;
const read = async (now = recorded) => (await createProfileRepository(db, () => now).read()).profile;
beforeEach(async () => {
  db = nodeExecutor();
  expect(await migrateRecord(db, async () => {})).toBeNull();
  useRecordLifecycle.setState({ phase: 'ready' });
  await createProfileRepository(db).insert(original);
});
afterEach(async () => { await db.close(); useRecordLifecycle.setState({ phase: 'ready' }); jest.restoreAllMocks(); });

test('an edit that leaves age out keeps its recorded date, the onboarding weight and its origin', async () => {
  await editProfile({ sex: 'female', heightCm: 172.5, activityLevel: 1.7 }, { connection: db, now: () => yearsLater(2) });
  expect(await read(yearsLater(2))).toEqual({
    ...original, sex: 'female', heightCm: 172.5, activityLevel: 1.7, age: 37, recordedAge: 35, ageRecordedAt: recorded,
  });
});

test('a new age restarts its anniversary at the edit', async () => {
  const now = yearsLater(2);
  await editProfile({ sex: 'male', heightCm: 180, activityLevel: 1.5, age: 38 }, { connection: db, now: () => now });
  expect(await read(now)).toMatchObject({ age: 38, recordedAge: 38, ageRecordedAt: now, createdAt: recorded });
  expect(await read(yearsLater(3))).toMatchObject({ age: 39, recordedAge: 38 });
});

test('a derived age above the input bound is still a valid Profile, not a skipped row', async () => {
  await editProfile({ sex: 'male', heightCm: 180, activityLevel: 1.5, age: 90 }, { connection: db, now: () => recorded });
  expect(await createProfileRepository(db, () => yearsLater(2)).read()).toMatchObject({ skippedCount: 0, profile: { age: 92, recordedAge: 90 } });
});

test.each([{ age: 17 }, { age: 35.5 }, { heightCm: 231 }, { activityLevel: 1.4 }, { weightKg: 70 }])('invalid input %j saves nothing', async (change) => {
  await expect(editProfile({ sex: 'female', heightCm: 180, activityLevel: 1.5, ...change } as never, { connection: db })).rejects.toMatchObject({ code: 'invalidInput' });
  expect(await read()).toMatchObject(original);
});

test('a failed write rolls the whole edit back', async () => {
  await db.exec("CREATE TRIGGER fail_age BEFORE UPDATE OF age ON profile BEGIN SELECT RAISE(ABORT, 'injected'); END");
  await expect(editProfile({ sex: 'female', heightCm: 170, activityLevel: 1.3, age: 40 }, { connection: db })).rejects.toMatchObject({ code: 'writeFailed' });
  expect(await read()).toMatchObject(original);
});

test('writes are refused while erasing, and a missing or invalid Profile is never replaced', async () => {
  const edit = { sex: 'female', heightCm: 170, activityLevel: 1.3 } as const;
  useRecordLifecycle.setState({ phase: 'erasing' });
  await expect(editProfile(edit, { connection: db })).rejects.toMatchObject({ code: 'recordWritesBlocked' });
  useRecordLifecycle.setState({ phase: 'ready' });
  expect(await read()).toMatchObject(original);
  jest.spyOn(console, 'info').mockImplementation(() => {});
  await db.run('UPDATE profile SET weight_origin_json = ?', ['not JSON']);
  await expect(editProfile(edit, { connection: db })).rejects.toMatchObject({ code: 'invalidRecord' });
  await db.run('DELETE FROM profile');
  await expect(editProfile(edit, { connection: db })).rejects.toMatchObject({ code: 'invalidRecord' });
});
