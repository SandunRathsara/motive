import { healthLinkTexts } from './health-links';
import type { WorkoutSession } from '../workouts.schemas';

const minute = 60_000;
const session: WorkoutSession = {
  id: 's1', templateId: 'full-body', startedAt: 0, endedAt: 60 * minute, completed: true, deload: false,
  prescription: { templateName: 'Full Body', exercises: [] },
};

test('each workout is either linked to its session by name or Other Activity', () => {
  expect(healthLinkTexts([session], [
    { id: 'gym', startMs: 5 * minute, endMs: 55 * minute },
    { id: 'run', startMs: 300 * minute, endMs: 330 * minute },
  ], 400 * minute)).toEqual({ gym: 'Linked to Full Body', run: 'Other Activity' });
});
