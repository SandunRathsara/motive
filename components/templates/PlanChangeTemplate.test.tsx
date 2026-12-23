import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { PlanChangeDetailContent } from '@/features/plan';
import { PlanChangeTemplate } from './PlanChangeTemplate';

const content: PlanChangeDetailContent = {
  number: 1, numberText: 'Plan Change #1', title: 'Deload for your next 4 sessions', beforeText: 'All working sets', afterText: 'Half the working sets',
  why: '3 of 5 exercises stalled.', evidence: [{ label: 'Back Squat', value: '2 sessions in a row below the rep range' }],
  context: [{ label: 'Sleep', value: 'Last 7 days unknown' }], effect: 'You keep the same loads.', horizon: 'It covers the next 4 sessions you start.',
  howToReverse: 'Revert it from the Plan screen.', stateText: 'Proposed on 9 Nov 2026', pending: true, revertible: false,
};
const actions = () => ({ apply: jest.fn(), notNow: jest.fn(), revert: jest.fn(), busy: false, failure: null });

test('the full explanation needs no coach, labels context as unused, and keeps Ask the coach below it', async () => {
  const handlers = actions();
  await render(<PlanChangeTemplate model={{ status: 'ready', ...content }} actions={handlers} askCoach={<Text>Ask the coach</Text>} />);
  for (const text of [content.why, content.effect, content.horizon, content.howToReverse, 'Last 7 days unknown', 'Ask the coach']) expect(screen.getByText(text)).toBeOnTheScreen();
  expect(screen.getAllByRole('header').map((node) => node.props.children)).toEqual([content.title, 'Why', 'What to expect', 'How to reverse it', 'Not used in the decision']);
  await fireEvent.press(screen.getByTestId('plan-change-apply'));
  await fireEvent.press(screen.getByTestId('plan-change-not-now'));
  expect([handlers.apply.mock.calls, handlers.notNow.mock.calls]).toEqual([[[1]], [[1]]]);
  expect(screen.queryByTestId('plan-change-revert')).toBeNull();
});

test('actions follow the state: Revert while reversible, nothing once resolved', async () => {
  const handlers = actions();
  await render(<PlanChangeTemplate model={{ status: 'ready', ...content, pending: false, revertible: true }} actions={handlers} />);
  expect(screen.queryByTestId('plan-change-apply')).toBeNull();
  await fireEvent.press(screen.getByTestId('plan-change-revert'));
  expect(handlers.revert).toHaveBeenCalledWith(1);
  await screen.rerender(<PlanChangeTemplate model={{ status: 'ready', ...content, pending: false, context: [] }} actions={handlers} />);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.queryByText('Not used in the decision')).toBeNull();
});

test('a missing change and a failed read are calm and distinct', async () => {
  const retry = jest.fn();
  await render(<PlanChangeTemplate model={{ status: 'missing' }} actions={actions()} />);
  expect(screen.getByText('This Plan Change couldn’t be found.')).toBeOnTheScreen();
  await screen.rerender(<PlanChangeTemplate model={{ status: 'error', retry }} actions={actions()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});
