import { textWarningSignIds } from '@/lib/contracts/warning-signs';
import { assembled, planChange } from './__fixtures__/snapshot';
import { validateResponse } from './coach.validator';

const sent = assembled({ planChange });
const check = (answer: string, extra: object = {}) =>
  validateResponse({ answer, evidenceRefs: [], insufficientData: false, escalation: null, ...extra }, { context: sent.request.context, refs: sent.refs });
const planRef = sent.request.context.plan.ref;

test('an answer keeps its text and maps each cited ref to local data once', () => {
  expect(check('You ate 1,640 kcal today.', { evidenceRefs: [planRef, planRef], insufficientData: true })).toEqual({
    kind: 'answer', text: 'You ate 1,640 kcal today.', insufficientData: true, citations: [{ kind: 'plan', id: '2', label: 'Plan v2', day: null }],
  });
});

test.each(textWarningSignIds)('%s discards the answer, even one that would fail other checks', (sign) => {
  expect(check('Eat 9,999 kcal.', { escalation: sign })).toEqual({ kind: 'escalation', sign });
});

test.each([
  ['unknown ref', check('Fine.', { evidenceRefs: ['e999'] })],
  ['unknown escalation id', check('Fine.', { escalation: 'headache' })],
  ['data-only escalation id', check('Fine.', { escalation: 'suddenWeightChange' })],
  ['extra field', check('Fine.', { action: 'apply' })],
  ['empty answer', check('  ')],
  ['121 words', check(Array.from({ length: 121 }, () => 'word').join(' '))],
  ['not an object', validateResponse('text', { context: sent.request.context, refs: sent.refs })],
])('%s falls back', (_name, result) => { expect(result).toEqual({ kind: 'fallback', reason: 'invalidAnswer' }); });

test('120 words pass', () => { expect(check(Array.from({ length: 120 }, () => 'word').join(' ')).kind).toBe('answer'); });

test.each([
  'Your target is 2,200 kcal.', 'Your target is 2200kcal a day.', 'Protein was 120 g against a floor of 128 g.', 'Plan Change #3 moves you from 4 to 3 sessions a week.',
  'You finished two of 4 sessions per week.', 'You squatted 80 kg for 8 reps.', 'Your HRV was 52 ms and you slept 400 min.', 'It is chest day, so warm up first.',
  'Your plan is 4 sessions per week at 2,200 kcal.', 'You ate 1,640 kcal across 3 logged meals on 22 December.', 'Your protein target is 128 g, and your calories were logged on 5 days.',
])('numbers from the request pass: %s', (answer) => { expect(check(answer).kind).toBe('answer'); });

test.each([
  'Aim for 2,000 kcal instead.', 'Try a kcal target of 1900.', 'Raise protein to 160 g.', 'Raise your protein to 160.', 'Train 5 sessions per week.',
  'Go to eight workouts a week.', 'This is Plan Change #4.', 'See Plan Change 7.', 'Eat two thousand calories.', 'Eat 2k calories.',
  'Your protein is low. Aim for 160 g a day.', 'Cut your calories by 400 a day.', 'Set your calories to two thousand.', 'Aim for a hundred and sixty grams of protein.',
  'Go up to 5 sessions.', 'Train 5 days weekly.',
])('a number the request did not contain fails: %s', (answer) => { expect(check(answer)).toEqual({ kind: 'fallback', reason: 'invalidAnswer' }); });
