import { at, setNow, today } from '../coach.test-clock';
import { AppState, type AppStateStatus } from 'react-native';
import { grantConsent, revokeConsent } from '@/features/consent';
import { isOnline } from '@/lib/native/connectivity';
import { requireRecord, type SqlExecutor } from '@/lib/persistence';
import { queryClient } from '@/lib/query/client';
import { useLastCoachingContext } from '@/store/last-coaching-context';
import { openCoachRecord, seedCoachSession } from '../coach.test-kit';
import { coachKeys } from '../hooks/query-keys';
import { coachRepository, coachService } from './coach';
import { coachingService } from './coaching';

// Everything but the network is real: the record, consent, the Warning Sign matcher and the snapshot.
jest.mock('@/lib/persistence', () => ({ ...jest.requireActual('@/lib/persistence'), requireRecord: jest.fn() }));
jest.mock('@/lib/native/connectivity', () => ({ isOnline: jest.fn(), subscribeOnline: jest.fn(() => () => {}), useOnline: jest.fn(() => true) }));
jest.mock('./coaching', () => ({ coachingService: { ask: jest.fn() } }));

const ask = jest.mocked(coachingService.ask);
const reply = { answer: 'You trained once this week.', evidenceRefs: ['e28'], insufficientData: false, escalation: null };
let db: SqlExecutor;
let changeAppState: (state: AppStateStatus) => void;
beforeEach(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { changeAppState = listener; return { remove: () => {} }; });
  setNow(at(today));
  db = await openCoachRecord(at('2026-11-01'));
  jest.mocked(requireRecord).mockReturnValue(db);
  jest.mocked(isOnline).mockResolvedValue(true);
  ask.mockReset().mockResolvedValue(reply);
  await seedCoachSession(db, 'stored-session', at('2026-12-08'));
});
afterEach(async () => {
  await coachService.shutDown();
  useLastCoachingContext.getState().clear();
  queryClient.clear();
  await db.close();
  jest.restoreAllMocks();
});
const send = (text = 'How many sessions this week?') => coachService.send({ threadId: 't', planChangeNumber: null, text });
const thread = async () => (await coachRepository.listMessages('t')).rows.map((message) => [message.kind, message.kind === 'owner' ? message.sendState : message.text]);
/** Resolves once the request is on its way, and never answers it. */
const hang = () => new Promise<void>((started) => { ask.mockImplementation(() => { started(); return new Promise(() => {}); }); });

test('a granted question is answered from the real record, and the exact body sent is the one kept', async () => {
  await grantConsent('aiCoach');
  const refreshed = jest.spyOn(queryClient, 'invalidateQueries');
  expect(await send()).toEqual({ status: 'answered' });
  expect(await thread()).toEqual([['owner', 'sent'], ['answer', reply.answer]]);
  expect(ask).toHaveBeenCalledTimes(1);
  const [body] = ask.mock.calls[0];
  expect(JSON.parse(body)).toMatchObject({ question: 'How many sessions this week?', turns: [], context: { asOf: today, plan: { sessionsThisWeek: 1 } } });
  expect(body).not.toContain('stored-session');
  expect(useLastCoachingContext.getState().sent).toEqual({ body, at: at(today) });
  expect(refreshed).toHaveBeenCalledWith({ queryKey: coachKeys.all });
  // e28 is today, mapped back on the device.
  expect((await coachRepository.listMessages('t')).rows[1]).toMatchObject({ citations: [{ kind: 'day', id: today }] });
});

test('without consent or offline nothing is read out, sent or stored', async () => {
  expect(await send()).toEqual({ status: 'blocked', reason: 'consentRequired' });
  await grantConsent('aiCoach');
  jest.mocked(isOnline).mockResolvedValue(false);
  expect(await send()).toEqual({ status: 'blocked', reason: 'offline' });
  // Consent to food recognition is not consent to the coach.
  await revokeConsent('aiCoach');
  await grantConsent('foodRecognition');
  expect(await send()).toEqual({ status: 'blocked', reason: 'consentRequired' });
  expect(ask).not.toHaveBeenCalled();
  expect(await thread()).toEqual([]);
  expect(useLastCoachingContext.getState().sent).toBeNull();
});

test('a Warning Sign shows its card without consent or a request, and stays out of the next thread’s context', async () => {
  expect(await send('I get chest pain on the stairs')).toMatchObject({ status: 'escalated', saved: true, card: { sign: 'chestPain' } });
  expect(ask).not.toHaveBeenCalled();
  expect((await thread()).map(([kind]) => kind)).toEqual(['owner', 'escalation']);
  await grantConsent('aiCoach');
  await coachService.send({ threadId: 'next', planChangeNumber: null, text: 'How was my week?' });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0]).not.toMatch(/chest/i);
});

test('"That’s not what I meant" commits its override and sends', async () => {
  await grantConsent('aiCoach');
  await send('I get chest pain on the stairs');
  const card = (await coachRepository.listMessages('t')).rows[1];
  expect(await coachService.override(card.id)).toEqual({ status: 'answered' });
  expect((await thread()).map(([kind]) => kind)).toEqual(['owner', 'escalation', 'answer']);
  expect(await db.getAll('SELECT overridden FROM escalation')).toEqual([{ overridden: 1 }]);
});

test('a Warning Sign the model raises replaces its answer with the fixed card and closes the thread', async () => {
  await grantConsent('aiCoach');
  ask.mockResolvedValue({ ...reply, escalation: 'chestPain' });
  expect(await send()).toMatchObject({ status: 'escalated', saved: true, card: { sign: 'chestPain' } });
  expect(JSON.stringify(await thread())).not.toContain(reply.answer);
  expect(await coachRepository.getThread('t')).toMatchObject({ closedByEscalation: true });
});

test('revoking consent stops the request on its way and forgets what was sent; an unrelated consent doesn’t', async () => {
  await grantConsent('aiCoach');
  const started = hang();
  const sending = send();
  await started;
  await grantConsent('foodRecognition');
  await revokeConsent('foodRecognition');
  expect(ask.mock.calls[0][1]?.signal?.aborted).toBe(false);
  await revokeConsent('aiCoach');
  expect(await sending).toEqual({ status: 'stopped' });
  expect(ask.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(useLastCoachingContext.getState().sent).toBeNull();
});

test('going to the background stops the request; a passing inactive state doesn’t', async () => {
  await grantConsent('aiCoach');
  const started = hang();
  const sending = send();
  await started;
  changeAppState('inactive');
  expect(ask.mock.calls[0][1]?.signal?.aborted).toBe(false);
  changeAppState('background');
  expect(await sending).toEqual({ status: 'stopped' });
});

test('a session that can’t be read doesn’t block the question: the request says so, and the coach never gives it as zero', async () => {
  await grantConsent('aiCoach');
  await db.run("UPDATE workout_session SET prescription_json = '{}'");
  ask.mockResolvedValue({ ...reply, answer: 'One session couldn’t be read, so this week’s count is unknown.' });
  expect(await send()).toEqual({ status: 'answered' });
  expect(JSON.parse(ask.mock.calls[0][0])).toMatchObject({ context: { plan: { sessionsThisWeek: null }, unreadable: { sessions: 1, sets: 0 } } });
  ask.mockResolvedValue({ ...reply, answer: 'You completed 0 sessions this week.' });
  expect(await send()).toEqual({ status: 'fallback' });
  expect((await coachRepository.listMessages('t')).rows.at(-1)).toMatchObject({ kind: 'fallback', reason: 'invalidAnswer' });
});

test('a plan that can’t be read sends nothing and says why', async () => {
  await grantConsent('aiCoach');
  await db.run("UPDATE plan_version SET snapshot_json = '{}'");
  expect(await send()).toEqual({ status: 'fallback' });
  expect(ask).not.toHaveBeenCalled();
  expect((await coachRepository.listMessages('t')).rows).toMatchObject([{ sendState: 'notSentFailed' }, { kind: 'fallback', reason: 'recordUnreadable' }]);
  expect(useLastCoachingContext.getState().sent).toBeNull();
});
