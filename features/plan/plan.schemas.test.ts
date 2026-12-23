import { planVersionSchema, type PlanState } from './plan.schemas';
import { planDiff } from './services/plan-repository';

const state: PlanState = {
  goal: 'maintenance', ratePreset: null, kcalTarget: 2300, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80, weeklySessionTarget: 3,
  trainingProgram: { rotation: [{ id: 'a', name: 'A', exercises: [{ id: 'sq', exerciseId: 'back-squat', workingSets: 3, repRange: { min: 6, max: 10 }, incrementKg: 2.5 }] }] },
};
const deload = { changeNumber: 1, sessions: 3, appliedAt: 5 };
const version = (number: number, source: string, sourceRef: number | null, snapshot: PlanState, diff: unknown) => ({ number, createdAt: 1, source, sourceRef, snapshot, diff });

test('versions stored before Deload existed still read, and Plan v1 records no Deload', () => {
  expect(planDiff(null, state)).not.toHaveProperty('deload');
  expect(planVersionSchema.safeParse(version(1, 'Starting plan', null, state, planDiff(null, state))).success).toBe(true);
  const edited = { ...state, weeklySessionTarget: 4 };
  expect(planVersionSchema.safeParse(version(2, 'Your edit', null, edited, planDiff(state, edited))).success).toBe(true);
});

test('a Deload is a normal diff in both directions; absent and null are the same', () => {
  const applied = { ...state, deload };
  const ended = { ...state, deload: null };
  expect(planDiff(state, applied)).toEqual({ deload: { from: null, to: deload } });
  expect(planDiff(state, ended)).toEqual({});
  expect(planVersionSchema.safeParse(version(2, 'Plan Change', 1, applied, planDiff(state, applied))).success).toBe(true);
  expect(planVersionSchema.safeParse(version(3, 'Revert', 1, ended, planDiff(applied, ended))).success).toBe(true);
  expect(planVersionSchema.safeParse(version(2, 'Plan Change', 1, { ...state, deload: { ...deload, sessions: 7 } }, planDiff(state, applied))).success).toBe(false);
});
