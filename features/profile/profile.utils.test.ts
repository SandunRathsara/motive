import { currentAge } from './profile.utils';

const utc = () => 0;
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

test.each([
  ['same day', '2026-11-08', '2026-11-08', 35],
  ['the day before the anniversary', '2026-11-08', '2027-11-07', 35],
  ['the anniversary', '2026-11-08', '2027-11-08', 36],
  ['the next calendar year, before the anniversary', '2026-11-08', '2027-01-01', 35],
  ['several years', '2026-11-08', '2031-12-01', 40],
  ['a leap-day record in a common year, 28 February', '2028-02-29', '2029-02-28', 35],
  ['a leap-day record in a common year, 1 March', '2028-02-29', '2029-03-01', 36],
  ['a clock set back', '2026-11-08', '2024-01-01', 35],
])('current age on %s', (_name, recorded, now, expected) => {
  expect(currentAge(35, at(recorded), at(now), utc)).toBe(expected);
});
