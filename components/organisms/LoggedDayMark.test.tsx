import { fireEvent, render, screen } from '@testing-library/react-native';
import type { LoggedDayViewModel } from '@/features/nutrition';
import { LoggedDayMark } from './LoggedDayMark';

const model: LoggedDayViewModel = {
  status: 'ready', busy: false, errorText: null, setMark: jest.fn(), retry: jest.fn(),
  content: {
    statusText: 'Probably incomplete', detail: 'Left out unless you confirm it.',
    actions: [{ mark: 'confirmedComplete', label: 'Confirm day complete' }, { mark: 'notFullyLogged', label: 'Mark not fully logged' }],
  },
};

test('each action marks the day in one tap', async () => {
  await render(<LoggedDayMark model={model} />);
  expect(screen.getByText('Probably incomplete')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm day complete' }));
  expect(model.setMark).toHaveBeenLastCalledWith('confirmedComplete');
  await fireEvent.press(screen.getByRole('button', { name: 'Mark not fully logged' }));
  expect(model.setMark).toHaveBeenLastCalledWith('notFullyLogged');
});

test('a failed save is stated and keeps the actions; saving disables them', async () => {
  const view = await render(<LoggedDayMark model={{ ...model, errorText: 'Not saved. Try again.' }} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Try again.');
  expect(screen.getByRole('button', { name: 'Confirm day complete' })).toBeEnabled();
  await view.rerender(<LoggedDayMark model={{ ...model, busy: true }} />);
  expect(screen.getByRole('button', { name: 'Confirm day complete' })).toBeDisabled();
});

test('an unreadable day offers a retry and no marking', async () => {
  await render(<LoggedDayMark model={{ ...model, status: 'error', content: null }} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try reading this day’s status again' }));
  expect(model.retry).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Mark not fully logged' })).toBeNull();
});
