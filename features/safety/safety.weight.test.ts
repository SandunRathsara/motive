import { weightChange, weightChangeWindow } from './safety.weight';

const known = (value: number) => ({ known: true as const, value, provenance: [] });
const unknown = { known: false as const, reason: 'noSamples' as const };

test.each([
  ['+3.0% exactly', 103, 100, 6, true],
  ['−3.0% exactly', 97, 100, 6, true],
  ['+3.0% at a value that rounds in binary', 82.4, 80, 6, true],
  ['+2.9%', 102.9, 100, 6, false],
  ['−2.9%', 97.1, 100, 6, false],
  ['a large change on 5 weigh-ins', 90, 100, 5, false],
  ['a large change on 6 weigh-ins', 90, 100, 6, true],
  ['Fat Loss at −0.75% per week for two weeks', 100 * 0.9925 ** 2, 100, 14, false],
  ['no change', 100, 100, 14, false],
])('%s', (_name, current, earlier, weighInDays, raised) => {
  expect(weightChange({ current: known(current), earlier: known(earlier), weighInDays }).raised).toBe(raised);
});

test('an unknown endpoint never raises', () => {
  expect(weightChange({ current: unknown, earlier: known(80), weighInDays: 14 })).toEqual({ raised: false });
  expect(weightChange({ current: known(80), earlier: unknown, weighInDays: 14 })).toEqual({ raised: false });
});

test('the change is signed and relative to the earlier value', () => {
  const result = weightChange({ current: known(76), earlier: known(80), weighInDays: 6 });
  expect(result).toEqual({ raised: true, parameters: { deltaKg: -4, deltaPct: -5 } });
});

test('the window covers days t−13 to t, against day t−14, across a year end', () => {
  expect(weightChangeWindow('2027-01-05')).toEqual({ startDay: '2026-12-23', endDay: '2027-01-05', earlierDay: '2026-12-22' });
});
