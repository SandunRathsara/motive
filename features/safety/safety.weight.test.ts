import { placeUnreadable, weightChange, weightChangeWindow } from './safety.weight';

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

describe('unreadable weigh-ins', () => {
  const none = { current: false, earlier: false, weighInDays: 0 };
  test.each([
    ['one behind today\'s average: raised, no figures', known(76), known(80), 6, { ...none, current: true, weighInDays: 1 }, { raised: true, parameters: null }],
    ['one between both averages: figures stand', known(76), known(80), 6, { ...none, weighInDays: 1 }, { raised: true, parameters: { deltaKg: -4, deltaPct: -5 } }],
    ['one between both averages, no change: clear', known(80), known(80), 5, { ...none, weighInDays: 1 }, { raised: false }],
    ['one behind an average, no change shown: unsure', known(80), known(80), 6, { ...none, earlier: true }, { raised: null }],
    ['the only weigh-ins behind an average: unsure', known(76), unknown, 6, { ...none, earlier: true }, { raised: null }],
    ['the other average has none at all: clear', known(76), unknown, 6, { ...none, current: true, weighInDays: 1 }, { raised: false }],
    ['still too few with them counted: clear', known(76), known(80), 4, { ...none, current: true, weighInDays: 1 }, { raised: false }],
    ['possibly the sixth: unsure', known(76), known(80), 5, { ...none, weighInDays: 1 }, { raised: null }],
  ] as const)('%s', (_name, current, earlier, weighInDays, unreadable, expected) => {
    expect(weightChange({ current: { ...current, provenance: [] }, earlier: earlier.known ? { ...earlier, provenance: [] } : earlier, weighInDays, unreadable })).toEqual(expected);
  });

  test('only days behind the rule count, and one without a date may be anywhere', () => {
    const place = (days: string[], undated = 0) => placeUnreadable({ days: new Set(days), undated }, '2026-12-23', new Set(['2026-12-20']));
    expect(place(['2026-12-02'])).toEqual(none);
    expect(place(['2026-12-03'])).toEqual({ ...none, earlier: true });
    expect(place(['2026-12-09'])).toEqual({ ...none, earlier: true });
    expect(place(['2026-12-10', '2026-12-16'])).toEqual({ ...none, weighInDays: 2 });
    expect(place(['2026-12-17', '2026-12-20'])).toEqual({ ...none, current: true, weighInDays: 1 });
    expect(place([], 1)).toEqual({ current: true, earlier: true, weighInDays: 1 });
  });
});

test('the change is signed and relative to the earlier value', () => {
  const result = weightChange({ current: known(76), earlier: known(80), weighInDays: 6 });
  expect(result).toEqual({ raised: true, parameters: { deltaKg: -4, deltaPct: -5 } });
});

test('the window covers days t−13 to t, against day t−14, across a year end', () => {
  expect(weightChangeWindow('2027-01-05')).toEqual({ startDay: '2026-12-23', endDay: '2027-01-05', earlierDay: '2026-12-22' });
});
