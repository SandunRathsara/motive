import { coachingResponseSchema } from '@/lib/contracts/ai-proxy';
import { textWarningSignIds } from '@/lib/contracts/warning-signs';
import { assembled, planChange } from '../__fixtures__/snapshot';
import { validateResponse } from '../coach.validator';

const original = process.env.EXPO_PUBLIC_APP_VARIANT;
afterEach(() => {
  if (original === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
  else process.env.EXPO_PUBLIC_APP_VARIANT = original;
  jest.resetModules();
});
const mockProxy = { ask: jest.fn() };
jest.mock('@/features/ai-proxy', () => ({ createCoachingService: () => mockProxy }));
const load = (variant: 'owner' | 'verification') => {
  process.env.EXPO_PUBLIC_APP_VARIANT = variant;
  return jest.requireActual<typeof import('./coaching')>('./coaching').coachingService;
};

test('the owner build sends through the signing client; only the verification build answers from the script', () => {
  expect(load('owner')).toBe(mockProxy);
  jest.resetModules();
  expect(load('verification')).toBe(jest.requireActual<typeof import('./scripted-coaching')>('./scripted-coaching').scriptedCoaching);
});

test('scripted answers pass the same validation as real ones, and each trigger reaches its outcome', async () => {
  const service = load('verification');
  const ask = async (question: string, anchored = false) => {
    const { body, request, refs } = assembled({ planChange: anchored ? planChange : null }, question);
    return validateResponse(await service.ask(body), { context: request.context, refs });
  };
  const answer = await ask('Is chest day on track?');
  expect(answer).toMatchObject({ kind: 'answer', insufficientData: false });
  expect(answer.kind === 'answer' && answer.citations.map(({ kind }) => kind)).toEqual(['plan', 'session', 'meal', 'day']);
  expect(await ask('Why?', true)).toMatchObject({ kind: 'answer', citations: [{ kind: 'planChange', id: '3' }] });
  expect(await ask('scripted insufficient')).toMatchObject({ kind: 'answer', insufficientData: true });
  expect(await ask('scripted invalid')).toEqual({ kind: 'fallback', reason: 'invalidAnswer' });
  expect(await ask('scripted escalation')).toEqual({ kind: 'escalation', sign: 'medicalQuestion' });
  await expect(ask('scripted timeout')).rejects.toMatchObject({ code: 'timeout' });
  await expect(ask('scripted cap')).rejects.toMatchObject({ code: 'capReached' });
});

test('every id the model may return maps to one fixed card, and data-only signs are not among them', () => {
  const { escalationCard } = jest.requireActual<typeof import('@/features/safety')>('@/features/safety');
  const ids = coachingResponseSchema.shape.escalation.unwrap().options;
  expect([...ids].sort()).toEqual([...textWarningSignIds].sort());
  for (const id of ids) expect(escalationCard(id, 'chatModel')).toMatchObject({ sign: id, text: expect.stringMatching(/\S/) });
});
