import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ActiveSessionViewModel } from '@/features/workouts';
import { chat, entryDock, finishedDock, readySession, sessionActions } from '@/components/organisms/__fixtures__/session';
import { ActiveSessionTemplate } from './ActiveSessionTemplate';

jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));

const noUndo = { offer: null, onUndo: jest.fn() };
const setup = (model: ActiveSessionViewModel, extra: Partial<Parameters<typeof ActiveSessionTemplate>[0]> = {}) => {
  const actions = sessionActions();
  const props = { model, actions, undo: noUndo, now: () => 1_000_000 + 754_000, onAnswer: jest.fn(), onDeleteSession: jest.fn(), ...extra };
  return { actions, props, element: <ActiveSessionTemplate {...props} /> };
};

test('the pinned header names the exercise, the set, the progress and the elapsed time', async () => {
  const { element, props } = setup(readySession());
  await render(element);
  expect(screen.getByText('Set 2 of 3')).toBeOnTheScreen();
  expect(screen.getByText('1 of 6 sets')).toBeOnTheScreen();
  expect(screen.getByRole('timer', { name: 'Elapsed time' })).toHaveProp('accessibilityValue', { text: '12 minutes 34 seconds' });
  await fireEvent.press(screen.getByRole('button', { name: 'Back Squat' }));
  expect(props.onAnswer).toHaveBeenCalledWith({ type: 'browse' });
});

test('the primary tile answers in one tap, and Finish is reachable at any time', async () => {
  const { element, props } = setup(readySession());
  await render(element);
  await fireEvent.press(screen.getByTestId('primary-tile'));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'log', templateExerciseId: 'squat', setType: 'working', loadKg: 80, reps: 9 });
  await fireEvent.press(screen.getByTestId('finish-session'));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'finish' });
});

test('rest is pinned with +30 s and Skip, and never blocks logging', async () => {
  const { element, actions, props } = setup(readySession({ rest: { deadlineMs: 1_754_000 + 90_000, durationSeconds: 90 } }));
  const { toJSON } = await render(element);
  expect(screen.getByRole('timer', { name: 'Rest' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Add 30 seconds' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Skip rest' }));
  expect(actions.addThirtySeconds).toHaveBeenCalledTimes(1);
  expect(actions.skipRest).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(toJSON())).not.toContain('"Modal"');
  await fireEvent.press(screen.getByTestId('primary-tile'));
  expect(props.onAnswer).toHaveBeenCalledTimes(1);
});

test('any touch on the chat is reported so the set timer can start during rest', async () => {
  const { element, actions } = setup(readySession());
  await render(element);
  await fireEvent(screen.getByTestId('active-session'), 'touchStart');
  expect(actions.touch).toHaveBeenCalledTimes(1);
});

test('weight and reps from the dock are logged as a new set, or saved to the set being changed', async () => {
  const { element, props } = setup(readySession({ chat: chat({ dock: entryDock() }) }));
  const view = await render(element);
  await fireEvent.press(screen.getByRole('button', { name: 'Log set' }));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'log', templateExerciseId: 'squat', setType: 'working', loadKg: 80, reps: 9 });
  await view.rerender(<ActiveSessionTemplate {...props} model={readySession({ chat: chat({ dock: entryDock({ setId: 'set-1' }) }) })} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'save', setId: 'set-1', setType: 'working', loadKg: 80, reps: 9 });
  await fireEvent.press(screen.getByRole('button', { name: 'Delete set' }));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'delete', setId: 'set-1' });
});

test('the undo toast undoes in one tap', async () => {
  const onUndo = jest.fn();
  await render(setup(readySession(), { undo: { offer: { label: 'Set logged', accessibilityLabel: 'Undo. Set logged', deadlineMs: 5_000 }, onUndo } }).element);
  await fireEvent.press(screen.getByRole('button', { name: 'Undo. Set logged' }));
  expect(onUndo).toHaveBeenCalledTimes(1);
});

test('a deload session says so in words', async () => {
  await render(setup(readySession({ deload: true })).element);
  expect(screen.getByText('Deload session')).toBeOnTheScreen();
});

test('correcting a finished session (G9) shows the thread with no timers or Finish, and offers Add a set and Done', async () => {
  const { element, props } = setup(readySession({ active: false, chat: chat({ current: null, dock: finishedDock }) }));
  await render(element);
  expect(screen.getByText('Finished session')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Set 1, 80 kilograms for 9 reps, saved' })).toBeOnTheScreen();
  expect(screen.queryByRole('timer', { name: 'Elapsed time' })).toBeNull();
  expect(screen.queryByTestId('finish-session')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Add a set' }));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'browse' });
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(props.onAnswer).toHaveBeenLastCalledWith({ type: 'done' });
});

test('delete session is one tap with no dialog; the undo toast is the safety net', async () => {
  const { element, props } = setup(readySession());
  await render(element);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete session' }));
  expect(props.onDeleteSession).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/sure|confirm/i)).toBeNull();
});

test('loading and error states are deliberate; retry is offered', async () => {
  const retry = jest.fn();
  const view = await render(setup({ status: 'loading' }).element);
  expect(screen.getByText('Loading your session…')).toBeOnTheScreen();
  expect(screen.queryByTestId('finish-session')).toBeNull();
  await view.rerender(<ActiveSessionTemplate {...setup({ status: 'error', retry }).props} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t read your session. Nothing was changed.');
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('a failed commit is reported calmly and the session stays usable', async () => {
  await render(setup(readySession(), { errorText: 'Not saved. Nothing was changed. Try again.' }).element);
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Nothing was changed. Try again.');
  expect(screen.getByTestId('primary-tile')).toBeEnabled();
});
