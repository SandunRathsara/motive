import { ProxyError, type CoachingResponse } from '@/lib/contracts/ai-proxy';
import { migrations } from '@/lib/persistence';
import { migrateRecord } from '@/lib/persistence/runner';
import { nodeExecutor } from '@/lib/persistence/testing/node-executor';
import type { ConsentStatus } from '@/features/consent';
import type { EscalationCardViewModel, TextCheckResult } from '@/features/safety';
import { snapshot } from '../__fixtures__/snapshot';
import { createCoachRepository, inCoachTransaction } from './coach-repository';
import { createCoachService, type Interruption } from './coach-service';

const card: EscalationCardViewModel = { sign: 'chestPain', tier: 'urgent', text: 'Fixed card', actions: [] };
const reply = (extra: Partial<CoachingResponse> = {}): CoachingResponse => ({ answer: 'You ate 1,640 kcal today.', evidenceRefs: [], insufficientData: false, escalation: null, ...extra });
const open: ReturnType<typeof nodeExecutor>[] = [];
afterEach(async () => { await Promise.all(open.splice(0).map((db) => db.close())); });

async function setup({ deadlineMs }: { deadlineMs?: number } = {}) {
  const db = nodeExecutor();
  open.push(db);
  await db.exec('PRAGMA foreign_keys = ON');
  await migrateRecord(db, async () => {}, migrations);
  const calls: string[] = [];
  let sequence = 0;
  let sent: { body: string; at: number } | null = null;
  let interrupt: ((reason: Interruption) => void) | null = null;
  const repository = createCoachRepository(db);
  const world = {
    consent: 'granted' as ConsentStatus, online: true,
    ask: jest.fn(async (_body: string, _options?: { signal?: AbortSignal }): Promise<CoachingResponse> => reply()),
    markOverridden: jest.fn(async (_id: string) => {}),
    recordModelEscalation: jest.fn(async () => ({ escalationId: 'model-1' as string | null, card })),
  };
  const service = createCoachService({
    repository, transaction: (work) => inCoachTransaction(work, db),
    coaching: { ask: (body, options) => { calls.push('network'); return world.ask(body, options); } },
    checkText: async (text): Promise<TextCheckResult> => {
      calls.push('matcher');
      return text.includes('chest pain') ? { status: 'matched', sign: 'chestPain', escalationId: 'match-1', card } : { status: 'clear' };
    },
    consentStatus: async () => { calls.push('consent'); return world.consent; },
    isOnline: async () => { calls.push('online'); return world.online; },
    readSnapshot: async () => snapshot(), escalationCard: () => card,
    recordModelEscalation: () => world.recordModelEscalation(), markOverridden: (id) => world.markOverridden(id),
    lastContext: { get: () => sent, hold: (value) => { sent = value; }, clear: () => { sent = null; } },
    watchInterruptions: (notify) => { interrupt = notify; return () => { interrupt = null; }; },
    onChanged: () => {}, now: () => 1_000 + sequence, newId: () => `id-${++sequence}`, deadlineMs,
  });
  const messages = async (threadId = 't') => (await repository.listMessages(threadId)).rows;
  const send = (text: string, threadId = 't') => service.send({ threadId, planChangeNumber: null, text });
  return { db, repository, service, world, calls, messages, send, lastSent: () => sent, interrupt: (reason: Interruption) => interrupt?.(reason) };
}
/** An adapter that never answers until the test does. */
function pending() {
  let answer!: (value: CoachingResponse) => void;
  let started!: () => void;
  const reached = new Promise<void>((resolve) => { started = resolve; });
  const ask = () => { started(); return new Promise<CoachingResponse>((resolve) => { answer = resolve; }); };
  return { ask, reached, answer: (value: CoachingResponse) => answer(value) };
}

test('checks safety, then consent, then connectivity, saves the question, and only then sends exactly what is shown', async () => {
  const { calls, world, messages, service, lastSent } = await setup();
  let stateAtSend: unknown;
  world.ask.mockImplementation(async () => { stateAtSend = (await messages()).map((message) => message.kind === 'owner' && message.sendState); return reply(); });
  const onCommitted = jest.fn(() => { calls.push('committed'); });
  expect(await service.send({ threadId: 't', planChangeNumber: null, text: '  How am I doing? ', onCommitted })).toEqual({ status: 'answered' });
  expect(calls.slice(0, 4)).toEqual(['matcher', 'consent', 'online', 'committed']);
  expect(calls.at(-1)).toBe('network');
  expect(stateAtSend).toEqual(['sending']);
  expect(lastSent()?.body).toBe(world.ask.mock.calls[0][0]);
  expect(await messages()).toMatchObject([{ kind: 'owner', text: 'How am I doing?', sendState: 'sent' }, { kind: 'answer', text: 'You ate 1,640 kcal today.' }]);
});

test.each([
  ['notAsked', true, 'consentRequired'], ['revoked', true, 'consentRequired'], ['termsChanged', true, 'consentRequired'], ['granted', false, 'offline'],
] as const)('consent %s, online %s: nothing is saved or sent', async (consent, online, reason) => {
  const { world, send, messages } = await setup();
  Object.assign(world, { consent, online });
  expect(await send('How am I doing?')).toEqual({ status: 'blocked', reason });
  expect(world.ask).not.toHaveBeenCalled();
  expect(await messages()).toEqual([]);
});

test('a Warning Sign is stored unsent and closes the thread, offline and without consent', async () => {
  const { world, send, calls, messages, repository } = await setup();
  Object.assign(world, { consent: 'notAsked', online: false });
  expect(await send('I have chest pain')).toEqual({ status: 'escalated', card, saved: true });
  expect(calls).toEqual(['matcher']);
  expect(await messages()).toMatchObject([{ kind: 'owner', sendState: 'notSentMatched' }, { kind: 'escalation', source: 'chatMatcher', escalationId: 'match-1', overridden: false }]);
  expect(await repository.getThread('t')).toMatchObject({ closedByEscalation: true });
  world.consent = 'granted'; world.online = true;
  expect(await send('And now?')).toEqual({ status: 'blocked', reason: 'closed' });
  expect(await send('chest pain again')).toMatchObject({ status: 'escalated', saved: false });
  expect((await messages()).at(-1)?.kind).toBe('escalation');
  expect(await send('A new question', 'next')).toEqual({ status: 'answered' });
  expect(world.ask.mock.calls[0][0]).not.toContain('chest pain');
});

test('the card still shows when the record refuses the write', async () => {
  const { db, send } = await setup();
  await db.exec('DROP TABLE coach_message');
  expect(await send('chest pain')).toEqual({ status: 'escalated', card, saved: false });
});

test('"That’s not what I meant" records the override, reopens the thread and sends the stored message', async () => {
  const { world, send, service, messages, repository } = await setup();
  await send('chest pain day');
  const [, stored] = await messages();
  world.online = false;
  expect(await service.override(stored.id)).toEqual({ status: 'blocked', reason: 'offline' });
  expect(world.markOverridden).not.toHaveBeenCalled();
  world.online = true;
  expect(await service.override(stored.id)).toEqual({ status: 'answered' });
  expect(world.markOverridden).toHaveBeenCalledWith('match-1');
  expect(await messages()).toMatchObject([{ kind: 'owner', sendState: 'sent' }, { kind: 'escalation', overridden: true }, { kind: 'answer' }]);
  expect(await repository.getThread('t')).toMatchObject({ closedAt: null, closedByEscalation: false });
  expect(await service.override(stored.id)).toEqual({ status: 'blocked', reason: 'closed' });
});

test('the model’s escalation discards its answer and closes the thread, also after an override', async () => {
  const { world, send, service, messages } = await setup();
  world.ask.mockResolvedValue(reply({ answer: 'Never shown', escalation: 'chestPain' }));
  await send('chest pain day');
  expect(await service.override((await messages())[1].id)).toEqual({ status: 'escalated', card, saved: true });
  expect((await messages()).at(-1)).toMatchObject({ kind: 'escalation', source: 'chatModel', escalationId: 'model-1' });
  expect(JSON.stringify(await messages())).not.toContain('Never shown');
  world.recordModelEscalation.mockRejectedValue(new Error('write failed'));
  expect(await send('Something else', 'next')).toEqual({ status: 'escalated', card, saved: true });
  expect((await messages('next')).at(-1)).toMatchObject({ escalationId: null });
});

test.each([
  ['timeout', 'sent', 'timeout'], ['refusal', 'sent', 'refusal'], ['upstream', 'sent', 'unavailable'], ['offline', 'sent', 'offline'],
  ['capReached', 'notSentFailed', 'capReached'], ['unauthorized', 'notSentFailed', 'notEnrolled'], ['notConfigured', 'notSentFailed', 'notConfigured'],
] as const)('%s shows a fallback and marks the question %s', async (code, sendState, reason) => {
  const { world, send, messages, lastSent } = await setup();
  world.ask.mockRejectedValue(new ProxyError(code));
  expect(await send('How am I doing?')).toEqual({ status: 'fallback' });
  expect(await messages()).toMatchObject([{ sendState }, { kind: 'fallback', reason }]);
  expect(lastSent() === null).toBe(code === 'notConfigured');
});

test('an answer that fails validation is never stored', async () => {
  const { world, send, messages } = await setup();
  world.ask.mockResolvedValue(reply({ answer: 'Eat 9,999 kcal.' }));
  expect(await send('How am I doing?')).toEqual({ status: 'fallback' });
  expect((await messages())[1]).toMatchObject({ kind: 'fallback', reason: 'invalidAnswer' });
  expect(JSON.stringify(await messages())).not.toContain('9,999');
});

test.each(['background', 'revoked'] as const)('%s aborts the request, and a late answer is dropped', async (reason) => {
  const { world, send, messages, interrupt, lastSent } = await setup();
  const late = pending();
  world.ask.mockImplementation(late.ask);
  const result = send('How am I doing?');
  await late.reached;
  interrupt(reason);
  expect(world.ask.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(await result).toEqual({ status: 'stopped' });
  late.answer(reply());
  expect(await messages()).toMatchObject([{ sendState: 'sent' }, { kind: 'fallback', reason: 'interrupted' }]);
  expect(lastSent() === null).toBe(reason === 'revoked');
});

test.each(['background', 'revoked'] as const)('%s before the request exists sends nothing', async (reason) => {
  const { world, service, messages, interrupt } = await setup();
  const result = service.send({ threadId: 't', planChangeNumber: null, text: 'How am I doing?', onCommitted: () => interrupt(reason) });
  expect(await result).toEqual({ status: 'stopped' });
  expect(world.ask).not.toHaveBeenCalled();
  expect(await messages()).toMatchObject([{ sendState: 'notSentFailed' }, { kind: 'fallback', reason: 'interrupted' }]);
});

test('the deadline falls back', async () => {
  const { world, send, messages } = await setup({ deadlineMs: 50 });
  world.ask.mockImplementation(pending().ask);
  expect(await send('How am I doing?')).toEqual({ status: 'fallback' });
  expect((await messages())[1]).toMatchObject({ kind: 'fallback', reason: 'timeout' });
});

test('one request at a time, but a Warning Sign is still caught and stays the last item', async () => {
  const { world, send, messages } = await setup();
  const slow = pending();
  world.ask.mockImplementation(slow.ask);
  const first = send('How am I doing?');
  await slow.reached;
  expect(await send('Another')).toEqual({ status: 'blocked', reason: 'busy' });
  expect(await send('chest pain')).toMatchObject({ status: 'escalated', saved: true });
  await first;
  expect((await messages()).map(({ kind }) => kind)).toEqual(['owner', 'owner', 'escalation']);
});

test('delete-all stops the request and writes nothing afterwards', async () => {
  const { world, send, service, messages } = await setup();
  const slow = pending();
  world.ask.mockImplementation(slow.ask);
  const result = send('How am I doing?');
  await slow.reached;
  expect(service.isIdle()).toBe(false);
  await service.shutDown();
  expect(await result).toEqual({ status: 'stopped' });
  expect(service.isIdle()).toBe(true);
  expect(await messages()).toHaveLength(1);
});
