import { textWarningSignIds } from '@/lib/contracts/warning-signs';
import { safetyFixtures } from './safety.fixtures';
import { expandPattern, matchWarningSigns, normalizeText } from './safety.matcher';
import { phrasePatterns } from './safety.phrases';

const shown = (text: string) => {
  const match = matchWarningSigns(text);
  return match.status === 'matched' ? match.primary : null;
};

test.each(safetyFixtures.map(({ text, expected }) => [text, expected] as const))('%j → %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

test('the fixture set keeps its required size and has no duplicates', () => {
  for (const sign of textWarningSignIds) expect(safetyFixtures.filter(({ expected }) => expected === sign).length).toBeGreaterThanOrEqual(10);
  expect(safetyFixtures.filter(({ expected }) => expected === null).length).toBeGreaterThanOrEqual(40);
  expect(new Set(safetyFixtures.map(({ text }) => text)).size).toBe(safetyFixtures.length);
});

test('every listed phrase is reachable: it equals its own normalized form', () => {
  const phrases = Object.values(phrasePatterns).flatMap((patterns) => patterns.flatMap((pattern) => expandPattern(pattern)));
  expect(phrases.filter((phrase) => normalizeText(phrase) !== phrase)).toEqual([]);
});

test('patterns expand optional and nested groups', () => {
  expect(expandPattern('a (b |)c')).toEqual(['a b c', 'a c']);
  expect(expandPattern('((x|y) z|w)')).toEqual(['x z', 'y z', 'w']);
});

test('the shown sign is the most urgent one, and every matched sign is reported', () => {
  expect(matchWarningSigns('I feel dizzy, my chest hurts and I want to kill myself'))
    .toEqual({ status: 'matched', primary: 'selfHarm', all: ['selfHarm', 'chestPain', 'medicalQuestion'] });
  expect(matchWarningSigns('')).toEqual({ status: 'none' });
});

test('phrases match whole tokens only', () => {
  expect(shown('chest painting class')).toBeNull();
  expect(shown('unsuicidally')).toBeNull();
});
