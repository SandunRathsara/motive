import { fireEvent, render, screen } from '@testing-library/react-native';
import type { TodayIntakeViewModel } from '@/features/food/food.types';
import { intake } from './food/__fixtures__/food';
import { TodayIntake } from './TodayIntake';

const handlers = () => ({ onOpenKcal: jest.fn(), onOpenFuel: jest.fn(), onOpenDay: jest.fn(), onAddFood: jest.fn() });
const ready = (overrides: Partial<Extract<TodayIntakeViewModel, { status: 'ready' }>> = {}): TodayIntakeViewModel => ({
  status: 'ready', empty: false, intake: intake(), reviewText: null, todayPendingText: null, yesterdayText: 'Yesterday: 2,140 kcal · 132 g protein', yesterdayDay: '2026-11-08', ...overrides,
});

test('protein and kcal are both buttons that say value and target in words', async () => {
  const h = handlers();
  await render(<TodayIntake model={ready()} {...h} />);
  const protein = screen.getByRole('button', { name: 'Protein' });
  expect(protein).toHaveProp('accessibilityValue', { text: '86 g of 144 g floor · 58 g to go' });
  await fireEvent.press(protein);
  expect(h.onOpenFuel).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('intake-kcal'));
  expect(h.onOpenKcal).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('intake-macros'));
  expect(h.onOpenFuel).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Log food' })).toBeNull();
});

test('a partial total stays partial on screen and is spoken as a lower bound', async () => {
  await render(<TodayIntake model={ready({ intake: intake({ proteinText: '≥ 42 g', kcalText: '—', unknownText: '1 item unknown' }) })} {...handlers()} />);
  expect(screen.getByText('≥ 42 g')).toBeOnTheScreen();
  expect(screen.getByText('—')).toBeOnTheScreen();
  expect(screen.getByText('1 item unknown')).toBeOnTheScreen();
  expect(screen.getByTestId('intake-protein')).toHaveProp('accessibilityValue', { text: 'at least 42 g of 144 g floor · 58 g to go' });
  expect(screen.getByTestId('intake-kcal')).toHaveProp('accessibilityValue', { text: 'unknown of 2,250 kcal · 1,010 kcal left' });
});

test('over target reads as a plain difference, not as an error', async () => {
  await render(<TodayIntake model={ready({ intake: intake({ kcalDetail: 'of 2,250 kcal · 120 kcal over', kcalProgress: 1 }) })} {...handlers()} />);
  expect(screen.getByText('of 2,250 kcal · 120 kcal over')).toBeOnTheScreen();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('pending meals flag today and open Fuel', async () => {
  const h = handlers();
  await render(<TodayIntake model={ready({ reviewText: '2 meals to review', todayPendingText: 'Today is pending review, so these totals aren’t complete.' })} {...h} />);
  expect(screen.getByText('Today is pending review, so these totals aren’t complete.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: '2 meals to review' }));
  expect(h.onOpenFuel).toHaveBeenCalledTimes(1);
});

test('an empty new day shows yesterday and one log-food action instead of zeros', async () => {
  const h = handlers();
  await render(<TodayIntake model={ready({ empty: true })} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Yesterday: 2,140 kcal · 132 g protein' }));
  expect(h.onOpenDay).toHaveBeenCalledWith('2026-11-08');
  expect(screen.queryByTestId('intake-kcal')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Log food' }));
  expect(h.onAddFood).toHaveBeenCalledTimes(1);
});

test('loading and error states', async () => {
  const retry = jest.fn();
  await render(<TodayIntake model={{ status: 'loading' }} {...handlers()} />);
  expect(screen.getByText('Loading your food…')).toBeOnTheScreen();
  await screen.rerender(<TodayIntake model={{ status: 'error', retry }} {...handlers()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});
