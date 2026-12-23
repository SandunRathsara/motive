import { buildExerciseHistory } from './workouts.history-view';
import { entry, session, squat, utc } from './workouts.test-kit';

describe('Exercise history', () => {
  test('combines sessions across templates, newest first, with warmups kept apart', () => {
    const library = { id: 'back-squat', name: 'Back Squat', muscleGroup: 'quadriceps' as const, equipment: 'barbell' as const, bodyweight: false };
    const content = buildExerciseHistory('back-squat', library, { unreadableSets: 0, sessions: [
      { session: session({ id: 'b', startedAt: Date.UTC(2026, 10, 9, 10) }), sets: [entry('1', squat, 1, 80, 9), entry('0', squat, 0, 80, 10), entry('w', squat, 0, 40, 10, 'warmup')] },
      { session: session({ id: 'a', startedAt: Date.UTC(2026, 10, 2, 10), prescription: { templateName: 'Lower', exercises: [squat] } }), sets: [entry('9', squat, 0, null, 12, 'warmup')] },
    ] }, utc);
    expect(content).toMatchObject({ name: 'Back Squat', muscleGroupLabel: 'Quadriceps', sessionCountText: '2 sessions', skippedText: null });
    expect(content.sessions).toEqual([
      { sessionId: 'b', templateName: 'Full Body', dateText: 'Mon 9 Nov', setsText: '80 × 10, 80 × 9', warmupText: 'Warmup 40 × 10', deload: false },
      { sessionId: 'a', templateName: 'Lower', dateText: 'Mon 2 Nov', setsText: 'Warmups only', warmupText: 'Warmup 12 reps', deload: false },
    ]);
  });

  test('says how many sets of the exercise couldn’t be read', () => {
    const text = (unreadableSets: number) => buildExerciseHistory('back-squat', null, { sessions: [], unreadableSets }, utc).skippedText;
    expect(text(1)).toBe('1 set of this exercise couldn’t be read and was left out. It’s kept in your record.');
    expect(text(2)).toBe('2 sets of this exercise couldn’t be read and were left out. They’re kept in your record.');
  });
});
