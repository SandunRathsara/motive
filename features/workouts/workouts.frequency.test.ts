import { evaluateFrequency, type FrequencyWeek } from './workouts.frequency';

const weeks = (...values: [completed: number, target: number, unreadable?: number][]): FrequencyWeek[] =>
  values.map(([completed, target, unreadable], index) => ({ weekStartDay: `2026-10-${String(5 + index * 7).padStart(2, '0')}`, completed, target, ...(unreadable ? { unreadable } : {}) }));

test.each<[string, FrequencyWeek[], number, { direction: 'up' | 'down'; after: number } | string]>([
  ['3 weeks below', weeks([2, 4], [3, 4], [0, 4]), 4, { direction: 'down', after: 3 }],
  ['3 weeks above', weeks([5, 4], [6, 4], [5, 4]), 4, { direction: 'up', after: 5 }],
  ['only the last 3 weeks count', weeks([4, 4], [3, 4], [3, 4], [3, 4]), 4, { direction: 'down', after: 3 }],
  ['one week on target', weeks([3, 4], [4, 4], [3, 4]), 4, 'onTarget'],
  ['mixed directions', weeks([3, 4], [5, 4], [3, 4]), 4, 'onTarget'],
  ['the program is younger than 3 full weeks', weeks([0, 4], [0, 4]), 4, 'programTooNew'],
  ['no target below 1', weeks([0, 1], [0, 1], [0, 1]), 1, 'atLimit'],
  ['no target above 6', weeks([7, 6], [8, 6], [7, 6]), 6, 'atLimit'],
  ['each week uses the target in effect at its start', weeks([3, 3], [3, 4], [3, 4]), 4, 'onTarget'],
  ['a target already lowered to what was done does not fall again', weeks([3, 4], [3, 4], [3, 4]), 3, 'onTarget'],
  ['short even with the unreadable workout counted', weeks([2, 4, 1], [3, 4], [3, 4]), 4, { direction: 'down', after: 3 }],
  ['short only if the unreadable workout were missed', weeks([3, 4, 1], [3, 4], [3, 4]), 4, 'unreadableWorkouts'],
  ['above without the unreadable workout', weeks([5, 4, 1], [5, 4], [5, 4]), 4, { direction: 'up', after: 5 }],
  ['above only with the unreadable workout', weeks([4, 4, 1], [5, 4], [5, 4]), 4, 'unreadableWorkouts'],
  ['a week on target settles it whatever the unreadable workout was', weeks([3, 4, 1], [4, 4], [3, 4]), 4, 'onTarget'],
  ['an unreadable workout at the lowest target prevents nothing', weeks([0, 1, 1], [0, 1], [0, 1]), 1, 'onTarget'],
])('%s', (_, history, currentTarget, expected) => {
  const evaluation = evaluateFrequency({ weeks: history, currentTarget });
  if (typeof expected === 'string') expect(evaluation).toEqual({ status: 'noFire', reason: expected });
  else expect(evaluation).toMatchObject({ status: 'candidate', candidate: { ...expected, before: currentTarget, snapshot: { weeks: history.slice(-3), programWeeks: history.length } } });
});
