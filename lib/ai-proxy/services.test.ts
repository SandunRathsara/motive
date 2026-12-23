import { proxyLimits, type RecognitionRequest } from '@/lib/contracts/ai-proxy';
import { createProxyCoachingService } from './coaching';
import { createMockCoachingService, createMockRecognitionService, mockCoaching, mockRecognition } from './mocks';
import { createProxyRecognitionService } from './recognition';

const nothing = { outcome: 'nothingRecognized', items: [], unresolvedFragments: [] };
const known = { known: 0, of: 28 };
const context = {
  asOf: '2026-12-23',
  units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm', energy: 'kcal', macros: 'g' },
  days: [], coverage: { weight: known, sleep: known, hrv: known, restingHeartRate: known, loggedDays: known },
  plan: { ref: 'e1', goal: 'fatLoss', ratePresetPctPerWeek: -0.5, kcalTarget: 2000, proteinFloorG: 150, weeklySessionTarget: 3, sessionsThisWeek: 1, ageYears: 35 },
  nutrition: null, food: [], training: [], planChange: null, unreadable: { sessions: 0, sets: 0 },
};
const body = (extra: object = {}) => JSON.stringify({ question: 'Why?', turns: [], context: { ...context, ...extra } });

test('recognition sends the validated request and returns the validated response', async () => {
  const send = jest.fn(async () => mockRecognition);
  await expect(createProxyRecognitionService({ send }).recognize({ mode: 'sentence', text: ' rice ' })).resolves.toEqual(mockRecognition);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    use: 'foodRecognition', path: '/v1/recognition', body: '{"mode":"sentence","text":"rice"}', maxBytes: proxyLimits.textBodyBytes, timeoutMs: 45_000,
  }));
});

const tooLarge = 'A'.repeat(Math.ceil((proxyLimits.imageBytes + 1) / 3) * 4);
test.each<[string, RecognitionRequest, string]>([
  ['an empty sentence', { mode: 'sentence', text: '  ' }, 'invalidRequest'],
  ['a photo over the limit', { mode: 'photo', imageBase64: tooLarge }, 'payloadTooLarge'],
  ['the same photo in Describe it', { mode: 'describe', text: 'and tea', original: { type: 'photo', imageBase64: tooLarge } }, 'payloadTooLarge'],
])('%s is refused before sending', async (_name, request, code) => {
  const send = jest.fn();
  await expect(createProxyRecognitionService({ send }).recognize(request)).rejects.toMatchObject({ code });
  expect(send).not.toHaveBeenCalled();
});

test('photos use the image body limit, and malformed or extra output is invalidOutput', async () => {
  const send = jest.fn<Promise<unknown>, [unknown]>(async () => nothing);
  const service = createProxyRecognitionService({ send });
  await service.recognize({ mode: 'photo', imageBase64: 'AAAA' });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: proxyLimits.imageBodyBytes }));
  send.mockResolvedValue({ ...nothing, outcome: 'recognized' });
  await expect(service.recognize({ mode: 'sentence', text: 'rice' })).rejects.toMatchObject({ code: 'invalidOutput' });
  send.mockResolvedValue({ ...mockRecognition, items: [...mockRecognition.items, ...mockRecognition.items] });
  await expect(service.recognize({ mode: 'clarification', text: 'brown', item: { name: 'rice', preparation: null, portion: mockRecognition.items[0].portion } }))
    .rejects.toMatchObject({ code: 'invalidOutput' });
});

test('coaching sends the exact body and refuses a field AI-1 never sends', async () => {
  const send = jest.fn(async () => ({ ...mockCoaching, evidenceRefs: ['e1'] }));
  const service = createProxyCoachingService({ send });
  await expect(service.ask(body())).resolves.toMatchObject({ evidenceRefs: ['e1'] });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ use: 'aiCoach', path: '/v1/coaching', body: body() }));
  for (const invalid of [body({ birthDate: '1990-01-01' }), '{', '']) await expect(service.ask(invalid)).rejects.toMatchObject({ code: 'invalidRequest' });
  expect(send).toHaveBeenCalledTimes(1);
});

test('a foreign citation fails validation, but never hides an escalation', async () => {
  const send = jest.fn(async () => ({ ...mockCoaching, evidenceRefs: ['e9'] }) as unknown);
  const service = createProxyCoachingService({ send });
  await expect(service.ask(body())).rejects.toMatchObject({ code: 'invalidOutput' });
  send.mockResolvedValue({ ...mockCoaching, evidenceRefs: ['e9'], escalation: 'chestPain' });
  await expect(service.ask(body())).resolves.toMatchObject({ escalation: 'chestPain' });
  send.mockResolvedValue({ ...mockCoaching, escalation: 'suddenWeightChange' });
  await expect(service.ask(body())).rejects.toMatchObject({ code: 'invalidOutput' });
});

test('mocks honour an aborted signal', async () => {
  const signal = AbortSignal.abort();
  await expect(createMockRecognitionService().recognize({ mode: 'sentence', text: 'rice' }, { signal })).rejects.toMatchObject({ code: 'cancelled' });
  await expect(createMockCoachingService().ask('{}', { signal })).rejects.toMatchObject({ code: 'cancelled' });
  await expect(createMockCoachingService().ask('{}')).resolves.toEqual(mockCoaching);
});
