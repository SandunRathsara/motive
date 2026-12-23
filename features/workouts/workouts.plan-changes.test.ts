import type { PlanChangeRecord } from '@/lib/contracts/plan-change';
import { deloadSnapshotSchema, explainDeload, explainFrequency, frequencySnapshotSchema, type DeloadSnapshot, type FrequencySnapshot } from './workouts.plan-changes';

const at = Date.UTC(2026, 10, 9, 12);
const record = <T>(snapshot: T, patch: Partial<PlanChangeRecord<T>>): PlanChangeRecord<T> => ({
  number: 1, kind: 'frequency', direction: 'down', state: 'proposed', before: 4, after: 3, snapshot, createdAt: at, resolvedAt: null, appliedAt: null, supersededBy: null, ...patch,
});
const frequency: FrequencySnapshot = {
  version: 1, programWeeks: 5, programStartedAt: at, proposedTarget: 3,
  weeks: [{ weekStartDay: '2026-10-19', completed: 2, target: 4 }, { weekStartDay: '2026-10-26', completed: 3, target: 4 }, { weekStartDay: '2026-11-02', completed: 0, target: 4 }],
};
const unknown = { known: false as const, reason: 'insufficientCoverage', coverage: { known: 2, of: 7, unit: 'nights' as const } };
const known = (value: number, unit: 'days' | 'nights') => ({ known: true as const, value, coverage: { known: 6, of: 7, unit } });
const deload: DeloadSnapshot = {
  version: 1, eligibleCount: 5, stalledCount: 3, sessions: 4, exercises: [{ name: 'Back Squat', kind: 'failed-sets', at }, { name: 'Bench Press', kind: 'no-rep-gain', at }],
  health: {
    label: 'not used in the decision', asOf: at, sleep: { last7: unknown, baseline: known(431, 'nights') },
    hrv: { last7: known(41.6, 'days'), baseline: known(48, 'days') }, restingHeartRate: { last7: known(58, 'days'), baseline: known(55, 'days') },
  },
};

test('Frequency Change explains itself from its snapshot alone', () => {
  expect(frequencySnapshotSchema.parse(frequency)).toEqual(frequency);
  const explanation = explainFrequency(record(frequency, {}));
  expect(explanation).toMatchObject({ title: 'Weekly target 4 → 3 sessions', beforeText: '4 sessions a week', afterText: '3 sessions a week', why: expect.stringContaining('fewer') });
  expect(explanation.evidence).toEqual([
    { label: 'Week of Mon 19 Oct', value: '2 done, target 4' }, { label: 'Week of Mon 26 Oct', value: '3 done, target 4' },
    { label: 'Week of Mon 2 Nov', value: '0 done, target 4' }, { label: 'Your Training Program', value: '5 full weeks old' },
  ]);
  expect(explainFrequency(record(frequency, { direction: 'up', before: 1, after: 2 }))).toMatchObject({ beforeText: '1 session a week', why: expect.stringContaining('more') });
});

test('Deload lists each Stall, and Health only as context where unknown is never a number (TRN-11)', () => {
  expect(deloadSnapshotSchema.parse(deload)).toEqual(deload);
  const explanation = explainDeload(record(deload, { kind: 'deload', direction: null, before: null, after: 4 }));
  expect(explanation.why).toBe('3 of 5 exercises with enough history stalled in the last 14 days.');
  expect(explanation.evidence.filter((row) => !row.context).map((row) => row.label)).toEqual(['Back Squat', 'Bench Press']);
  expect(explanation.evidence.filter((row) => row.context)).toEqual([
    { label: 'Sleep', value: 'Last 7 days unknown (2 of 7 nights). Baseline 7 h 11 min (6 of 7 nights).', context: true },
    { label: 'HRV', value: 'Last 7 days 42 ms (6 of 7 days). Baseline 48 ms (6 of 7 days).', context: true },
    { label: 'Resting heart rate', value: 'Last 7 days 58 bpm (6 of 7 days). Baseline 55 bpm (6 of 7 days).', context: true },
  ]);
  expect(explainDeload(record({ ...deload, sessions: 1 }, { kind: 'deload', direction: null }))).toMatchObject({ title: 'Deload for your next session', horizon: expect.stringContaining('the next session you start') });
  expect(explainDeload(record({ ...deload, health: null }, { kind: 'deload', direction: null })).evidence).toHaveLength(2);
});
