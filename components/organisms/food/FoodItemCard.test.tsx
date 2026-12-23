import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { FoodItemViewModel } from '@/features/food/food.types';
import { item, reviewActions } from './__fixtures__/food';
import { FoodItemCard } from './FoodItemCard';

const setup = async (overrides: Partial<FoodItemViewModel> = {}, sentenceBlockedText: string | null = null) => {
  const actions = reviewActions();
  await render(<FoodItemCard item={item(overrides)} sentenceBlockedText={sentenceBlockedText} actions={actions} />);
  return actions;
};
const openDetails = () => fireEvent.press(screen.getByRole('button', { name: 'Details for Rice' }));

test('shows portion with grams beneath, kcal and protein; carbs, fat and rarer edits wait under Details', async () => {
  await setup();
  expect(screen.getByLabelText('Rice, boiled, 1 bowl, 455 kcal, 9 grams of protein')).toBeOnTheScreen();
  for (const text of ['1 bowl', '350 g', '455 kcal', 'protein 9 g']) expect(screen.getByText(text)).toBeOnTheScreen();
  expect(screen.queryByText('Carbs 99 g · Fat 1 g')).toBeNull();
  await openDetails();
  expect(screen.getByText('Carbs 99 g · Fat 1 g')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Hide details for Rice' })).toBeExpanded();
});

test('unknown nutrients read as "—", never 0', async () => {
  await setup({ kcalText: '—', proteinText: '—' });
  expect(screen.getByText('—')).toBeOnTheScreen();
  expect(screen.getByText('protein —')).toBeOnTheScreen();
  expect(screen.queryByText(/^0/)).toBeNull();
});

test('the Check badge gives its reasons in words, and no badge shows without one', async () => {
  await setup({ checkReasons: ['portion guessed', 'match uncertain'], assumptions: ['assumed 1 tbsp butter'] });
  expect(screen.getByText('Check: portion guessed, match uncertain')).toBeOnTheScreen();
  expect(screen.getByText('assumed 1 tbsp butter')).toBeOnTheScreen();
  await screen.rerender(<FoodItemCard item={item()} sentenceBlockedText={null} actions={reviewActions()} />);
  expect(screen.queryByText(/^Check/)).toBeNull();
});

test('portion chips are one tap and mark the accepted multiplier; none is marked for a weighed amount', async () => {
  const actions = await setup();
  expect(screen.getAllByRole('radio')).toHaveLength(5);
  expect(screen.getByRole('radio', { name: '1 portion of Rice', checked: true })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio', { name: '1½ portion of Rice' }));
  expect(actions.setMultiplier).toHaveBeenCalledWith('rice', 1.5);
  await screen.rerender(<FoodItemCard item={item({ multiplier: null, exactText: '180', portionText: '180 g', amountText: null })} sentenceBlockedText={null} actions={actions} />);
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
});

test('an exact amount takes a comma, refuses nonsense and can return to the estimate', async () => {
  const actions = await setup({ multiplier: null, exactText: '180' });
  await openDetails();
  const input = screen.getByLabelText('Exact amount in g');
  expect(input).toHaveDisplayValue('180');
  for (const bad of ['', 'abc', '0', '-5']) {
    await fireEvent.changeText(input, bad);
    await fireEvent.press(screen.getByRole('button', { name: 'Set amount' }));
    expect(screen.getByText('Enter an amount above 0 g.')).toBeOnTheScreen();
  }
  expect(actions.setExactAmount).not.toHaveBeenCalled();
  await fireEvent.changeText(input, '182,5');
  await fireEvent.press(screen.getByRole('button', { name: 'Set amount' }));
  expect(actions.setExactAmount).toHaveBeenLastCalledWith('rice', 182.5);
  await fireEvent.press(screen.getByRole('button', { name: 'Use the estimate instead' }));
  expect(actions.setExactAmount).toHaveBeenLastCalledWith('rice', null);
});

test('no exact amount is offered when it could not become nutrients', async () => {
  await setup({ exactAvailable: false });
  await openDetails();
  expect(screen.queryByTestId('food-exact-amount')).toBeNull();
});

test('offline, alternatives still swap while Clarify is blocked with its reason and keeps the text', async () => {
  const actions = await setup({ recipeLines: ['Rice · 300 g', 'Butter · 14 g'] }, 'Needs a connection.');
  await openDetails();
  expect(screen.getByText('Butter · 14 g')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Use Brown rice' }));
  expect(actions.swapItem).toHaveBeenCalledWith('rice', 0, 'Brown rice');
  await fireEvent.changeText(screen.getByTestId('food-clarify'), 'wild rice');
  expect(screen.getByText('Needs a connection.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Clarify' })).toBeDisabled();
  expect(screen.getByTestId('food-clarify')).toHaveDisplayValue('wild rice');
});

test('a clarification keeps its text until it succeeds', async () => {
  const actions = await setup();
  actions.clarifyItem.mockResolvedValueOnce(false);
  await openDetails();
  await fireEvent.changeText(screen.getByTestId('food-clarify'), ' wild rice ');
  await fireEvent.press(screen.getByRole('button', { name: 'Clarify' }));
  expect(actions.clarifyItem).toHaveBeenCalledWith('rice', 'wild rice');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Clarify' })).toBeEnabled());
  expect(screen.getByTestId('food-clarify')).toHaveDisplayValue(' wild rice ');
  await fireEvent.press(screen.getByRole('button', { name: 'Clarify' }));
  await waitFor(() => expect(screen.getByTestId('food-clarify')).toHaveDisplayValue(''));
});

test('Remove is one tap, and absent on the last item of an entry', async () => {
  const actions = await setup();
  await fireEvent.press(screen.getByRole('button', { name: 'Remove Rice' }));
  expect(actions.removeItem).toHaveBeenCalledWith('rice');
  await screen.rerender(<FoodItemCard item={item({ removable: false })} sentenceBlockedText={null} actions={actions} />);
  expect(screen.queryByRole('button', { name: 'Remove Rice' })).toBeNull();
});
