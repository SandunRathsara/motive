import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { FuelDayContent, FuelDayViewModel } from '@/features/food/food.types';
import { draftRow, entryRow, intake, safetyCard } from '@/components/organisms/food/__fixtures__/food';
import { FuelDayTemplate } from './FuelDayTemplate';

const ready = (overrides: Partial<FuelDayContent> = {}): FuelDayViewModel => ({
  status: 'ready', day: '2026-12-08', title: 'Today', isToday: true, previousDay: '2026-12-07', nextDay: null,
  intake: intake(), pendingText: null, drafts: [], sections: [], skippedText: null, ...overrides,
});
const props = () => ({
  errorText: null, onOpenDay: jest.fn(), onOpenKcal: jest.fn(), onAddFood: jest.fn(), onOpenDraft: jest.fn(), onOpenEntry: jest.fn(),
  onRetry: jest.fn(), onEnable: jest.fn(), onDiscard: jest.fn(), onDraftSafety: jest.fn(), onEntrySafety: jest.fn(),
});

test('pending drafts come before the entries of each Meal Slot, and rows act on their own meal', async () => {
  const p = props();
  await render(<FuelDayTemplate {...p} model={ready({
    pendingText: '1 meal to review. It isn’t counted yet.', drafts: [draftRow({ action: 'retry' })],
    sections: [{ slot: 'breakfast', title: 'Breakfast', kcalText: '620 kcal', entries: [entryRow()] }],
  })} />);
  expect(screen.getAllByRole('header').map((header) => header.props.children)).toEqual(['Fuel', 'To review', 'Breakfast']);
  expect(screen.getByText('1 meal to review. It isn’t counted yet.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('food-draft-row'));
  expect(p.onOpenDraft).toHaveBeenCalledWith('draft-1');
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(p.onRetry).toHaveBeenCalledWith('draft-1');
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  expect(p.onDiscard).toHaveBeenCalledWith('draft-1');
  await fireEvent.press(screen.getByRole('button', { name: 'Rice, Chicken, 08:10, 620 kcal, protein 41 g' }));
  expect(p.onOpenEntry).toHaveBeenCalledWith('entry-1');
});

test('an empty day says so and Add food is always there', async () => {
  const p = props();
  await render(<FuelDayTemplate {...p} model={ready()} />);
  expect(screen.getByText('Nothing logged yet today.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('fuel-add-food'));
  expect(p.onAddFood).toHaveBeenCalledTimes(1);
  await screen.rerender(<FuelDayTemplate {...p} model={ready({ isToday: false, title: 'Yesterday' })} />);
  expect(screen.getByText('Nothing logged on this day.')).toBeOnTheScreen();
});

test('days step back and forward, but never past today', async () => {
  const p = props();
  await render(<FuelDayTemplate {...p} model={ready()} />);
  expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
  expect(p.onOpenDay).toHaveBeenLastCalledWith('2026-12-07');
  await screen.rerender(<FuelDayTemplate {...p} model={ready({ day: '2026-12-07', isToday: false, title: 'Yesterday', nextDay: '2026-12-08' })} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
  expect(p.onOpenDay).toHaveBeenLastCalledWith('2026-12-08');
});

test('the day header carries the Logged Day region; the kcal number opens its details', async () => {
  const p = props();
  await render(<FuelDayTemplate {...p} model={ready()} dayStatus={<Text>Logged Day</Text>} />);
  expect(screen.getByText('Logged Day')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('intake-kcal'));
  expect(p.onOpenKcal).toHaveBeenCalledTimes(1);
});

test('safety actions name the draft or the entry they belong to', async () => {
  const p = props();
  await render(<FuelDayTemplate {...p} model={ready({ drafts: [draftRow({ safetyCard: safetyCard() })] })} />);
  await fireEvent.press(screen.getByTestId('food-safety-notWhatIMeant'));
  expect(p.onDraftSafety).toHaveBeenCalledWith('draft-1', 'notWhatIMeant');
  await screen.rerender(<FuelDayTemplate {...p} model={ready({
    sections: [{ slot: 'breakfast', title: 'Breakfast', kcalText: '620 kcal', entries: [entryRow({ safetyCard: safetyCard() })] }],
  })} />);
  await fireEvent.press(screen.getByTestId('food-safety-callEmergency'));
  expect(p.onEntrySafety).toHaveBeenCalledWith('entry-1', 'callEmergency');
});

test('loading, read error, skipped rows and a failed action', async () => {
  const p = props();
  const retry = jest.fn();
  await render(<FuelDayTemplate {...p} model={{ status: 'loading' }} />);
  expect(screen.getByText('Loading your food…')).toBeOnTheScreen();
  await screen.rerender(<FuelDayTemplate {...p} model={{ status: 'error', retry }} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  await screen.rerender(<FuelDayTemplate {...p} errorText="Not saved. Nothing was changed. Try again." model={ready({ skippedText: '1 row couldn’t be read and was skipped.' })} />);
  expect(screen.getByText('1 row couldn’t be read and was skipped.')).toBeOnTheScreen();
  expect(screen.getByText('Not saved. Nothing was changed. Try again.')).toBeOnTheScreen();
});
