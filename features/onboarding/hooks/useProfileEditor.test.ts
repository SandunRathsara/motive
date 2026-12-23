import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { createPlanStore, planKeys } from '@/features/plan';
import { createProfileRepository } from '@/features/profile';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import { completeOnboarding } from '../services/complete-onboarding';
import { useProfileEditor } from './useProfileEditor';

jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));

const day = 86_400_000;
let db: SqlExecutor;
let recordedAt: number;
const clients: QueryClient[] = [];
const storedProfile = async () => (await createProfileRepository(db).read()).profile;
const setTarget = (kcalTarget: number) => createPlanStore({ connection: db }).appendVersion('Your edit', { kcalTarget, kcalOrigin: 'yourEdit' });
async function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity }, mutations: { retry: false, networkMode: 'always', gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const view = await renderHook(() => useProfileEditor(), { wrapper });
  await waitFor(() => expect(view.result.current.status).not.toBe('loading'));
  return { client, ...view };
}
beforeEach(async () => {
  // Recorded as 35 two years and a few days ago, so the current age is 37.
  const recorded = new Date(Date.now() - 5 * day);
  recorded.setFullYear(recorded.getFullYear() - 2);
  recordedAt = recorded.getTime();
  db = nodeExecutor();
  jest.mocked(requireRecord).mockReturnValue(db);
  expect(await migrateRecord(db, async () => {})).toBeNull();
  useRecordLifecycle.setState({ phase: 'ready' });
  await completeOnboarding({
    sex: 'male', age: 35, heightCm: 180, activityLevel: 1.5, weightKg: 80,
    weightOrigin: { kind: 'typed' }, goal: 'fatLoss', ratePreset: -0.5, weeklySessionTarget: 3,
  }, { connection: db, now: () => recordedAt });
  await setTarget(1800);
});
afterEach(async () => { clients.splice(0).forEach((client) => client.clear()); await db.close(); jest.restoreAllMocks(); });

test('shows the current age, keeps its recorded date when untouched, and stays quiet when the target clears the floor', async () => {
  const { result } = await setup();
  expect(result.current.age.value).toBe('37');
  expect(result.current.age.hint).toMatch(/^Recorded as 35 on .*Motive adds a year/);
  await act(() => result.current.setText('heightCm', '181'));
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.saved).toBe(true));
  expect(await storedProfile()).toMatchObject({ heightCm: 181, age: 37, recordedAge: 35, ageRecordedAt: recordedAt, weightKg: 80 });
  // 10 × 80 + 6.25 × 181 − 5 × 37 + 5 = 1,751.25, under the 1,800 target.
  expect(result.current.floorNotice).toBeNull();
  await act(() => result.current.setText('heightCm', '182'));
  expect(result.current.saved).toBe(false);
});

test('retyping the current age is not a change; a new age is recorded now', async () => {
  const { result } = await setup();
  await act(() => result.current.setText('age', '37'));
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.saved).toBe(true));
  expect(await storedProfile()).toMatchObject({ recordedAge: 35, ageRecordedAt: recordedAt });
  await act(() => result.current.setText('age', '38'));
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.saved).toBe(true));
  const profile = await storedProfile();
  expect(profile).toMatchObject({ age: 38, recordedAge: 38 });
  expect(profile!.ageRecordedAt).toBeGreaterThan(recordedAt);
});

test('a floor above the target is reported after the save, leaves the plan alone, and clears once the target is raised', async () => {
  const { result, client } = await setup();
  await act(() => result.current.setText('heightCm', '200'));
  expect(result.current.floorNotice).toBeNull();
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.floorNotice).toMatchObject({ canEditTarget: true }));
  expect(result.current.floorNotice?.text).toMatch(/floor is now 1,870 kcal.*above your target of 1,800 kcal\. Your target hasn’t changed/);
  expect((await createPlanStore({ connection: db }).current()).version).toMatchObject({ number: 2, snapshot: { kcalTarget: 1800 } });
  await setTarget(1900);
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitFor(() => expect(result.current.floorNotice).toBeNull());
});

test('the floor uses the latest known Trend Weight before the Profile weight', async () => {
  const at = Date.now() - 1000;
  await db.run(`INSERT INTO health_sample (id, hk_uuid, type, start_ms, end_ms, value, unit, source_bundle_id, source_name, device_present, user_entered)
    VALUES (?, ?, 'bodyMass', ?, ?, 90, 'kg', 'scale', 'Scale', 0, 0)`,
  ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', at, at]);
  const { result } = await setup();
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.floorNotice?.text).toMatch(/1,845 kcal/));
});

test('out-of-bounds input shows its error and saves nothing', async () => {
  const { result } = await setup();
  await act(() => result.current.setText('age', '17'));
  await act(() => result.current.setText('heightCm', '90'));
  await act(() => result.current.save());
  expect(result.current.age.error).toBe('Enter an age from 18 to 90 in whole years.');
  expect(result.current.height.error).toBe('Enter a height in cm from 120 to 230.');
  expect(result.current.saved).toBe(false);
  expect(await storedProfile()).toMatchObject({ recordedAge: 35, heightCm: 180 });
});

test('an age that has passed the input bound does not block other edits', async () => {
  await db.run('UPDATE profile SET age = 90');
  const { result } = await setup();
  expect(result.current.age.value).toBe('92');
  await act(() => result.current.chooseActivity(1.3));
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.saved).toBe(true));
  expect(await storedProfile()).toMatchObject({ activityLevel: 1.3, age: 92, recordedAge: 90 });
});

test('a failed save keeps the draft and is not reported saved', async () => {
  await db.exec("CREATE TRIGGER fail_edit BEFORE UPDATE ON profile BEGIN SELECT RAISE(ABORT, 'injected'); END");
  const { result } = await setup();
  await act(() => result.current.setText('heightCm', '175'));
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.errorText).toBe('Couldn’t save your profile. Nothing was saved. Try again.'));
  expect(result.current).toMatchObject({ saved: false, floorNotice: null, height: { value: '175' } });
});

test('an unreadable Profile is an error state, never an empty form', async () => {
  await db.run('DELETE FROM profile');
  const { result } = await setup();
  expect(result.current.status).toBe('error');
});
