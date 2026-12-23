import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RestLine } from './RestLine';

let clock = 1_000_000;
beforeEach(() => { clock = 1_000_000; jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });
const props = () => ({ text: 'Rest for 90 s.', overText: 'Rest is over.', now: () => clock, onAddThirty: jest.fn(), onSkip: jest.fn() });

test('offers +30 s and Skip while resting, and only says so once it is over', async () => {
  const p = props();
  await render(<RestLine {...p} deadlineMs={clock + 5_000} />);
  expect(screen.getByText('Rest for 90 s.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Add 30 seconds to this rest' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Skip this rest' }));
  expect(p.onAddThirty).toHaveBeenCalledTimes(1);
  expect(p.onSkip).toHaveBeenCalledTimes(1);
  await act(async () => { clock += 5_000; jest.advanceTimersByTime(5_000); });
  expect(screen.getByText('Rest is over.')).toBeOnTheScreen();
  expect(screen.queryByRole('button')).toBeNull();
});

test('its touches do not count as the first touch of the next set (D1)', async () => {
  await render(<RestLine {...props()} deadlineMs={clock + 5_000} />);
  const stopPropagation = jest.fn();
  await fireEvent(screen.getByTestId('rest-line'), 'touchStart', { stopPropagation });
  expect(stopPropagation).toHaveBeenCalledTimes(1);
});
