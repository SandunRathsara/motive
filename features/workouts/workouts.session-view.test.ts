import type { SetEntry } from './workouts.schemas';
import { buildActiveSession, runningRest, type RestState } from './workouts.session-view';
import { detail, entry, exerciseView, history, pushUp, session, squat, t0 } from './workouts.test-kit';

test('an exercise carries its prescription, recommendation and last session', () => {
  const view = exerciseView(buildActiveSession(detail({ squatHistory: [history([[80, 8], [80, 8], [80, 7]])] }), null), 'sq');
  expect(view).toMatchObject({
    name: 'Back Squat', prescriptionText: '3 × 6–10', progressText: '0 of 3 sets', workingSets: 3, complete: false, incrementKg: 2.5, reasonLine: null, sets: [],
    recommendedSets: [{ loadKg: 80, reps: 9 }, { loadKg: 80, reps: 9 }, { loadKg: 80, reps: 8 }],
    lastSets: [{ loadKg: 80, reps: 8 }, { loadKg: 80, reps: 8 }, { loadKg: 80, reps: 7 }],
  });
});

test('a first session has no recommendation, and a bodyweight exercise says so', () => {
  const content = buildActiveSession(detail(), null);
  expect(exerciseView(content, 'sq')).toMatchObject({ recommendedSets: null, lastSets: [], bodyweight: false });
  expect(exerciseView(content, 'pu')).toMatchObject({ recommendedSets: null, bodyweight: true });
});

test('sets keep their logged order; warmups are numbered apart and sets beyond the plan are extra', () => {
  const sets = [
    entry('b', squat, 2, 80, 8), entry('w', squat, 0, 40, 10, 'warmup'), entry('a', squat, 1, 80, 9),
    entry('c', squat, 3, 80, 8), entry('d', squat, 4, 80, 6),
  ];
  const content = buildActiveSession(detail({ sets }), null);
  const view = exerciseView(content, 'sq');
  expect(view.sets.map((set) => [set.id, set.label])).toEqual([['w', 'Warmup 1'], ['a', 'Set 1'], ['b', 'Set 2'], ['c', 'Set 3'], ['d', 'Extra set']]);
  expect(view).toMatchObject({ complete: true, progressText: '3 of 3 sets', setsText: '80 × 9, 80 × 8, 80 × 8, 80 × 6' });
  // The extra set never inflates the session's progress.
  expect(content).toMatchObject({ loggedWorkingSets: 3, prescribedWorkingSets: 5, progressText: '3 of 5 sets' });
});

test('a Load Reset carries its one reason line', () => {
  const failing = [history([[100, 5], [100, 5], [100, 5]]), { ...history([[100, 5], [100, 5], [100, 5]]), id: 'older' }];
  expect(exerciseView(buildActiveSession(detail({ squatHistory: failing }), null), 'sq').reasonLine).toBe('Reset after 2 sessions under 6 reps');
});

test('session facts and the rest are passed through; a finished session is not active', () => {
  const rest = { deadlineMs: 5, durationSeconds: 90 };
  const sets = [entry('a', squat, 0, 80, 8), entry('p', pushUp, 0, null, 10)];
  expect(buildActiveSession(detail({ sets }), rest)).toMatchObject({ templateName: 'Full Body', active: true, deload: false, progressText: '2 of 5 sets', rest });
  expect(buildActiveSession(detail({ sets, ended: true }), null)).toMatchObject({ active: false, rest: null });
});

test('the rest override rides on the exercise', () => {
  const custom = detail();
  custom.exercises[0].templateExercise = { ...squat, restOverrideSeconds: 150 };
  expect(exerciseView(buildActiveSession(custom, null), 'sq').restSeconds).toBe(150);
  expect(exerciseView(buildActiveSession(detail(), null), 'sq').restSeconds).toBe(90);
});

describe('the rest after a relaunch (TRN-3)', () => {
  const { prescription } = session({ prescription: { templateName: 'Full Body', exercises: [squat, { ...pushUp, restOverrideSeconds: 150 }] } });
  const at = (seconds: number) => t0 + seconds * 1000;
  const squatSet = { ...entry('a', squat, 0, 80, 8), committedAt: at(0) };
  const pushUpSet = { ...entry('p', pushUp, 0, null, 10), committedAt: at(60) };

  test.each<[string, SetEntry[], number, RestState | null]>([
    ['the default rest', [squatSet], 30, { deadlineMs: at(90), durationSeconds: 90 }],
    ['the latest set decides, with its own rest', [pushUpSet, squatSet], 100, { deadlineMs: at(210), durationSeconds: 150 }],
    ['an edit does not move it', [{ ...squatSet, editedAt: at(80) }], 85, { deadlineMs: at(90), durationSeconds: 90 }],
    ['one that ran out is gone', [squatSet], 90, null],
    ['a clock set back since then', [squatSet], -3_600, null],
    ['nothing logged', [], 0, null],
  ])('%s', (_name, sets, seconds, expected) => {
    expect(runningRest(prescription, sets, at(seconds))).toEqual(expected);
  });
});
