import { z } from 'zod';
import type { PlanChangeEvaluation, PlanChangeKind, PlanChangeKindDefinition } from '@/lib/contracts/plan-change';
import type { SqlExecutor } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import { useRecordLifecycle } from '@/store/record-lifecycle';
import type { PlanState } from '../plan.schemas';
import { submitReviewIn } from './plan-change-lifecycle';
import { registerPlanChangeKinds } from './plan-change-registry';
import { createPlanChangeService } from './plan-change-service';
import { createPlanRepository } from './plan-repository';
import { createPlanStore } from './plan-store';

const t0 = new Date(2026, 10, 9, 12).getTime();
const DAY = 86_400_000;
const initial: PlanState = {
  goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2250, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80, weeklySessionTarget: 4,
  trainingProgram: { rotation: [{ id: 'full-body', name: 'Full Body', exercises: [{ id: 'sq', exerciseId: 'back-squat', workingSets: 3, repRange: { min: 6, max: 10 }, incrementKg: 2.5 }] }] },
};
/** What each fixture kind finds in "current data"; a missing kind doesn't fire. */
let current: Partial<Record<PlanChangeKind, PlanChangeEvaluation>>;
const fires = (direction: 'up' | 'down' | null, before: number | null, after: number): PlanChangeEvaluation =>
  ({ status: 'candidate', candidate: { direction, before, after, snapshot: { version: 1, basisKg: 78 } } });
const kind = (id: PlanChangeKind, field: PlanChangeKindDefinition['fields'][number], extra: Partial<PlanChangeKindDefinition> = {}): PlanChangeKindDefinition => ({
  id, fields: [field], supersededByFields: [field], snapshotSchema: z.object({ version: z.literal(1), basisKg: z.number() }).strict(),
  evaluate: async () => current[id] ?? { status: 'noFire', reason: 'quiet' },
  explain: (change) => ({ title: `${id} ${change.after}`, beforeText: String(change.before), afterText: String(change.after), why: 'w', evidence: [], effect: 'e', horizon: 'h', howToReverse: 'r' }),
  ...extra,
});
let db: SqlExecutor;
let now: number;
let beforeCommit: (() => Promise<void>) | undefined;
const service = () => createPlanChangeService({ connection: db, now: () => now, beforeCommit: async () => beforeCommit?.() });
const store = () => createPlanStore({ connection: db, now: () => now });
const review = (...kinds: PlanChangeKind[]) => db.transaction((tx) => submitReviewIn(tx, kinds.map((id) => ({ kind: id, evaluation: current[id] ?? { status: 'noFire', reason: 'quiet' } })), now));
const plan = async () => (await store().current()).version!;

beforeEach(async () => {
  db = nodeExecutor();
  await migrateRecord(db, async () => {});
  useRecordLifecycle.setState({ phase: 'ready' });
  await createPlanRepository(db).insertInitial(initial, t0 - 30 * DAY);
  registerPlanChangeKinds([
    kind('kcal', 'kcalTarget', { supersededByFields: ['kcalTarget', 'goal'] }), kind('frequency', 'weeklySessionTarget'),
    kind('deload', 'deload', { supersededByFields: [] }), kind('protein', 'proteinFloorG', { alsoSets: () => ({ proteinBasisWeightKg: 78 }) }),
  ]);
  current = {}; now = t0; beforeCommit = undefined;
});
afterEach(async () => { await db.close(); });

test('Apply writes the state and one Plan Version; Revert restores only its fields and keeps later edits', async () => {
  current = { frequency: fires('down', 4, 3) };
  expect(await review('frequency')).toEqual([{ kind: 'frequency', outcome: 'proposed', number: 1 }]);
  expect((await plan()).number).toBe(1); // A pending proposal affects nothing (PLAN-7).
  current = {};
  await service().apply(1);
  expect(await plan()).toMatchObject({ number: 2, source: 'Plan Change', sourceRef: 1, snapshot: { weeklySessionTarget: 3 }, diff: { weeklySessionTarget: { from: 4, to: 3 } } });
  await expect(service().apply(1)).rejects.toMatchObject({ code: 'notPending' });
  await store().appendVersion('Your edit', { kcalTarget: 2100, kcalOrigin: 'yourEdit' });
  now += 6 * DAY;
  expect(await service().byNumber(1)).toMatchObject({ change: { state: 'applied' }, revertible: true });
  await service().revert(1);
  expect(await plan()).toMatchObject({ number: 4, source: 'Revert', sourceRef: 1, snapshot: { weeklySessionTarget: 4, kcalTarget: 2100 } });
  current = { frequency: fires('down', 4, 3) };
  expect(await review('frequency')).toEqual([{ kind: 'frequency', outcome: 'suppressed', number: null }]);
  // Append-only: every earlier version is still there.
  expect((await store().list()).rows.map((version) => version.number)).toEqual([4, 3, 2, 1]);
});

test.each(['apply', 'notNow', 'revert'] as const)('a failed commit on %s changes nothing and reports a typed failure', async (action) => {
  current = { frequency: fires('down', 4, 3) };
  await review('frequency');
  current = {};
  if (action === 'revert') await service().apply(1);
  const before = JSON.stringify([await service().screen(), await db.getAll('SELECT * FROM plan_change')]);
  beforeCommit = async () => { throw new Error('disk full'); };
  await expect(service()[action](1)).rejects.toMatchObject({ code: 'writeFailed' });
  expect(JSON.stringify([await service().screen(), await db.getAll('SELECT * FROM plan_change')])).toBe(before);
});

test('protein carries its basis weight both ways, and a Deload is plan state with its size fixed', async () => {
  current = { protein: fires('down', 144, 140) };
  await review('protein');
  current = {};
  await service().apply(1);
  expect((await plan()).snapshot).toMatchObject({ proteinFloorG: 140, proteinBasisWeightKg: 78 });
  await service().revert(1);
  expect((await plan()).snapshot).toMatchObject({ proteinFloorG: 144, proteinBasisWeightKg: 80 });
  current = { deload: fires(null, null, 4) };
  await review('deload');
  await service().apply(2);
  await store().appendVersion('Your edit', { weeklySessionTarget: 2 });
  expect((await plan()).snapshot).toMatchObject({ weeklySessionTarget: 2, deload: { changeNumber: 2, sessions: 4, appliedAt: now } });
});

test('Revert of a kcal change stops where the kind says, and the result is no longer the starting estimate', async () => {
  let floorKcal = 2000;
  registerPlanChangeKinds([kind('kcal', 'kcalTarget', { revertTo: async (_tx, value) => Math.max(value, floorKcal) })]);
  current = { kcal: fires('up', 2250, 2450) };
  await review('kcal');
  await service().apply(1);
  current = {};
  floorKcal = 2300;
  await service().revert(1);
  expect(await plan()).toMatchObject({ number: 3, source: 'Revert', sourceRef: 1, snapshot: { kcalTarget: 2300, kcalOrigin: 'planChange' } });
});

test('Revert of a kcal change restores the earlier target and its origin when nothing holds it', async () => {
  registerPlanChangeKinds([kind('kcal', 'kcalTarget', { revertTo: async (_tx, value) => Math.max(value, 2000) })]);
  current = { kcal: fires('up', 2250, 2450) };
  await review('kcal');
  await service().apply(1);
  current = {};
  await service().revert(1);
  expect((await plan()).snapshot).toMatchObject({ kcalTarget: 2250, kcalOrigin: 'startingEstimate' });
});

test('a user edit supersedes by field, in the same transaction, and offers the slot to a held kind', async () => {
  current = { kcal: fires('down', 2250, 2150), frequency: fires('down', 4, 3) };
  expect(await review('kcal', 'frequency')).toEqual([{ kind: 'kcal', outcome: 'proposed', number: 1 }, { kind: 'frequency', outcome: 'held', number: null }]);
  await store().appendVersion('Your edit', { proteinFloorG: 150 });
  expect((await service().pending())?.change.number).toBe(1);
  await store().appendVersion('Your edit', { goal: 'maintenance', ratePreset: null });
  expect((await service().list()).map(({ change }) => [change.number, change.kind, change.state, change.supersededBy]))
    .toEqual([[2, 'frequency', 'proposed', null], [1, 'kcal', 'superseded', 'userEdit']]);
});

test('Apply withdraws a change that current data no longer allows, and proposes the current value instead', async () => {
  registerPlanChangeKinds([kind('kcal', 'kcalTarget', { canApply: async (_tx, change) => change.after! >= 2200 })]);
  current = { kcal: fires('down', 2250, 2150) };
  await review('kcal');
  current = { kcal: fires('down', 2250, 2200) };
  await expect(service().apply(1)).rejects.toMatchObject({ code: 'notPending' });
  expect((await plan()).number).toBe(1);
  expect((await service().list()).map(({ change }) => [change.number, change.state, change.after])).toEqual([[2, 'proposed', 2200], [1, 'superseded', 2150]]);
  await service().apply(2);
  expect(await plan()).toMatchObject({ number: 2, sourceRef: 2, snapshot: { kcalTarget: 2200 } });
});

test('a kind that cannot be evaluated keeps its place and never blocks Not now', async () => {
  current = { kcal: fires('down', 2250, 2150), frequency: fires('down', 4, 3) };
  await review('kcal', 'frequency');
  registerPlanChangeKinds([kind('frequency', 'weeklySessionTarget', { evaluate: async () => { throw new Error('unreadable'); } })]);
  await service().notNow(1);
  expect(await service().pending()).toBeNull();
  expect(await db.getAll('SELECT kind FROM plan_change_hold')).toEqual([expect.objectContaining({ kind: 'frequency' })]);
});

test('an unreadable snapshot is skipped and counted; the rest of the screen still reads (DATA-6)', async () => {
  current = { frequency: fires('down', 4, 3) };
  await review('frequency');
  await db.exec("UPDATE plan_change SET snapshot_json = '{\"version\":9}'");
  expect(await service().pending()).toBeNull();
  expect(await service().screen()).toMatchObject({ changes: [], skippedCount: 1 });
  expect(await review('frequency')).toMatchObject([{ outcome: 'proposed', number: 2 }]);
});

test('the database itself refuses a second pending change, and writes stop while the record is erasing', async () => {
  current = { frequency: fires('down', 4, 3) };
  await review('frequency');
  await expect(db.run(`INSERT INTO plan_change (number, kind, direction, state, snapshot_json, created_at) VALUES (9, 'kcal', 'up', 'proposed', '{}', 1)`)).rejects.toThrow();
  useRecordLifecycle.setState({ phase: 'erasing' });
  await expect(service().apply(1)).rejects.toMatchObject({ code: 'recordWritesBlocked' });
  useRecordLifecycle.setState({ phase: 'ready' });
});
