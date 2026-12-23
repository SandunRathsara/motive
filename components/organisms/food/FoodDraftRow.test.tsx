import { fireEvent, render, screen } from '@testing-library/react-native';
import type { FoodDraftRowViewModel } from '@/features/food/food.types';
import { draftRow, safetyCard } from './__fixtures__/food';
import { FoodDraftRow } from './FoodDraftRow';

const handlers = () => ({ onOpen: jest.fn(), onRetry: jest.fn(), onEnable: jest.fn(), onDiscard: jest.fn(), onSafetyAction: jest.fn() });
type Case = [name: string, row: Partial<FoodDraftRowViewModel>, shown: 'Retry' | 'Enable recognition' | null];

test.each<Case>([
  ['processing', { statusText: 'Recognizing your meal…' }, null],
  ['ready', { statusText: 'Ready to review' }, null],
  ['failed', { statusText: 'Couldn’t process yet', detail: 'It took too long. It will try again by itself.', action: 'retry' }, 'Retry'],
  ['no consent', { statusText: 'Waiting for food recognition', action: 'enableRecognition' }, 'Enable recognition'],
  ['nothing recognized', { statusText: 'Couldn’t recognize this' }, null],
])('%s: the state is in words, with only its own action', async (_name, overrides, shown) => {
  const row = draftRow(overrides);
  await render(<FoodDraftRow row={row} {...handlers()} />);
  expect(screen.getByText(row.statusText)).toBeOnTheScreen();
  if (row.detail) expect(screen.getByText(row.detail)).toBeOnTheScreen();
  for (const label of ['Retry', 'Enable recognition']) {
    if (label === shown) expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
    else expect(screen.queryByRole('button', { name: label })).toBeNull();
  }
});

test('open, retry and enable each call their own handler', async () => {
  const h = handlers();
  await render(<FoodDraftRow row={draftRow({ action: 'retry' })} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Photo meal, 13:05, Ready to review' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(h.onOpen).toHaveBeenCalledTimes(1);
  expect(h.onRetry).toHaveBeenCalledTimes(1);
  await screen.rerender(<FoodDraftRow row={draftRow({ action: 'enableRecognition' })} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Enable recognition' }));
  expect(h.onEnable).toHaveBeenCalledTimes(1);
});

test('Discard is one tap with no confirmation', async () => {
  const h = handlers();
  await render(<FoodDraftRow row={draftRow()} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  expect(h.onDiscard).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/sure/i)).toBeNull();
});

test('a Warning Sign shows its card beside the saved draft, with every action', async () => {
  const h = handlers();
  await render(<FoodDraftRow row={draftRow({ safetyCard: safetyCard() })} {...h} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Get help now.');
  expect(screen.getByRole('button', { name: 'Call emergency services' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'That’s not what I meant' }));
  expect(h.onSafetyAction).toHaveBeenCalledWith('notWhatIMeant');
  expect(screen.getByTestId('food-draft-row')).toBeOnTheScreen();
});
