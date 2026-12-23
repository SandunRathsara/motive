import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { CoachAccess, CoachItemViewModel, ExplainedChangeViewModel } from '@/features/coach';
import type { ConsentViewModel } from '@/features/consent';
import { AskCoachAction } from './AskCoachAction';
import { CoachConversation, type CoachConversationProps } from './CoachConversation';

const consent: ConsentViewModel = {
  kind: 'aiCoach', status: 'notAsked', busy: false, errorText: null, grant: jest.fn(async () => true), revoke: jest.fn(async () => true),
  terms: { provider: 'Anthropic', termsVersion: '1', dataSent: 'Your question', retention: 'Thirty days', withoutIt: 'Explanations still work' },
};
const ready: CoachAccess = { state: 'ready', reasonText: null };
const change: ExplainedChangeViewModel = {
  number: 3, stateText: 'Waiting for your decision',
  explanation: { title: 'Weekly target 4 → 3 sessions', beforeText: '4', afterText: '3', why: 'You finished 2 of 4.', evidence: [], effect: 'Easier', horizon: 'Monday', howToReverse: 'Revert' },
};
const citation = (id: string, available = true) => ({ key: `session:${id}`, label: `Session ${id}`, available, citation: { kind: 'session' as const, id, label: `Session ${id}`, day: null } });
const answer: CoachItemViewModel = { kind: 'answer', id: 'a', text: 'You are on track.', insufficientData: false, citations: [citation('1'), citation('2', false), citation('3'), citation('4')] };

function props(changes: Partial<CoachConversationProps> = {}, items: readonly CoachItemViewModel[] = [], closed = false): CoachConversationProps {
  return {
    model: { status: 'ready', anchor: null, items, skippedText: null, closed, sending: false }, access: ready, noticeText: null, consent,
    onSend: jest.fn(async () => 'committed' as const), onAct: jest.fn(async () => 'done' as const), onOpenCitation: jest.fn(), onCardClosed: jest.fn(), onNewThread: jest.fn(), ...changes,
  };
}
afterEach(() => { jest.clearAllMocks(); });
const ask = async (text: string) => {
  await fireEvent.changeText(screen.getByTestId('coach-composer'), text);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
};

test('the draft clears only once the question is saved', async () => {
  const onSend = jest.fn<Promise<'committed' | 'kept'>, [string]>().mockResolvedValueOnce('kept').mockResolvedValueOnce('committed');
  await render(<CoachConversation {...props({ onSend })} />);
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await ask('How am I doing?');
  expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('How am I doing?');
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(screen.getByTestId('coach-composer')).toHaveDisplayValue(''));
});

test('without consent, sending opens the consent sheet and keeps the draft; Not now sends nothing', async () => {
  const onSend = jest.fn(async () => 'consentNeeded' as const);
  await render(<CoachConversation {...props({ onSend, access: { state: 'consentNeeded', reasonText: 'AI Coach is off.' }, overview: { status: 'ready', changes: [change] } })} />);
  expect(screen.getByText('Weekly target 4 → 3 sessions')).toBeOnTheScreen();
  await ask('How am I doing?');
  expect(screen.getByRole('header', { name: 'Turn on AI Coach?' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(consent.grant).not.toHaveBeenCalled();
  expect(screen.getByTestId('coach-composer')).toHaveDisplayValue('How am I doing?');
});

test('offline says why; with no provider there is no composer, only explanations', async () => {
  const overview = { status: 'ready' as const, changes: [] };
  await render(<CoachConversation {...props({ overview, access: { state: 'offline', reasonText: 'You’re offline.' } })} />);
  expect(screen.getAllByText('You’re offline.').length).toBeGreaterThan(0);
  await screen.rerender(<CoachConversation {...props({ overview, access: { state: 'notConfigured', reasonText: 'Not set up.' } })} />);
  expect(screen.getByText('Not set up.')).toBeOnTheScreen();
  expect(screen.getByText(/No Plan Changes to explain yet/)).toBeOnTheScreen();
  expect(screen.queryByTestId('coach-composer')).toBeNull();
});

test('three sources show, the rest behind +N, and a deleted one cannot be opened', async () => {
  const onOpenCitation = jest.fn();
  await render(<CoachConversation {...props({ onOpenCitation }, [answer])} />);
  expect(screen.queryByText('Session 4')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Show 1 more source' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Source: Session 4' }));
  expect(onOpenCitation).toHaveBeenCalledWith(expect.objectContaining({ id: '4' }));
  expect(screen.getByRole('button', { name: 'Source: Session 2, no longer available' })).toBeDisabled();
});

test('a fallback shows its reason with the deterministic explanation, and the unsent question says so', async () => {
  await render(<CoachConversation {...props({}, [
    { kind: 'question', id: 'q', text: 'Why?', statusText: 'Not sent' },
    { kind: 'fallback', id: 'f', reasonText: 'This month’s AI limit is reached.', insufficientText: null, change },
  ])} />);
  expect(screen.getByText('Not sent')).toBeOnTheScreen();
  expect(screen.getByText('This month’s AI limit is reached.')).toBeOnTheScreen();
  expect(screen.getByText('You finished 2 of 4.')).toBeOnTheScreen();
  for (const name of ['Apply', 'Revert', 'Not now']) expect(screen.queryByRole('button', { name })).toBeNull();
});

test('a closed thread ends with its card and offers only a new thread', async () => {
  const onAct = jest.fn(async () => 'closed' as const);
  const values = props({ onAct }, [{
    kind: 'escalation', id: 'c', noteText: null, card: { sign: 'chestPain', tier: 'urgent', text: 'Fixed card text', actions: [{ id: 'close', label: 'Close' }] },
  }], true);
  await render(<CoachConversation {...values} />);
  expect(screen.getByText('Fixed card text')).toBeOnTheScreen();
  expect(screen.queryByTestId('coach-composer')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'New thread' }));
  expect(values.onNewThread).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await act(async () => {});
  expect(onAct).toHaveBeenCalledWith('close', 'c');
  expect(values.onCardClosed).toHaveBeenCalledTimes(1);
});

test('an earlier thread is read-only but still reports a failed call', async () => {
  await render(<CoachConversation {...props({ noticeText: 'The call couldn’t be started.' }, [answer])} readOnly />);
  expect(screen.getByText('You are on track.')).toBeOnTheScreen();
  expect(screen.getByText('The call couldn’t be started.')).toBeOnTheScreen();
  expect(screen.queryByTestId('coach-composer')).toBeNull();
  expect(screen.queryByRole('button', { name: 'New thread' })).toBeNull();
});

test('Ask the coach asks, asks for consent first, or is disabled with a reason', async () => {
  const onAsk = jest.fn();
  await render(<AskCoachAction model={{ status: 'disabled', reasonText: 'You’re offline.' }} consent={consent} onAsk={onAsk} />);
  expect(screen.getByRole('button', { name: 'Ask the coach' })).toBeDisabled();
  expect(screen.getByText('You’re offline.')).toBeOnTheScreen();
  await screen.rerender(<AskCoachAction model={{ status: 'consent', reasonText: 'Off' }} consent={consent} onAsk={onAsk} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Ask the coach' }));
  expect(onAsk).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Agree and turn on' }));
  await waitFor(() => expect(onAsk).toHaveBeenCalledTimes(1));
  await screen.rerender(<AskCoachAction model={{ status: 'ask', reasonText: null }} consent={consent} onAsk={onAsk} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Ask the coach' }));
  expect(onAsk).toHaveBeenCalledTimes(2);
});
