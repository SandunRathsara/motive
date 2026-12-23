import { deloadPrescription, evaluateDeload, type DeloadRuleInput } from './workouts.deload';

const DAY = 86_400_000;
const now = Date.UTC(2026, 10, 9, 10);
const exercise = (name: string, sessionCount: number, ...stalledDaysAgo: number[]): DeloadRuleInput['exercises'][number] => ({
  name, sessionCount, stalls: stalledDaysAgo.map((days) => ({ kind: 'no-rep-gain', at: now - days * DAY })),
});
const input = (exercises: DeloadRuleInput['exercises'], patch: Partial<DeloadRuleInput> = {}): DeloadRuleInput =>
  ({ exercises, weeklyTarget: 3, active: false, lastDeloadAt: null, now, ...patch });

test.each<[string, DeloadRuleInput, [stalled: number, eligible: number] | string]>([
  ['exactly half stalled', input([exercise('A', 3, 2), exercise('B', 5)]), [1, 2]],
  ['less than half stalled', input([exercise('A', 3, 2), exercise('B', 5), exercise('C', 3)]), 'tooFewStalls'],
  ['exercises with under 3 sessions do not count', input([exercise('A', 3, 2), exercise('B', 2), exercise('C', 1)]), [1, 1]],
  ['an exercise that may have 3 sessions, one unreadable, counts against a Deload', input([exercise('A', 3, 2), { ...exercise('B', 2), unreadable: 1 }, { ...exercise('C', 2), unreadable: 1 }]), 'tooFewStalls'],
  ['but never towards one', input([{ ...exercise('A', 2, 2), unreadable: 1 }]), 'tooLittleHistory'],
  ['nothing has 3 sessions yet', input([exercise('A', 2), exercise('B', 0)]), 'tooLittleHistory'],
  ['an empty program history', input([]), 'tooLittleHistory'],
  ['a Stall exactly 14 days old counts', input([exercise('A', 3, 14)]), [1, 1]],
  ['an older Stall does not', input([exercise('A', 3, 15)]), 'tooFewStalls'],
  ['a Deload is already running', input([exercise('A', 3, 2)], { active: true }), 'deloadActive'],
  ['Stalls before the last Deload were already handled', input([exercise('A', 6, 5)], { lastDeloadAt: now - 4 * DAY }), 'tooFewStalls'],
  ['a new Stall after the last Deload counts', input([exercise('A', 6, 5, 1)], { lastDeloadAt: now - 4 * DAY }), [1, 1]],
])('%s', (_, rule, expected) => {
  const evaluation = evaluateDeload(rule);
  if (typeof expected === 'string') expect(evaluation).toEqual({ status: 'noFire', reason: expected });
  else expect(evaluation).toMatchObject({ status: 'candidate', candidate: { direction: null, before: null, after: 3, snapshot: { stalledCount: expected[0], eligibleCount: expected[1], sessions: 3 } } });
});

test('the prescription halves working sets, rounded up, and leaves everything else alone', () => {
  const template = (workingSets: number) => ({ id: `te-${workingSets}`, exerciseId: 'back-squat', workingSets, repRange: { min: 6, max: 10 }, incrementKg: 2.5, restOverrideSeconds: 120 });
  expect(deloadPrescription([1, 2, 3, 4, 5].map(template)))
    .toEqual([1, 1, 2, 2, 3].map((workingSets, index) => ({ ...template(index + 1), workingSets })));
});
