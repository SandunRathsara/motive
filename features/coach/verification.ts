import { createWorkoutRepository, starterSessionTemplate } from '@/features/workouts';
import type { VerificationScenario } from '@/lib/contracts/verification-scenario';
import type { SqlConnection } from '@/lib/persistence';
import { createCoachRepository } from './services/coach-repository';

/** Back-dated coach records for the verification build (§10b); reachable only through the verification registry. */
const hour = 3_600_000, day = 24 * hour;

async function seedSession(tx: SqlConnection, id: string, startedAt: number): Promise<void> {
  const repository = createWorkoutRepository(tx);
  const { id: templateId, name: templateName, exercises } = starterSessionTemplate;
  await repository.insertSession({ id, templateId, startedAt, endedAt: startedAt + hour, completed: true, deload: false, prescription: { templateName, exercises } });
  for (const [index, reps] of [8, 8, 7].entries()) {
    await repository.insertSet({
      id: `${id}-${index}`, sessionId: id, templateExerciseId: exercises[0].id, exerciseId: exercises[0].exerciseId, index, type: 'working',
      loadKg: 60, reps, committedAt: startedAt + (index + 1) * 180_000, editedAt: null,
    });
  }
}

/** An answered thread, one of whose two cited sessions was deleted since, then one a Warning Sign closed. */
async function seedThreads(tx: SqlConnection, now: number): Promise<void> {
  const repository = createCoachRepository(tx);
  const answered = now - 5 * day, closed = now - 3 * day;
  await seedSession(tx, 'coach-fixture-kept', now - 6 * day);
  await repository.insertThread({ id: 'coach-fixture-answered', createdAt: answered, planChangeNumber: null, closedAt: null, closedByEscalation: false });
  await repository.appendMessage({ kind: 'owner', id: 'coach-fixture-q1', threadId: 'coach-fixture-answered', text: 'How did my last session go?', createdAt: answered, sendState: 'sent' });
  await repository.appendMessage({
    kind: 'answer', id: 'coach-fixture-a1', threadId: 'coach-fixture-answered', createdAt: answered + 5_000, insufficientData: false,
    text: 'You finished your squats with steady loads. Next step: repeat the same session. Want to look at one exercise?',
    citations: [
      { kind: 'session', id: 'coach-fixture-kept', label: 'Full Body, kept', day: null },
      { kind: 'session', id: 'coach-fixture-deleted', label: 'Full Body, deleted', day: null },
    ],
  });
  await repository.insertThread({ id: 'coach-fixture-closed', createdAt: closed, planChangeNumber: null, closedAt: closed, closedByEscalation: true });
  await repository.appendMessage({ kind: 'owner', id: 'coach-fixture-q2', threadId: 'coach-fixture-closed', text: 'I get chest pain on the stairs', createdAt: closed, sendState: 'notSentMatched' });
  await repository.appendMessage({
    kind: 'escalation', id: 'coach-fixture-e2', threadId: 'coach-fixture-closed', text: 'Seeded card', createdAt: closed,
    sign: 'chestPain', source: 'chatMatcher', escalationId: null, overridden: false,
  });
}

export const coachVerificationScenarios: readonly VerificationScenario[] = [
  {
    id: 'coach-recent-training', group: 'coach', title: 'Coach: two sessions this week',
    async load(tx, now) { for (const daysAgo of [4, 2]) await seedSession(tx, `coach-fixture-${daysAgo}`, now - daysAgo * day); },
  },
  { id: 'coach-threads', group: 'coach', title: 'Coach: an answered thread and one a Warning Sign closed', load: seedThreads },
];
