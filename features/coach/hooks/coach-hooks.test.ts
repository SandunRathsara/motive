import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dial } from '@/features/safety';
import { coachRepository, coachService } from '../services/coach';
import type { CoachMessage, CoachThread } from '../coach.schemas';
import type { SendInput } from '../services/coach-service';
import { coachKeys } from './query-keys';
import { useCoachConversation } from './useCoachConversation';
import { useCoachTab } from './useCoachTab';

const mockCard = { sign: 'chestPain' as const, tier: 'urgent' as const, text: 'Fixed card', actions: [{ id: 'notWhatIMeant' as const, label: 'Not what I meant' }, { id: 'close' as const, label: 'Close' }] };
jest.mock('../services/coach', () => ({
  coachRepository: { getThread: jest.fn(), listMessages: jest.fn(), latestThread: jest.fn() }, coachService: { send: jest.fn(), override: jest.fn() },
}));
jest.mock('../services/coach-sources', () => ({ missingSessions: jest.fn(async () => ['session:gone']), missingMeals: jest.fn(async () => []) }));
jest.mock('@/features/plan', () => ({ ...jest.requireActual('@/features/plan'), usePlanChange: () => ({ status: 'ready', value: null }) }));
jest.mock('@/features/safety', () => ({ escalationCard: () => mockCard, dial: jest.fn() }));
jest.mock('./useCoachAccess', () => ({ useCoachAccess: () => ({ state: 'ready', reasonText: null }) }));

const thread = (id: string): CoachThread => ({ id, createdAt: 1, planChangeNumber: null, closedAt: null, closedByEscalation: false });
const answer: CoachMessage = {
  kind: 'answer', id: 'a', threadId: 't', position: 1, createdAt: 1, text: 'Fine.', insufficientData: false, citations: [{ kind: 'session', id: 'gone', label: 'Full Body', day: null }],
};
const clients: QueryClient[] = [];
async function setup<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always', gcTime: Infinity }, mutations: { retry: false, networkMode: 'always', gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { client, ...await renderHook(hook, { wrapper }) };
}
beforeEach(() => {
  jest.mocked(coachRepository.getThread).mockResolvedValue(thread('t'));
  jest.mocked(coachRepository.listMessages).mockResolvedValue({ rows: [answer], skippedCount: 1 });
  jest.mocked(coachRepository.latestThread).mockResolvedValue(null);
});
afterEach(() => { clients.splice(0).forEach((client) => client.clear()); jest.clearAllMocks(); });

test('shows the thread with skipped rows and deleted sources stated', async () => {
  const { result } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model).toMatchObject({
    status: 'ready', closed: false, skippedText: '1 message couldn’t be read and is not shown.', items: [{ kind: 'answer', citations: [{ available: false }] }],
  }));
});

test('sending resolves once the question is saved, while the answer is still on its way', async () => {
  let finish!: () => void;
  jest.mocked(coachService.send).mockImplementation((input: SendInput) => {
    input.onCommitted?.();
    return new Promise((resolve) => { finish = () => resolve({ status: 'answered' }); });
  });
  const { result } = await setup(() => useCoachConversation({ threadId: 't', planChangeNumber: 3 }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  await act(async () => { expect(await result.current.send('Why?')).toBe('committed'); });
  expect(coachService.send).toHaveBeenCalledWith(expect.objectContaining({ threadId: 't', planChangeNumber: 3, text: 'Why?' }));
  await waitFor(() => expect(result.current.model).toMatchObject({ sending: true }));
  await act(async () => { finish(); });
  await waitFor(() => expect(result.current.model).toMatchObject({ sending: false }));
});

test('a blocked send keeps the draft with a reason, or asks for consent', async () => {
  const { result } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  jest.mocked(coachService.send).mockResolvedValueOnce({ status: 'blocked', reason: 'offline' });
  await act(async () => { expect(await result.current.send('Why?')).toBe('kept'); });
  expect(result.current.noticeText).toMatch(/offline.*Nothing is queued/);
  jest.mocked(coachService.send).mockResolvedValueOnce({ status: 'blocked', reason: 'consentRequired' });
  await act(async () => { expect(await result.current.send('Why?')).toBe('consentNeeded'); });
  expect(result.current.noticeText).toBeNull();
});

test('a card that could not be saved is still the last item, without the override, until it is closed', async () => {
  const { result } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  jest.mocked(coachService.send).mockResolvedValueOnce({ status: 'escalated', card: mockCard, saved: false });
  await act(async () => { await result.current.send('chest pain'); });
  const { model } = result.current;
  if (model.status !== 'ready') throw new Error('not ready');
  expect(model.closed).toBe(true);
  expect(model.items.at(-1)).toMatchObject({ kind: 'escalation', card: { text: 'Fixed card', actions: [{ id: 'close' }] } });
  await act(async () => { expect(await result.current.act('close', 'held')).toBe('closed'); });
  expect(result.current.model).toMatchObject({ closed: false });
});

test('card actions: calls go through safety and a failed call says so; the override can ask for consent', async () => {
  const { result } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  jest.mocked(dial).mockRejectedValueOnce(new Error('no phone'));
  await act(async () => { await result.current.act('callEmergency', 'c'); });
  expect(dial).toHaveBeenCalledWith('emergency');
  expect(result.current.noticeText).toMatch(/Phone app/);
  jest.mocked(coachService.override).mockResolvedValueOnce({ status: 'blocked', reason: 'consentRequired' });
  await act(async () => { expect(await result.current.act('notWhatIMeant', 'c')).toBe('consentNeeded'); });
  expect(coachService.override).toHaveBeenCalledWith('c', expect.any(Function));
});

test.each([true, false])('a card (saved: %s) stays on screen when the thread can’t be read back', async (saved) => {
  const { result, client } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  jest.mocked(coachService.send).mockResolvedValueOnce({ status: 'escalated', card: mockCard, saved });
  await act(async () => { await result.current.send('chest pain'); });
  jest.mocked(coachRepository.listMessages).mockRejectedValue(new Error('unreadable'));
  await act(async () => { await client.invalidateQueries({ queryKey: coachKeys.thread('t') }); });
  await waitFor(() => expect(client.getQueryState(coachKeys.thread('t'))?.status).toBe('error'));
  // The query settles before the hook renders again.
  await waitFor(() => expect(result.current.model).toMatchObject({ status: 'ready', closed: true }));
  const { model } = result.current;
  if (model.status !== 'ready') throw new Error('card hidden');
  expect(model.items.at(-1)).toMatchObject({ kind: 'escalation', card: { text: 'Fixed card' } });
});

test('an earlier request finishing never removes an unsaved card', async () => {
  let finish!: () => void;
  jest.mocked(coachService.send).mockImplementationOnce((input: SendInput) => {
    input.onCommitted?.();
    return new Promise((resolve) => { finish = () => resolve({ status: 'blocked', reason: 'notSaved' }); });
  });
  const { result } = await setup(() => useCoachConversation({ threadId: 't' }));
  await waitFor(() => expect(result.current.model.status).toBe('ready'));
  await act(async () => { await result.current.send('Why?'); });
  jest.mocked(coachService.send).mockResolvedValueOnce({ status: 'escalated', card: mockCard, saved: false });
  await act(async () => { await result.current.send('chest pain'); });
  await act(async () => { finish(); });
  const { model } = result.current;
  if (model.status !== 'ready') throw new Error('card hidden');
  expect(model.items.at(-1)).toMatchObject({ kind: 'escalation', card: { text: 'Fixed card' } });
});

test('the tab shows the newest thread; New thread opens an empty one until something newer exists', async () => {
  jest.mocked(coachRepository.latestThread).mockResolvedValue(thread('old'));
  const { result, client } = await setup(useCoachTab);
  await waitFor(() => expect(result.current.threadId).toBe('old'));
  await act(async () => { result.current.newThread(); });
  const fresh = result.current.threadId;
  expect(fresh).not.toBe('old');
  jest.mocked(coachRepository.latestThread).mockResolvedValue(thread('from-plan-change'));
  await act(async () => { await client.invalidateQueries({ queryKey: coachKeys.latest }); });
  await waitFor(() => expect(result.current.threadId).toBe('from-plan-change'));
});
