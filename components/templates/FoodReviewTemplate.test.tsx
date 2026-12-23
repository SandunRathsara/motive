import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { FoodProgressViewModel, FoodReviewContent } from '@/features/food/food.types';
import { progress, review, reviewActions, safetyCard } from '@/components/organisms/food/__fixtures__/food';
import { FoodReviewTemplate } from './FoodReviewTemplate';

const setup = async (overrides: Partial<FoodReviewContent> = {}, props: { confirming?: boolean; errorText?: string } = {}) => {
  const actions = reviewActions();
  const h = { onConfirm: jest.fn(), onDone: jest.fn(), onDiscard: jest.fn(), onDelete: jest.fn(), onEnableRecognition: jest.fn(), onAboutAi: jest.fn() };
  await render(<FoodReviewTemplate model={{ status: 'ready', ...review(overrides) }} actions={actions}
    confirming={props.confirming ?? false} errorText={props.errorText ?? null} {...h} />);
  return { actions, ...h };
};
const inProgress = (overrides: Partial<FoodProgressViewModel>) => ({ progress: progress(overrides), confirm: null, items: [], canEditText: true });

test('a ready draft shows its items and totals, and confirms in one tap', async () => {
  const { onConfirm } = await setup();
  expect(screen.getByTestId('food-item')).toBeOnTheScreen();
  expect(screen.getByTestId('food-totals')).toHaveTextContent('455 kcal · protein 9 g');
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('recognized items carry the AI label, on a draft and on a confirmed entry, but not before there are any (COACH-4)', async () => {
  const { onAboutAi } = await setup();
  await fireEvent.press(screen.getByRole('button', { name: 'AI, uses your data' }));
  expect(onAboutAi).toHaveBeenCalledTimes(1);
  await screen.unmount();
  await setup({ owner: { kind: 'entry', id: 'entry-1' }, title: 'Edit entry', confirm: null });
  expect(screen.getByRole('button', { name: 'AI, uses your data' })).toBeOnTheScreen();
  await screen.unmount();
  await setup(inProgress({}));
  expect(screen.queryByRole('button', { name: 'AI, uses your data' })).toBeNull();
});

test('partial totals say how many items are unknown', async () => {
  await setup({ totals: { kcalText: '≥ 455 kcal', proteinText: '≥ 42 g', carbsText: '—', fatText: '—', unknownText: '1 item unknown' } });
  expect(screen.getByTestId('food-totals')).toHaveTextContent('≥ 455 kcal · protein ≥ 42 g · 1 item unknown');
});

test('nothing reads as saved while confirming, and a failure is shown beside Confirm', async () => {
  await setup({}, { confirming: true });
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
  expect(screen.queryByText(/saved/i)).toBeNull();
  await setup({}, { errorText: 'Not saved. Nothing was changed. Try again.' });
  expect(screen.getByText('Not saved. Nothing was changed. Try again.')).toBeOnTheScreen();
});

test('fragments are clarified or dropped, and Confirm says what it leaves out', async () => {
  const { actions } = await setup({
    fragments: [{ id: 'f1', text: 'the usual', busy: false, errorText: null }], confirm: { label: 'Confirm without 1 item', enabled: true, hint: null },
  });
  expect(screen.getByRole('button', { name: 'Confirm without 1 item' })).toBeEnabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Clarify the usual' }));
  await fireEvent.changeText(screen.getByTestId('food-fragment-text'), 'oat porridge');
  await fireEvent.press(screen.getByTestId('food-fragment-text-send'));
  expect(actions.clarifyFragment).toHaveBeenCalledWith('f1', 'oat porridge');
  await fireEvent.press(screen.getByRole('button', { name: 'Drop the usual' }));
  expect(actions.dropFragment).toHaveBeenCalledWith('f1');
});

test('zero items cannot be confirmed, and the hint says why', async () => {
  await setup({ items: [], confirm: { label: 'Confirm', enabled: false, hint: 'Add an item first.' } });
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  expect(screen.getByText('Add an item first.')).toBeOnTheScreen();
});

test('an item is added by sentence', async () => {
  const { actions } = await setup();
  await fireEvent.changeText(screen.getByLabelText('Add something that’s missing'), 'a glass of milk');
  await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
  expect(actions.addItem).toHaveBeenCalledWith('a glass of milk');
  await waitFor(() => expect(screen.getByTestId('food-add-item')).toHaveDisplayValue(''));
});

test('the meal time is one line until Change opens slot, day and time', async () => {
  const { actions } = await setup();
  expect(screen.getByText('Lunch · Tue 8 Dec · 13:05')).toBeOnTheScreen();
  expect(screen.queryByTestId('meal-time-text')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Change meal time' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Dinner' }));
  expect(actions.setSlot).toHaveBeenCalledWith('dinner');
  expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
  expect(actions.shiftDay).toHaveBeenCalledWith(-1);
  await fireEvent.changeText(screen.getByLabelText('Meal time'), '12:30');
  await fireEvent.press(screen.getByRole('button', { name: 'Set time' }));
  expect(actions.setTime).toHaveBeenCalledWith('12:30');
});

test('a draft in progress can be left; it has no Confirm and shows no totals', async () => {
  const { onDone } = await setup(inProgress({}));
  expect(screen.getByRole('header', { name: 'Recognizing your meal…' })).toBeOnTheScreen();
  expect(screen.queryByTestId('food-confirm')).toBeNull();
  expect(screen.queryByTestId('food-totals')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('the sentence can be edited while in progress; the editor closes once the edit is stored', async () => {
  const { actions } = await setup(inProgress({}));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit sentence' }));
  expect(screen.getByTestId('food-edit-text')).toHaveDisplayValue('a bowl of rice');
  await fireEvent.changeText(screen.getByTestId('food-edit-text'), 'two bowls of rice');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(actions.editText).toHaveBeenCalledWith('two bowls of rice');
  await waitFor(() => expect(screen.queryByTestId('food-edit-text')).toBeNull());
});

test('text being edited survives recognition finishing, and can still be saved', async () => {
  const { actions, ...h } = await setup(inProgress({}));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit sentence' }));
  await fireEvent.changeText(screen.getByTestId('food-edit-text'), 'two bowls of rice');
  await screen.rerender(<FoodReviewTemplate model={{ status: 'ready', ...review() }} actions={actions} confirming={false} errorText={null} {...h} />);
  expect(screen.getByTestId('food-item')).toBeOnTheScreen();
  expect(screen.getByTestId('food-edit-text')).toHaveDisplayValue('two bowls of rice');
  expect(screen.getByText(/replaces any items found/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(actions.editText).toHaveBeenCalledWith('two bowls of rice');
  await waitFor(() => expect(screen.queryByTestId('food-edit-text')).toBeNull());
  expect(screen.queryByTestId('food-edit')).toBeNull();
});

test('a technical failure offers Retry; missing consent offers Enable recognition instead', async () => {
  const failed = await setup(inProgress({ kind: 'failed', title: 'Couldn’t process yet', detail: 'It took too long.', action: 'retry' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(failed.actions.retry).toHaveBeenCalledTimes(1);
  await screen.unmount();
  const blocked = await setup(inProgress({ kind: 'consent', title: 'Waiting for food recognition', action: 'enableRecognition' }));
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Enable recognition' }));
  expect(blocked.onEnableRecognition).toHaveBeenCalledTimes(1);
});

test('nothing recognized offers Describe it or Discard', async () => {
  const { actions, onDiscard } = await setup({
    ...inProgress({ kind: 'nothingRecognized', title: 'Couldn’t recognize this', detail: 'Describe it in a sentence, or discard it.', action: 'describe' }), canEditText: false,
  });
  await fireEvent.changeText(screen.getByLabelText('Describe it'), 'lentil soup');
  await fireEvent.press(screen.getByTestId('food-describe-it-send'));
  expect(actions.describe).toHaveBeenCalledWith('lentil soup');
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  expect(onDiscard).toHaveBeenCalledTimes(1);
});

test('a confirmed entry has Done and a one-tap Delete entry, and no Confirm', async () => {
  const { onDone, onDelete } = await setup({ owner: { kind: 'entry', id: 'entry-1' }, title: 'Edit entry', confirm: null });
  expect(screen.queryByTestId('food-confirm')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete entry' }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onDelete).toHaveBeenCalledTimes(1);
});

test('the Escalation Card shows with the saved draft still there', async () => {
  const { actions } = await setup({ safetyCard: safetyCard() });
  expect(screen.getByRole('alert')).toHaveTextContent('Get help now.');
  expect(screen.getByTestId('food-item')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Call emergency services' }));
  expect(actions.safetyAction).toHaveBeenCalledWith('callEmergency');
});

test('loading and a read error', async () => {
  const retry = jest.fn();
  const h = { actions: reviewActions(), confirming: false, errorText: null, onConfirm: jest.fn(), onDone: jest.fn(), onDiscard: jest.fn(), onDelete: jest.fn(), onEnableRecognition: jest.fn(), onAboutAi: jest.fn() };
  await render(<FoodReviewTemplate model={{ status: 'loading' }} {...h} />);
  expect(screen.getByText('Loading this meal…')).toBeOnTheScreen();
  await screen.rerender(<FoodReviewTemplate model={{ status: 'error', retry }} {...h} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});
