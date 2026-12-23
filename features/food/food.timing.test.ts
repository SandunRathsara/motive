import { elapsedMs, pauseTimer, resumeTimer, startTimer } from './food.timing';

test('counts only while running', () => {
  let timer = startTimer(1_000);
  expect(elapsedMs(timer, 4_000)).toBe(3_000);
  timer = pauseTimer(timer, 4_000);
  expect(elapsedMs(timer, 60_000)).toBe(3_000);
  timer = resumeTimer(timer, 60_000);
  expect(elapsedMs(timer, 62_500)).toBe(5_500);
});

test('pausing twice and resuming twice change nothing', () => {
  const paused = pauseTimer(startTimer(0), 1_000);
  expect(pauseTimer(paused, 9_000)).toBe(paused);
  const running = resumeTimer(paused, 9_000);
  expect(resumeTimer(running, 12_000)).toBe(running);
});

test('is a whole number and never negative', () => {
  expect(elapsedMs(startTimer(1_000), 500)).toBe(0);
  expect(elapsedMs(pauseTimer(startTimer(1_000), 500), 900)).toBe(0);
  expect(elapsedMs(startTimer(0.2), 10.9)).toBe(11);
});
