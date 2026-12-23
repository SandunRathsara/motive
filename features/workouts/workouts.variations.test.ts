import { setVariations } from './workouts.variations';

const at = (loadKg: number | null, reps: number) => ({ loadKg, reps });
type Input = Parameters<typeof setVariations>[0];

const cases: [string, Input, [number | null, number][]][] = [
  ['no history in reach: one rep, then one increment either way',
    { suggested: at(80, 9), lastSession: null, previousSet: null, incrementKg: 2.5 }, [[80, 8], [80, 10], [82.5, 9], [77.5, 9]]],
  ['last session first, then the previous set, capped at four',
    { suggested: at(80, 9), lastSession: at(77.5, 10), previousSet: at(82.5, 7), incrementKg: 2.5 }, [[77.5, 10], [82.5, 7], [80, 8], [80, 10]]],
  ['values equal to the suggestion or each other appear once',
    { suggested: at(80, 9), lastSession: at(80, 8), previousSet: at(80, 9), incrementKg: 2.5 }, [[80, 8], [80, 10], [82.5, 9], [77.5, 9]]],
  ['bodyweight varies reps only',
    { suggested: at(null, 12), lastSession: at(null, 11), previousSet: at(null, 14), incrementKg: 0 }, [[null, 11], [null, 14], [null, 13]]],
  ['never below one rep, and never down to nothing on the bar',
    { suggested: at(2.5, 1), lastSession: null, previousSet: null, incrementKg: 2.5 }, [[2.5, 2], [5, 1]]],
  ['a zero increment offers no load change',
    { suggested: at(40, 8), lastSession: null, previousSet: null, incrementKg: 0 }, [[40, 7], [40, 9]]],
  ['float noise neither shows nor hides a duplicate',
    { suggested: at(0.2, 5), lastSession: at(0.3, 5), previousSet: null, incrementKg: 0.1 }, [[0.3, 5], [0.2, 4], [0.2, 6], [0.1, 5]]],
  ['a smaller limit keeps the most likely ones',
    { suggested: at(80, 9), lastSession: at(80, 8), previousSet: null, incrementKg: 2.5, limit: 2 }, [[80, 8], [80, 10]]],
];

test.each(cases)('%s', (_name, input, expected) => {
  expect(setVariations(input).map(({ loadKg, reps }) => [loadKg, reps])).toEqual(expected);
});

test('each variation says why it is offered', () => {
  const reasons = setVariations({ suggested: at(80, 9), lastSession: at(77.5, 10), previousSet: null, incrementKg: 2.5 }).map(({ reason }) => reason);
  expect(reasons).toEqual([{ kind: 'last-session' }, { kind: 'reps', delta: -1 }, { kind: 'reps', delta: 1 }, { kind: 'load', deltaKg: 2.5 }]);
});
