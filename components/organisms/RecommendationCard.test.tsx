import { fireEvent, render, screen } from '@testing-library/react-native';
import type { RecommendationViewModel } from '@/features/plan';
import { RecommendationCard } from './RecommendationCard';

const model: RecommendationViewModel = {
  number: 3, numberText: 'Plan Change #3', title: 'Weekly target 4 → 3 sessions', beforeText: '4 sessions a week', afterText: '3 sessions a week',
  why: 'You finished fewer sessions than your target in each of the last 3 weeks.', effectText: 'It fits how often you train.',
};
const actions = () => ({ apply: jest.fn(), notNow: jest.fn(), busy: false, failure: null });

test('shows the number, before → after, why and effect, with three one-tap actions', async () => {
  const handlers = actions();
  const onWhy = jest.fn();
  await render(<RecommendationCard model={model} actions={handlers} onWhy={onWhy} />);
  for (const text of ['Plan Change #3', '4 sessions a week', '3 sessions a week', model.why, model.effectText]) expect(screen.getByText(text)).toBeOnTheScreen();
  expect(screen.getByLabelText('From 4 sessions a week to 3 sessions a week')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('plan-change-apply'));
  await fireEvent.press(screen.getByTestId('plan-change-not-now'));
  await fireEvent.press(screen.getByTestId('plan-change-why'));
  expect([handlers.apply.mock.calls, handlers.notNow.mock.calls, onWhy.mock.calls]).toEqual([[[3]], [[3]], [[3]]]);
});

test('while saving, Apply and Not now wait but Why? stays available; a failure is announced', async () => {
  await render(<RecommendationCard model={model} actions={{ ...actions(), busy: true, failure: { number: 3, text: 'Not saved. Nothing was changed. Try again.' } }} onWhy={jest.fn()} />);
  expect(screen.getByTestId('plan-change-apply')).toBeDisabled();
  expect(screen.getByTestId('plan-change-not-now')).toBeDisabled();
  expect(screen.getByTestId('plan-change-why')).toBeEnabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Nothing was changed. Try again.');
  await screen.rerender(<RecommendationCard model={{ ...model, number: 4 }} actions={{ ...actions(), failure: { number: 3, text: 'Not saved.' } }} onWhy={jest.fn()} />);
  expect(screen.queryByRole('alert')).toBeNull();
});
