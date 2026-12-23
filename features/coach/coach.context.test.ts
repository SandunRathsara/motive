import { assembled, asOf, planChange, snapshot } from './__fixtures__/snapshot';
import { assembleRequest, buildTurns } from './coach.context';
import { shiftDay } from './coach.days';
import type { CoachMessage } from './coach.schemas';

test('sends 28 explicit days, and unknown is null, never 0', () => {
  const { request } = assembled();
  expect(request.context.days).toHaveLength(28);
  expect(request.context.days.at(-1)).toMatchObject({
    day: asOf, weightKg: 80.2, sleepMin: null, hrvMs: 52, restingHrBpm: null, restingHrBaselineBpm: 58,
    kcal: 1_640, carbsG: null, fatG: 50, unknownFoodItems: 2, loggedDay: true, completedSessions: 0,
  });
  // A day nobody logged is unknown, not a day of eating nothing.
  expect(request.context.days[0]).toMatchObject({ day: shiftDay(asOf, -27), kcal: null, proteinG: null, weightKg: null, loggedDay: null });
  expect(request.context.coverage).toMatchObject({ weight: { known: 1, of: 28 }, sleep: { known: 0, of: 28 }, loggedDays: { known: 1, of: 28 } });
  expect(request.context.training.at(-1)?.sets).toEqual([{ type: 'working', loadKg: null, reps: 6 }]);
});

test('local ids stay on the device; every ref maps back to its source', () => {
  const { body, refs, request } = assembled({ planChange });
  expect(body).not.toMatch(/secret/);
  const used = [...request.context.days, ...request.context.food, ...request.context.training, request.context.plan, request.context.nutrition!, request.context.planChange!].map(({ ref }) => ref);
  expect(new Set(used).size).toBe(used.length);
  expect([...refs.keys()].sort()).toEqual([...used].sort());
  expect(refs.get(request.context.food[0].ref)).toEqual({ kind: 'meal', id: 'item-secret', label: 'Rice · Lunch', day: asOf });
  expect(refs.get(request.context.training[0].ref)).toMatchObject({ kind: 'session', id: 'session-secret' });
  expect(request.context.planChange?.evidence).toContainEqual({ label: 'Sleep, 7-day mean', value: '6 h 40 min', notUsedInDecision: true });
});

test('food and sets outside the last 7 days are never sent, whatever the reader returned', () => {
  const base = snapshot();
  const { request } = assembled({
    foodItems: [{ ...base.foodItems[0], day: shiftDay(asOf, -7) }, { ...base.foodItems[0], day: shiftDay(asOf, -6) }],
    sessions: [{ ...base.sessions[0], day: shiftDay(asOf, -7) }],
  });
  expect(request.context.food.map(({ day }) => day)).toEqual([shiftDay(asOf, -6)]);
  expect(request.context.training).toEqual([]);
});

test('unreadable training is counted within its window, and its figures are null, not 0', () => {
  const { request } = assembled({
    unreadableSessionDays: [shiftDay(asOf, -28), shiftDay(asOf, -27), shiftDay(asOf, -1)], unreadableSetDays: [shiftDay(asOf, -7), shiftDay(asOf, -6)], sessionsThisWeek: null,
  });
  expect(request.context.unreadable).toEqual({ sessions: 2, sets: 1 });
  // One session of yesterday is readable: 1 would still be a guess.
  expect([-27, -2, -1].map((offset) => request.context.days.at(offset - 1)?.completedSessions)).toEqual([null, 0, null]);
  expect(request.context.plan.sessionsThisWeek).toBeNull();
  expect(assembled().request.context.unreadable).toEqual({ sessions: 0, sets: 0 });
});

test('over budget it drops uncited food oldest first, then uncited sets, and keeps cited evidence', () => {
  const base = snapshot();
  const foodItems = Array.from({ length: 7 }, (_, index) => ({ ...base.foodItems[0], itemId: `item-${index}`, name: `Food ${index} ${'x'.repeat(200)}`, day: shiftDay(asOf, index - 6) }));
  const full = assembled({ foodItems });
  const cited = [{ kind: 'meal' as const, id: 'item-0', label: 'Food 0', day: shiftDay(asOf, -6) }];
  const trim = (maxBytes: number) => assembleRequest({ snapshot: snapshot({ foodItems }), question: 'How am I doing?', turns: [], cited, maxBytes });
  const slightly = trim(full.body.length - 1);
  if (!slightly.ok) throw new Error('should fit');
  expect(slightly.request.context.food.map(({ day }) => day)).toEqual([-6, -4, -3, -2, -1, 0].map((offset) => shiftDay(asOf, offset)));
  expect(slightly.request.context.training).toHaveLength(2);
  expect(slightly.request.context.days).toHaveLength(28);
  expect(slightly.refs.size).toBe(full.refs.size - 1);
  expect(trim(500)).toEqual({ ok: false, reason: 'tooLarge' });
});

test('turns are the last 6 messages the model received or that passed validation', () => {
  const base = { threadId: 't', createdAt: 0 };
  const owner = (position: number, sendState: 'sent' | 'sending' | 'notSentMatched' | 'notSentFailed' = 'sent'): CoachMessage => ({ ...base, kind: 'owner', id: `m${position}`, position, text: `q${position}`, sendState });
  const answer = (position: number): CoachMessage => ({
    ...base, kind: 'answer', id: `m${position}`, position, text: `a${position}`, insufficientData: false, citations: [{ kind: 'plan', id: String(position), label: 'Plan', day: null }],
  });
  const messages: CoachMessage[] = [
    owner(1), answer(2), owner(3), answer(4), owner(5), answer(6), owner(7), answer(8),
    owner(9, 'notSentFailed'), { ...base, kind: 'fallback', id: 'm10', position: 10, text: 'fallback', reason: 'timeout' },
    owner(11, 'notSentMatched'), { ...base, kind: 'escalation', id: 'm12', position: 12, text: 'card', sign: 'chestPain', source: 'chatMatcher', escalationId: null, overridden: false },
    owner(13, 'sending'),
  ];
  const { turns, cited } = buildTurns(messages, 'm13');
  expect(turns.map(({ role, text }) => `${role}:${text}`)).toEqual(['owner:q3', 'coach:a4', 'owner:q5', 'coach:a6', 'owner:q7', 'coach:a8']);
  expect(cited.map(({ id }) => id)).toEqual(['4', '6', '8']);
});
