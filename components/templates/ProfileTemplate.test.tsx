import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ProfileEditorViewModel } from '@/features/onboarding';
import { ProfileTemplate } from './ProfileTemplate';

jest.mock('expo-router/react-navigation', () => ({ useHeaderHeight: () => 0 }));
const model: ProfileEditorViewModel = {
  status: 'ready', retry: jest.fn(), busy: false, saved: false, floorNotice: null, errorText: undefined,
  sex: 'male', activityLevel: 1.5, activityOptions: [{ value: 1.3, label: 'Mostly sitting' }, { value: 1.5, label: 'On my feet part of the day' }, { value: 1.7, label: 'Physically demanding day' }],
  age: { value: '37', error: undefined, hint: 'Recorded as 35 on 8 November 2026.' }, height: { value: '180', error: undefined },
  weightText: 'Your onboarding weight of 80 kg stays on record and isn’t edited here.',
  setText: jest.fn(), blur: jest.fn(), chooseSex: jest.fn(), chooseActivity: jest.fn(), save: jest.fn(),
};
beforeEach(() => jest.clearAllMocks());

test('the four inputs are editable, weight is not, and Save calls the model', async () => {
  await render(<ProfileTemplate model={model} onEditTarget={jest.fn()} onDone={jest.fn()} />);
  await fireEvent.press(screen.getByRole('radio', { name: 'Female' }));
  expect(model.chooseSex).toHaveBeenCalledWith('female');
  await fireEvent.changeText(screen.getByLabelText('Age (years)'), '38');
  expect(model.setText).toHaveBeenCalledWith('age', '38');
  await fireEvent.changeText(screen.getByLabelText('Height (cm)'), '181');
  expect(model.setText).toHaveBeenCalledWith('heightCm', '181');
  await fireEvent.press(screen.getByRole('radio', { name: 'Mostly sitting' }));
  expect(model.chooseActivity).toHaveBeenCalledWith(1.3);
  expect(screen.queryByLabelText('Weight (kg)')).toBeNull();
  expect(screen.getByText(/onboarding weight of 80 kg stays on record/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(model.save).toHaveBeenCalledTimes(1);
});

test('a floor above the target is a calm notice with a link to the kcal target editor', async () => {
  const onEditTarget = jest.fn(), onDone = jest.fn();
  await render(<ProfileTemplate model={{ ...model, saved: true, floorNotice: { text: 'Your floor is now 1,880 kcal.', canEditTarget: true } }} onEditTarget={onEditTarget} onDone={onDone} />);
  expect(screen.getByText('Saved.')).toBeOnTheScreen();
  expect(screen.getByText('Your floor is now 1,880 kcal.').props.className).not.toMatch(/danger/);
  await fireEvent.press(screen.getByRole('button', { name: 'Edit kcal target' }));
  expect(onEditTarget).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(model.save).not.toHaveBeenCalled();
});

test('an unreadable Profile offers a retry and no Save', async () => {
  await render(<ProfileTemplate model={{ ...model, status: 'error' }} onEditTarget={jest.fn()} onDone={jest.fn()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(model.retry).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});
