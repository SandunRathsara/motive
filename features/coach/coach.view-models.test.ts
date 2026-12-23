import type { EscalationCardViewModel } from '@/features/safety';
import { assembled, planChange } from './__fixtures__/snapshot';
import { buildFallback, fallbackReasonText } from './coach.fallback';
import { citationHref } from './coach.routes';
import { fallbackReasons, type CoachMessage, type CoachThread } from './coach.schemas';
import { buildItems, dayRows, recentChanges, sentContext, threadRow } from './coach.view-models';
import { askCoach, coachAccess } from './hooks/useCoachAccess';

jest.mock('@/features/consent', () => ({ useConsent: jest.fn() }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '1' }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));

const card: EscalationCardViewModel = {
  sign: 'chestPain', tier: 'urgent', text: 'Fixed card', actions: [{ id: 'callEmergency', label: 'Call' }, { id: 'notWhatIMeant', label: 'Not what I meant' }, { id: 'close', label: 'Close' }],
};
const thread: CoachThread = { id: 't', createdAt: 0, planChangeNumber: null, closedAt: 1, closedByEscalation: true };
const base = { threadId: 't', createdAt: 0 };
const matched: CoachMessage[] = [
  { ...base, kind: 'owner', id: 'q', position: 1, text: 'chest pain', sendState: 'notSentMatched' },
  { ...base, kind: 'escalation', id: 'c', position: 2, text: 'Fixed card', sign: 'chestPain', source: 'chatMatcher', escalationId: 'e', overridden: false },
];
const items = (changes: Partial<Parameters<typeof buildItems>[0]> = {}) => buildItems({
  thread, messages: matched, anchor: null, access: { state: 'ready', reasonText: null }, sending: false, readOnly: false, missingSources: new Set(), cardFor: () => card, ...changes,
});
const actionIds = (changes?: Parameters<typeof items>[0]) => {
  const item = items(changes).at(-1);
  return item?.kind === 'escalation' ? item.card.actions.map(({ id }) => id) : [];
};

test('every fallback has a reason, and a Plan Change thread falls back to its deterministic explanation', () => {
  for (const reason of fallbackReasons) {
    expect(fallbackReasonText[reason].length).toBeGreaterThan(10);
    expect(buildFallback(reason, planChange)).toMatchObject({ kind: 'explanation', change: planChange });
    expect(buildFallback(reason, null)).toMatchObject({ kind: 'insufficientData', reasonText: fallbackReasonText[reason] });
  }
});

test('the override is offered online, with or without consent, and calls stay available everywhere', () => {
  expect(items()[0]).toMatchObject({ statusText: 'Not sent' });
  expect(actionIds()).toEqual(['callEmergency', 'notWhatIMeant', 'close']);
  expect(actionIds({ access: { state: 'consentNeeded', reasonText: 'Off' } })).toContain('notWhatIMeant');
  expect(actionIds({ access: { state: 'offline', reasonText: 'Offline' } })).toEqual(['callEmergency', 'close']);
  expect(actionIds({ readOnly: true })).toEqual(['callEmergency']);
  expect(actionIds({ messages: [matched[0], { ...matched[1], overridden: true } as CoachMessage] })).toEqual(['callEmergency']);
});

test('a deleted source marks only its own chip, and an interrupted question never claims to be sending', () => {
  const messages: CoachMessage[] = [
    { ...base, kind: 'owner', id: 'q', position: 1, text: 'Why?', sendState: 'sending' },
    { ...base, kind: 'answer', id: 'a', position: 2, text: 'Because.', insufficientData: false, citations: [
      { kind: 'session', id: 'gone', label: 'Full Body', day: null }, { kind: 'plan', id: '2', label: 'Plan v2', day: null },
    ] },
  ];
  expect(items({ messages, missingSources: new Set(['session:gone']) })).toMatchObject([
    { statusText: 'No answer arrived' }, { citations: [{ available: false }, { available: true }] },
  ]);
  expect(items({ messages, sending: true })[0]).toMatchObject({ statusText: 'Sending…' });
  const newer: CoachMessage = { ...base, kind: 'owner', id: 'q2', position: 9, text: 'And now?', sendState: 'sending' };
  expect(items({ messages: [...messages, newer], sending: true })[0]).not.toMatchObject({ statusText: 'Sending…' });
});

test('the pending Plan Change comes first, then the newest', () => {
  const at = (number: number, state: 'proposed' | 'applied') => ({ ...planChange, change: { ...planChange.change, number, state } });
  expect(recentChanges([at(5, 'applied'), at(3, 'proposed'), at(4, 'applied'), at(2, 'applied'), at(1, 'applied')]).map(({ number }) => number)).toEqual([3, 5, 4, 2]);
});

test('What the coach can see reads the exact body and never shows an unknown as 0', () => {
  const { body, request } = assembled({ planChange }, 'Why is my target lower?');
  const model = sentContext(body, 'Sent now');
  expect(model?.exactText).toBe(body);
  expect(model?.sections.map(({ title }) => title)).toEqual([
    'Your question', 'Plan Change #3', 'Your plan', 'Nutrition', 'How much is known', 'Daily figures', 'Food from the last 7 days', 'Sets from the last 7 days',
  ]);
  expect(model?.sections[0].rows[0].value).toBe('Why is my target lower?');
  expect(dayRows(request.context.days.at(-1)!)).toEqual(expect.arrayContaining([
    { label: 'Sleep', value: 'unknown' }, { label: 'Energy', value: '≥ 1,640 kcal', note: '2 items unknown' }, { label: 'Carbs', value: 'unknown', note: '2 items unknown' },
  ]));
  expect(sentContext('{"broken":true}', '')).toBeNull();
});

test('What the coach can see says what couldn’t be read, and shows its figures as unknown', () => {
  const day = '2026-12-09';
  const { body } = assembled({ unreadableSessionDays: [day], unreadableSetDays: [day, day], sessionsThisWeek: null });
  const rows = (title: string, sent = body) => sentContext(sent, '')?.sections.find((section) => section.title === title)?.rows;
  expect(rows('How much is known')).toEqual(expect.arrayContaining([
    { label: 'Sessions that couldn’t be read', value: '1 in the last 28 days' }, { label: 'Sets that couldn’t be read', value: '2 in the last 7 days' },
  ]));
  expect(rows('Your plan')).toContainEqual({ label: 'Sessions this week', value: 'unknown' });
  expect(rows('Daily figures')?.[1].value).toContain('Completed sessions unknown (a session couldn’t be read)');
  expect(rows('Daily figures')?.[0].value).toContain('Completed sessions 0');
  expect(rows('How much is known', assembled().body)?.some(({ label }) => label.includes('couldn’t'))).toBe(false);
});

test('access says why nothing can be sent, and Ask the coach follows it', () => {
  const access = (changes: Partial<Parameters<typeof coachAccess>[0]>) => coachAccess({ configured: true, status: 'granted', online: true, ...changes });
  expect(access({}).state).toBe('ready');
  expect(access({ configured: false, online: false }).state).toBe('notConfigured');
  expect(access({ online: false, status: 'notAsked' }).state).toBe('offline');
  for (const status of ['notAsked', 'revoked', 'termsChanged'] as const) expect(access({ status }).state).toBe('consentNeeded');
  expect(askCoach(access({}), 3)).toEqual({ status: 'ask', reasonText: null });
  expect(askCoach(access({ status: 'revoked' }), 3).status).toBe('consent');
  expect(askCoach(access({ online: false }), 3)).toMatchObject({ status: 'disabled', reasonText: expect.stringContaining('offline') });
});

test('chips open a session or the cited record; long first questions are shortened in the list', () => {
  expect(citationHref({ kind: 'session', id: 's1', day: null })).toEqual({ pathname: '/session/[id]/summary', params: { id: 's1' } });
  expect(citationHref({ kind: 'meal', id: 'm1', day: '2026-12-10' })).toEqual({ pathname: '/coach/source', params: { kind: 'meal', id: 'm1', day: '2026-12-10' } });
  const row = { id: 't', createdAt: 0, planChangeNumber: null, closedByEscalation: true, firstQuestion: 'x'.repeat(200) };
  expect(threadRow(row).title).toHaveLength(81);
  expect(threadRow(row).detail).toContain('Ended with a safety card');
  expect(threadRow({ ...row, planChangeNumber: 3 }).title).toBe('Plan Change #3');
});
