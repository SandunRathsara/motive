import { fireEvent, render, screen } from '@testing-library/react-native';
import type { NutritionStatusViewModel } from '@/features/nutrition';
import { TodayNutritionStatus } from './TodayNutritionStatus';

const model: NutritionStatusViewModel = { underFloorText: null, rateOfGain: null, estimateReviewed: false, failed: false, retry: jest.fn() };
const onOpenReviews = jest.fn();

test('nothing to say renders nothing', async () => {
  await render(<TodayNutritionStatus onOpenReviews={onOpenReviews} model={model} />);
  expect(screen.toJSON()).toBeNull();
});

test('the Under-Floor notice is calm text, not an alert, beside the rate of gain', async () => {
  await render(<TodayNutritionStatus onOpenReviews={onOpenReviews} model={{ ...model, underFloorText: 'Your intake has averaged below your floor.', rateOfGain: { text: 'Rate of gain: gaining faster than planned', detail: '+0.70% per week' } }} />);
  expect(screen.getByText('Your intake has averaged below your floor.')).toBeOnTheScreen();
  expect(screen.queryByRole('alert')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Rate of gain: gaining faster than planned. +0.70% per week' }));
  expect(onOpenReviews).toHaveBeenCalledTimes(1);
});

test('a failed read says so and can be retried', async () => {
  await render(<TodayNutritionStatus onOpenReviews={onOpenReviews} model={{ ...model, failed: true }} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try reading your nutrition status again' }));
  expect(model.retry).toHaveBeenCalled();
});
