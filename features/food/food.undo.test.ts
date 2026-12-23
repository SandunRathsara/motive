import { foodUndo, foodUndoWindowMs } from './food.undo';

beforeEach(async () => { jest.useFakeTimers(); await foodUndo.clear(); });
afterEach(async () => { await foodUndo.clear(); jest.useRealTimers(); });
const offer = (label = 'Meal saved') => ({ label, undo: jest.fn(async () => {}), finalize: jest.fn(async () => {}) });

test('the window lasts 5 s, then its deferred deletion runs once', () => {
  const meal = offer();
  foodUndo.offer(meal);
  expect(foodUndo.get()).toMatchObject({ label: 'Meal saved', accessibilityLabel: 'Undo. Meal saved' });
  jest.advanceTimersByTime(foodUndoWindowMs - 1);
  expect(meal.finalize).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(foodUndo.get()).toBeNull();
  expect(meal.finalize).toHaveBeenCalledTimes(1);
});

test('undo applies the inverse and never finalizes', async () => {
  const meal = offer();
  foodUndo.offer(meal);
  await expect(foodUndo.undo()).resolves.toBe(true);
  jest.advanceTimersByTime(foodUndoWindowMs);
  expect(meal.finalize).not.toHaveBeenCalled();
  await expect(foodUndo.undo()).resolves.toBe(false);
});

test('a newer offer closes the older window', () => {
  const first = offer();
  foodUndo.offer(first);
  foodUndo.offer(offer('Draft discarded'));
  expect(first.finalize).toHaveBeenCalledTimes(1);
  expect(foodUndo.get()?.label).toBe('Draft discarded');
});

test('a failed undo opens the window again, so nothing is deleted behind it', async () => {
  const meal = offer();
  meal.undo.mockRejectedValueOnce(new Error('busy'));
  foodUndo.offer(meal);
  await expect(foodUndo.undo()).rejects.toThrow();
  expect(meal.finalize).not.toHaveBeenCalled();
  expect(foodUndo.get()?.label).toBe('Meal saved');
});

test('erase drops the offer without finalizing it', async () => {
  const meal = offer();
  foodUndo.offer(meal);
  await foodUndo.clear();
  expect(foodUndo.isClear()).toBe(true);
  expect(meal.finalize).not.toHaveBeenCalled();
});
