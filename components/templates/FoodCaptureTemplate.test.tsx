import { fireEvent, render, screen } from '@testing-library/react-native';
import type { FoodCaptureViewModel } from '@/features/food/food.types';
import { FoodCaptureTemplate } from './FoodCaptureTemplate';

jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));

const setup = async (overrides: Partial<FoodCaptureViewModel> = {}) => {
  const actions = { takePhoto: jest.fn(), choosePhoto: jest.fn(), startDescribe: jest.fn(), backToChoose: jest.fn(), submit: jest.fn(), discard: jest.fn() };
  const model: FoodCaptureViewModel = { step: 'choose', busy: false, errorText: null, photoUri: null, ...overrides };
  await render(<FoodCaptureTemplate model={model} actions={actions} />);
  return { model, actions };
};

test('photo, library and describe are each one tap', async () => {
  const { actions } = await setup();
  await fireEvent.press(screen.getByRole('button', { name: 'Take photo' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Choose from library' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Describe' }));
  for (const handler of [actions.takePhoto, actions.choosePhoto, actions.startDescribe]) expect(handler).toHaveBeenCalledTimes(1);
});

test('describe focuses the field, points at the keyboard mic and sends only real text', async () => {
  const { actions } = await setup({ step: 'describe' });
  const input = screen.getByLabelText('What did you eat?');
  expect(input).toHaveProp('autoFocus', true);
  expect(input).toHaveProp('maxLength', 2000);
  expect(screen.getByText('Use the keyboard’s mic to dictate.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await fireEvent.changeText(input, '   ');
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await fireEvent.changeText(input, ' two eggs on toast ');
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(actions.submit).toHaveBeenCalledWith('two eggs on toast');
});

test('a photo can be sent without a caption, or discarded', async () => {
  const { actions } = await setup({ step: 'caption', photoUri: 'file:///photo.jpg' });
  expect(screen.getByLabelText('Photo of your meal')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(actions.submit).toHaveBeenCalledWith('');
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  expect(actions.discard).toHaveBeenCalledTimes(1);
});

test('a failed save keeps the typed text and shows the reason', async () => {
  const { model, actions } = await setup({ step: 'describe' });
  await fireEvent.changeText(screen.getByTestId('food-text'), 'two eggs');
  await screen.rerender(<FoodCaptureTemplate model={{ ...model, busy: true }} actions={actions} />);
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await screen.rerender(<FoodCaptureTemplate model={{ ...model, errorText: 'Not saved. Nothing was changed. Try again.' }} actions={actions} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Nothing was changed. Try again.');
  expect(screen.getByTestId('food-text')).toHaveDisplayValue('two eggs');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
});
