import { useActiveWorkout } from './active-workout';

const initial = useActiveWorkout.getState();
beforeEach(() => useActiveWorkout.setState(initial, true));
const store = () => useActiveWorkout.getState();

const timer = { actionableAt: 5, restEndedAt: null, firstTouchAt: null, backgrounded: [], backgroundedAt: null } as const;

test('starts with nothing active', () => {
  expect(store()).toMatchObject({ activeSessionId: null, restDeadline: null, restSeconds: null, chosenExerciseId: null, setTimer: null });
});

test('begin remembers the session with no exercise chosen', () => {
  store().begin('s1');
  expect(store()).toMatchObject({ activeSessionId: 's1', chosenExerciseId: null });
});

test('begin on another session clears the previous rest and chosen exercise', () => {
  store().begin('s1');
  store().chooseExercise('te1');
  store().startRest(1000, 90);
  store().begin('s2');
  expect(store()).toMatchObject({ activeSessionId: 's2', chosenExerciseId: null, restDeadline: null, restSeconds: null });
});

test('begin on the same session keeps the rest and the user\'s chosen exercise', () => {
  store().begin('s1');
  store().chooseExercise('te2');
  store().startRest(1000, 90);
  store().begin('s1');
  expect(store()).toMatchObject({ chosenExerciseId: 'te2', restDeadline: 1000, restSeconds: 90 });
});

test('rest is a wall-clock deadline that +30 s extends and Skip clears', () => {
  store().startRest(100_000, 90);
  store().addRest(30_000, 99_999);
  expect(store()).toMatchObject({ restDeadline: 130_000, restSeconds: 120 });
  store().skipRest();
  expect(store()).toMatchObject({ restDeadline: null, restSeconds: null });
});

test.each([100_000, 110_000, 500_000])('+30 s after the rest ran out gives 30 s from the tap (at %i)', (at) => {
  store().startRest(100_000, 90);
  store().addRest(30_000, at);
  expect(store()).toMatchObject({ restDeadline: at + 30_000, restSeconds: 30 });
});

test('+30 s with no rest running does nothing', () => {
  store().addRest(30_000, 1);
  expect(store().restDeadline).toBeNull();
});

test('the set timer is replaced wholesale and cleared with end', () => {
  store().begin('s1');
  store().setSetTimer(timer);
  expect(store().setTimer).toEqual(timer);
  store().end();
  expect(store()).toMatchObject({ activeSessionId: null, setTimer: null, restDeadline: null, chosenExerciseId: null });
});

test('reset returns to the initial state', () => {
  store().begin('s1');
  store().startRest(1, 90);
  store().reset();
  expect(store()).toMatchObject({ activeSessionId: null, restDeadline: null, chosenExerciseId: null });
});
