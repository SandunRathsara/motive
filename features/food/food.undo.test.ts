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

test('a failed undo keeps its error only as long as the window it is shown in', async () => {
  const meal = offer();
  const failure = new Error('busy');
  meal.undo.mockRejectedValue(failure);
  foodUndo.offer(meal);
  await expect(foodUndo.undo()).rejects.toThrow();
  expect(foodUndo.get()?.error).toBe(failure);
  jest.advanceTimersByTime(foodUndoWindowMs);
  expect(foodUndo.get()).toBeNull();
  foodUndo.offer(offer('Draft discarded'));
  expect(foodUndo.get()?.error).toBeUndefined();
});

test('a failure behind a newer offer is shown with that offer, whose window stays the same', async () => {
  const meal = offer();
  let fail = () => {};
  meal.undo.mockReturnValue(new Promise<void>((_resolve, reject) => { fail = () => reject(new Error('busy')); }));
  foodUndo.offer(meal);
  const undoing = foodUndo.undo();
  foodUndo.offer(offer('Draft discarded'));
  const deadlineMs = foodUndo.get()?.deadlineMs;
  fail();
  await expect(undoing).rejects.toThrow();
  expect(foodUndo.get()).toMatchObject({ label: 'Draft discarded', deadlineMs, error: expect.any(Error) });
});

test('erase drops the offer without finalizing it', async () => {
  const meal = offer();
  foodUndo.offer(meal);
  await foodUndo.clear();
  expect(foodUndo.isClear()).toBe(true);
  expect(meal.finalize).not.toHaveBeenCalled();
});
