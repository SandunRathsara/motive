import { foodKeys } from '@/features/food';
import { planKeys } from '@/features/plan';
import { workoutKeys } from '@/features/workouts';

export const coachKeys = {
  all: ['coach'] as const,
  latest: ['coach', 'latest'] as const,
  threads: ['coach', 'threads'] as const,
  thread: (id: string) => ['coach', 'thread', id] as const,
  source: (kind: string, id: string, day: string | null) => ['coach', 'source', kind, id, day] as const,
  sendIn: (threadId: string) => ['coach', 'send', threadId] as const,
  // These sit under their owners' prefixes, so a deleted session or meal and a new Plan Change refresh the coach too.
  missingSessions: (keys: readonly string[]) => [...workoutKeys.all, 'coachCitations', ...keys] as const,
  missingMeals: (keys: readonly string[]) => [...foodKeys.intake, 'coachCitations', ...keys] as const,
  changes: [...planKeys.all, 'coachExplanations'] as const,
};
