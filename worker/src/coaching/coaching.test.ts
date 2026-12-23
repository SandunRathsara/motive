import { reset } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyPaths } from '../../../lib/contracts/ai-proxy';
import { textWarningSignIds } from '../../../lib/contracts/warning-signs';
import { anthropicReply, call, coachAnswer, coachingRequest, stubUpstreams } from '../../test/support';
import { coachOutputSchema } from './prompt';

afterEach(async () => { vi.unstubAllGlobals(); await reset(); });

const ask = async (answers: object[], body: object = coachingRequest()) => {
  const calls = stubUpstreams({ model: answers.map((answer) => () => anthropicReply(answer)) });
  return { reply: await call(proxyPaths.coaching, { body }), calls: calls.model };
};

it('returns a validated answer and sends the context as data, outside the schema', async () => {
  const { reply, calls } = await ask([{ ...coachAnswer, evidenceRefs: ['e1', 'e2', 'e1'] }]);
  expect(reply).toMatchObject({ status: 200, json: { ...coachAnswer, evidenceRefs: ['e1', 'e2'] } });
  const sent = JSON.parse(calls[0].body) as { system: string; messages: { content: { text: string }[] }[]; output_config: object };
  expect(JSON.parse(sent.messages[0].content[0].text)).toEqual(coachingRequest());
  expect(sent.system).not.toContain('2026-12-19');
  expect(JSON.stringify(sent.output_config)).not.toMatch(/"e\d|2100/);
});

describe('context strictness', () => {
  const valid = coachingRequest();
  const day = valid.context.days[0];
  it.each([
    ['a stored id', { ...valid, context: { ...valid.context, days: [{ ...day, id: '0b9c1c9e-0000-4000-8000-000000000000' }] } }],
    ['a name', { ...valid, context: { ...valid.context, ownerName: 'Synthetic' } }],
    ['a birth date', { ...valid, context: { ...valid.context, plan: { ...valid.context.plan, birthDate: '1990-01-01' } } }],
    ['a missing value instead of null', { ...valid, context: { ...valid.context, days: [{ ...day, hrvMs: undefined }] } }],
    ['no count of what was unreadable', { ...valid, context: { ...valid.context, unreadable: undefined } }],
    ['the id of an unreadable session', { ...valid, context: { ...valid.context, unreadable: { ...valid.context.unreadable, ids: ['x'] } } }],
    ['a seventh turn', { ...valid, turns: Array.from({ length: 7 }, () => ({ role: 'owner', text: 'Hi' })) }],
    ['a provider thread', { ...valid, threadId: 'x' }],
  ])('rejects %s without calling the model', async (_, body) => {
    const { reply, calls } = await ask([], body);
    expect(reply).toMatchObject({ status: 400, json: { error: 'invalidRequest' } });
    expect(calls).toEqual([]);
  });
});

it('accepts unknown session counts, and tells the model they are not zero', async () => {
  const { context } = coachingRequest();
  const body = coachingRequest({ context: {
    ...context, days: [{ ...context.days[0], completedSessions: null }], plan: { ...context.plan, sessionsThisWeek: null }, unreadable: { sessions: 1, sets: 2 },
  } });
  const { reply, calls } = await ask([coachAnswer], body);
  expect(reply.status).toBe(200);
  const sent = JSON.parse(calls[0].body) as { system: string; messages: { content: { text: string }[] }[] };
  expect(JSON.parse(sent.messages[0].content[0].text)).toEqual(body);
  for (const field of ['null means unknown, never zero', 'completedSessions', 'sessionsThisWeek', '"unreadable"']) expect(sent.system).toContain(field);
});

describe('answer validation', () => {
  it.each([
    ['a foreign evidence ref', { ...coachAnswer, evidenceRefs: ['e9'] }],
    ['an empty answer', { ...coachAnswer, answer: ' ' }],
    ['an unknown Warning Sign', { ...coachAnswer, escalation: 'suddenWeightChange' }],
    ['an extra field', { ...coachAnswer, diagnosis: 'x' }],
  ])('asks once more, then fails, on %s', async (_, answer) => {
    expect((await ask([answer, coachAnswer])).reply.status).toBe(200);
    expect((await ask([answer, answer])).reply).toMatchObject({ status: 502, json: { error: 'invalidOutput' } });
  });

  it.each(textWarningSignIds)('discards the answer when it escalates %s', async (escalation) => {
    // Neither other capitals nor a flaw elsewhere may lose the sign.
    for (const written of [escalation, escalation.toUpperCase()]) {
      const { reply } = await ask([{ ...coachAnswer, escalation: written, evidenceRefs: ['nonsense'] }]);
      expect(reply).toMatchObject({ status: 200, json: { answer: '', evidenceRefs: [], insufficientData: false, escalation } });
    }
  });
});

it('decides the escalation first and offers only text Warning Signs', () => {
  expect(Object.keys(coachOutputSchema.properties)[0]).toBe('escalation');
  expect(coachOutputSchema.properties.escalation.anyOf[0].enum).toEqual([...textWarningSignIds]);
});
