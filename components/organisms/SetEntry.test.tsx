import { fireEvent, render, screen } from '@testing-library/react-native';
import { SetEntry } from './SetEntry';
import { back, form } from './__fixtures__/session';

const handlers = () => ({ tiles: [back], onSave: jest.fn(), onDelete: jest.fn(), onTile: jest.fn() });

test('weight and reps are stepped together and committed once', async () => {
  const h = handlers();
  await render(<SetEntry form={form()} {...h} />);
  expect(screen.getByRole('header', { name: 'Back Squat · Set 2' })).toBeOnTheScreen();
  expect(screen.getByRole('adjustable', { name: 'Weight' })).toHaveProp('accessibilityValue', { text: '80 kilograms' });
  await fireEvent.press(screen.getByRole('button', { name: 'Increase weight by 2.5 kilograms' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Increase weight by 2.5 kilograms' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Decrease reps by 1 rep' }));
  expect(h.onSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Log set' }));
  expect(h.onSave).toHaveBeenCalledTimes(1);
  expect(h.onSave).toHaveBeenCalledWith({ loadKg: 85, reps: 8, type: 'working' });
  expect(screen.queryByRole('button', { name: 'Delete set' })).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
});

test('a committed set can be saved, retyped or deleted in one tap, with no confirmation', async () => {
  const h = handlers();
  await render(<SetEntry form={form({ setId: 'set-2' })} {...h} />);
  await fireEvent.press(screen.getByRole('radio', { name: 'Warmup' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.onSave).toHaveBeenCalledWith({ loadKg: 80, reps: 9, type: 'warmup' });
  await fireEvent.press(screen.getByRole('button', { name: 'Delete set' }));
  expect(h.onDelete).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/sure|confirm/i)).toBeNull();
});

test('a first session needs a weight before it can be logged', async () => {
  const h = handlers();
  await render(<SetEntry form={form({ loadKg: null, reps: 6 })} {...h} />);
  expect(screen.getByRole('button', { name: 'Log set' })).toBeDisabled();
  expect(screen.getByText('Set a weight first')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Increase weight by 2.5 kilograms' }));
  expect(screen.getByRole('button', { name: 'Log set' })).toBeEnabled();
});

test('bodyweight takes reps only', async () => {
  const h = handlers();
  await render(<SetEntry form={form({ bodyweight: true, loadKg: null, reps: 12 })} {...h} />);
  expect(screen.queryByRole('adjustable', { name: 'Weight' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Log set' }));
  expect(h.onSave).toHaveBeenCalledWith({ loadKg: null, reps: 12, type: 'working' });
});

test('tapping the weight opens the keypad for that field alone; an invalid number is refused', async () => {
  const h = handlers();
  await render(<SetEntry form={form()} {...h} />);
  await fireEvent.press(screen.getByRole('adjustable', { name: 'Weight' }));
  const input = screen.getByLabelText('Weight in kilograms');
  expect(input).toHaveProp('keyboardType', 'decimal-pad');
  // Typed text can't be left behind: logging waits until the number is accepted.
  expect(screen.queryByRole('button', { name: 'Log set' })).toBeNull();
  await fireEvent.changeText(input, 'abc');
  await fireEvent.press(screen.getByRole('button', { name: 'Use this weight' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a weight of 0 kg or more.');
  await fireEvent.changeText(input, '102,5');
  await fireEvent(input, 'submitEditing');
  await fireEvent.press(screen.getByRole('button', { name: 'Log set' }));
  expect(h.onSave).toHaveBeenCalledWith({ loadKg: 102.5, reps: 9, type: 'working' });
});

test('typed reps are whole numbers of at least 1', async () => {
  await render(<SetEntry form={form()} {...handlers()} />);
  await fireEvent.press(screen.getByRole('adjustable', { name: 'Reps' }));
  const input = screen.getByLabelText('Number of reps');
  expect(input).toHaveProp('keyboardType', 'number-pad');
  await fireEvent.changeText(input, '0');
  await fireEvent(input, 'submitEditing');
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of reps, 1 or more.');
  await fireEvent.changeText(input, '12');
  await fireEvent(input, 'submitEditing');
  expect(screen.getByRole('adjustable', { name: 'Reps' })).toHaveProp('accessibilityValue', { text: '12 reps' });
});

test('typing can be cancelled, which keeps the value as it was', async () => {
  await render(<SetEntry form={form()} {...handlers()} />);
  await fireEvent.press(screen.getByRole('adjustable', { name: 'Weight' }));
  await fireEvent.changeText(screen.getByLabelText('Weight in kilograms'), '');
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel typing' }));
  expect(screen.getByRole('adjustable', { name: 'Weight' })).toHaveProp('accessibilityValue', { text: '80 kilograms' });
});

test('Back leaves without saving, and while saving nothing can be tapped', async () => {
  const h = handlers();
  await render(<SetEntry form={form()} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(h.onTile).toHaveBeenCalledWith(back);
  expect(h.onSave).not.toHaveBeenCalled();
  await screen.rerender(<SetEntry form={form()} busy {...h} />);
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
});
