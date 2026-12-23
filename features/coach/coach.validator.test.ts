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
  'Go up to 5 sessions.', 'Train 5 days weekly.', 'Raise your target to 6 a week.', 'Train twelve sessions a week.',
  'Add thirty grams of protein.', 'Add ten grams of protein.', 'Cut fifty calories a day.', 'Cut seventy-five calories a day.',
  'Your calories are high. Keep it simple. Drop to 900.', 'Your calories are high. Drop by 200.',
])('a number the request did not contain fails: %s', (answer) => { expect(check(answer)).toEqual({ kind: 'fallback', reason: 'invalidAnswer' }); });

// Figures the device can confirm from the record: differences, meal totals, portions and past session counts.
const recorded = assembled({
  planChange, completedSessionDays: ['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-09'],
  foodItems: [
    { itemId: 'rice', entryId: 'lunch', day: '2026-12-10', mealSlot: 'lunch', name: 'Rice', portionText: '1 bowl', nutrients: { kcal: 260, proteinG: 5, carbsG: 56, fatG: null } },
    { itemId: 'chicken', entryId: 'lunch', day: '2026-12-10', mealSlot: 'lunch', name: 'Chicken breast', portionText: '200 g', nutrients: { kcal: 330, proteinG: 60, carbsG: 0, fatG: 7 } },
  ],
});
const kindOf = (answer: string) => validateResponse({ answer, evidenceRefs: [], insufficientData: false, escalation: null }, { context: recorded.request.context, refs: recorded.refs }).kind;

test.each([
  'You ate 1,640 kcal, 560 kcal below your 2,200 kcal target.', 'Protein was 120 g, 8 g short of your 128 g floor.', 'You logged 120 g protein, 56 g carbs and 50 g fat.',
  'You logged calories on 5 of the last 7 days.', 'Log your intake for 3 more days.', 'Chicken breast, 200 g, has 60 g protein.', 'Lunch came to 590 kcal and 65 g of protein.',
  'You completed 5 sessions last week against a target of 4.', 'You finished 6 workouts in the last 14 days.', 'You have 3 sessions left this week.', 'Weigh in 5 times a week.',
  'You did one session on 9 December.', 'Your weekly target is 4, with 2 days left.', 'Chicken breast has sixty grams of protein.',
  'Your target is 4 a week.', 'You ate 1,640 kcal. You slept 400 min. Rest for twenty minutes.',
])('a figure confirmed from the record passes: %s', (answer) => { expect(kindOf(answer)).toBe('answer'); });

test.each([
  'Train 7 sessions per week.', 'Aim for 5 sessions like last week.', 'Train 5 sessions per week.', 'Your weekly target was 5.', 'Add 5 more sessions a week.', 'Your calories are high. Drop to 1,800 a day.',
  'Your calories are high. Drop to 900.', 'You ate 1,640 kcal, 500 kcal below your 2,200 kcal target.', 'Cut your 2,200 kcal target by 560 kcal, as you ate 1,640 kcal.',
  'Eat 590 kcal a day.', 'Aim for 160 g of lean protein.', 'With chicken breast, your protein should be 200 g.', 'You ate about 1,600 kcal.', 'You completed 9 sessions last week.',
])('an invented or proposed figure still fails: %s', (answer) => { expect(kindOf(answer)).toBe('fallback'); });

// This week, and so the last 7, 14 and 28 days, hold a session that can't be read; last week's 5 can.
const partlyRead = assembled({
  completedSessionDays: ['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-08'], unreadableSessionDays: ['2026-12-09', '2026-12-09'], sessionsThisWeek: null,
});
const partlyReadKind = (answer: string) => validateResponse({ answer, evidenceRefs: [], insufficientData: false, escalation: null }, { context: partlyRead.request.context, refs: partlyRead.refs }).kind;

test.each([
  'You completed 0 sessions this week.', 'You finished 6 sessions in the last 14 days.', 'You did 3 sessions in the last 7 days.', 'You have 3 sessions left this week.', 'You have 4 sessions left.',
  'You have one session left this week.', 'You did 0 of 4 sessions.', 'You had no sessions this week.', 'You completed 4 sessions this week.', '3 sessions couldn’t be read.',
])('a count over an unknown day fails, whatever it is: %s', (answer) => { expect(partlyReadKind(answer)).toBe('fallback'); });

test.each([
  'You completed 5 sessions last week.', 'Your target is 4 sessions this week, but one logged session couldn’t be read.', 'Some sessions couldn’t be read, so this week’s count is unknown.', '2 sessions couldn’t be read.', "I couldn't read 2 sessions.",
])('what is known, and what couldn’t be read, can still be said: %s', (answer) => { expect(partlyReadKind(answer)).toBe('answer'); });

test('an earlier week with an unreadable session is never given another week’s zero', () => {
  const answer = (unreadableSessionDays: string[]) => {
    const { request, refs } = assembled({ unreadableSessionDays });
    return validateResponse({ answer: 'You completed 0 sessions last week.', evidenceRefs: [], insufficientData: false, escalation: null }, { context: request.context, refs }).kind;
  };
  expect([answer([]), answer(['2026-12-02'])]).toEqual(['answer', 'fallback']);
});
