import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecognizedItem } from '../contract';
import type { Adjudications, Meal } from '../meals/meal-set';
import type { RunEntry } from '../run/log';
import { correctionEntry, item, meal, mealSet, noRulings, nutrients, recognitionEntry, recognized, record } from '../testing';
import { align, correctionTarget, unplacedNames } from './align';
import { overall } from './gate';
import { scoreRecognition, type RecognitionScore } from './recognition';
import { coefficientOfVariationPct, errorPct, median, percentile } from './stats';

test('statistics rank unknown as worst and never as 0', () => {
  assert.equal(median([1, 3, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([1, 2, null]), 2);
  assert.equal(median([1, null]), null);
  assert.equal(median([]), null);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.equal(percentile(Array.from({ length: 20 }, (_, index) => index + 1), 95), 19);
  assert.equal(percentile([1, null], 100), null);
  assert.equal(errorPct(80, 100), -20);
  assert.equal(errorPct(null, 100), null);
  assert.equal(errorPct(0, 0), 0);
  assert.equal(errorPct(5, 0), null);
  assert.equal(coefficientOfVariationPct([90, 100, 110]), 10);
  assert.equal(coefficientOfVariationPct([100, 100, null]), null);
  assert.equal(coefficientOfVariationPct([0, 0, 0]), 0);
});

const curry: Meal = meal({
  items: [
    { id: 'curry', name: 'Chicken curry', aliases: [], acceptableFdcIds: [], components: [{ name: 'chicken', grams: 100, fdcId: 1 }, { name: 'sauce', grams: 100, fdcId: 1 }] },
    { id: 'rice', name: 'White rice', aliases: ['steamed rice'], acceptableFdcIds: [], components: [{ name: 'rice', grams: 200, fdcId: 1 }] },
  ],
});
const unmatched = (name: string, grams = 200): RecognizedItem => item(name, null, { grounding: { kind: 'unmatched' }, portion: { text: '1 bowl', amount: grams, unit: 'g', grams } });

test('aligns by name, alias and FDC ID, one to one', () => {
  assert.deepEqual(align(curry, [unmatched('Steamed Rice'), unmatched('chicken curries')], noRulings), ['rice', null]);
  assert.deepEqual(align(curry, [unmatched('Rice'), unmatched('Spicy chicken curry')], noRulings), ['rice', 'curry']);
  assert.deepEqual(align(curry, [item('Pilaf', 200), unmatched('White rice')], noRulings), [null, 'rice'], 'an exact name beats an FDC ID');
  assert.deepEqual(align(curry, [item('Pilaf', 200)], noRulings), ['rice']);
});

test("the owner's ruling wins, and settles a name", () => {
  const rulings: Adjudications = { version: 1, rulings: [{ meal: 'm1', recognized: 'murgh masala', itemId: 'curry' }, { meal: 'm1', recognized: 'Garnish', itemId: null }] };
  const items = [unmatched('Murgh Masala'), unmatched('garnish'), unmatched('mystery')];
  assert.deepEqual(align(curry, items, rulings), ['curry', null, null]);
  assert.deepEqual(unplacedNames(curry, items, rulings).map((each) => each.recognized), ['mystery']);
});

test('sends the correction to its item, or to the largest stray', () => {
  assert.equal(correctionTarget(curry, [unmatched('Chicken curry'), unmatched('White rice')], noRulings), 1);
  assert.equal(correctionTarget(curry, [unmatched('Chicken curry'), unmatched('noodle', 50), unmatched('couscous', 150)], noRulings), 2);
  assert.equal(correctionTarget(curry, [unmatched('Chicken curry')], noRulings), null);
});

/** Every call of one meal for one provider: three runs of each input and one correction of each first run. */
function entriesFor(answers: { runs: RecognizedItem[][]; corrected: RecognizedItem[]; latencyMs?: number }): RunEntry[] {
  return (['photo', 'sentence'] as const).flatMap((input) => [
    ...answers.runs.map((items, index) => recognitionEntry('openai', 'm1', input, index + 1, recognized(...items), answers.latencyMs)),
    correctionEntry('openai', 'm1', input, recognized(...answers.corrected)),
  ]);
}
const score = (entries: RunEntry[], subject = meal({ repeat: true })): RecognitionScore =>
  scoreRecognition({ provider: 'openai', mealSet: mealSet([subject]), records: [record], entries, adjudications: noRulings });
const statusOf = (result: RecognitionScore, id: string) => result.gates.find((each) => each.id === id)?.status;
const good = [item('White rice', 200)];

test('an accurate, steady, fast provider passes every gate', () => {
  const result = score(entriesFor({ runs: [good, good, good], corrected: [item('White rice', 900)] }));
  assert.equal(overall(result.gates), 'pass');
  assert.deepEqual(result.metrics.all.correctionsPct, { none: 100, one: 0, more: 0 }, 'a needless correction is ignored');
  assert.equal(result.metrics.all.kcalErrorPct.settled, 0);
  assert.equal(result.metrics.all.precisionPct, 100);
  assert.equal(result.metrics.all.matchCorrectPct, 100);
  assert.equal(result.metrics.all.portionErrorPct, 0);
  assert.equal(result.cost.perCaptureUsd?.toFixed(3), '0.020');
  assert.deepEqual(result.models, ['openai-test-1']);
});

test('counts a useful correction once and reports signed bias', () => {
  const off = [item('White rice', 300)];
  const result = score(entriesFor({ runs: [off, off, off], corrected: good }));
  assert.deepEqual(result.metrics.all.correctionsPct, { none: 0, one: 100, more: 0 });
  assert.deepEqual(result.metrics.all.kcalErrorPct, { initial: 50, settled: 0 });
  assert.deepEqual(result.metrics.all.kcalBiasPct, { initial: 50, settled: 0 });
});

test('fails each gate on its own evidence', () => {
  const wild = score(entriesFor({ runs: [good, [item('White rice', 260)], good], corrected: good }));
  assert.equal(statusOf(wild, 'repeatability'), 'fail');
  const wrong = score(entriesFor({ runs: [[item('White rice', 300)], good, good], corrected: [item('White rice', 290)] }));
  assert.equal(statusOf(wrong, 'kcal-error'), 'fail');
  assert.equal(statusOf(wrong, 'correction-burden'), 'fail');
  const unknown = [item('White rice', null)];
  const vague = score(entriesFor({ runs: [unknown, unknown, unknown], corrected: unknown }));
  for (const id of ['repeatability', 'kcal-error', 'unknown-nutrients']) assert.equal(statusOf(vague, id), 'fail', id);
  assert.equal(statusOf(vague, 'protein-error'), 'pass');
  const slow = score(entriesFor({ runs: [good, good, good], corrected: good, latencyMs: 21_000 }));
  assert.equal(statusOf(slow, 'latency-p50'), 'fail');
  assert.equal(statusOf(slow, 'latency-p95'), 'fail');
});

test('missing calls are pending, and failed calls rank worst', () => {
  const partial = score(entriesFor({ runs: [good, good], corrected: good }));
  assert.equal(partial.missing, 2);
  assert.equal(overall(partial.gates), 'pending');
  const failed = score((['photo', 'sentence'] as const).flatMap((input) => [1, 2, 3].map((run) => recognitionEntry('openai', 'm1', input, run, { ok: false, error: 'timeout' }))));
  assert.equal(failed.missing, 0, 'a failed first run has nothing to correct');
  assert.equal(overall(failed.gates), 'fail');
  assert.equal(failed.latencyMs.p50, null);
  assert.deepEqual(failed.failures, { timeout: 6 });
});

test('a gate that a ruling could still turn stays pending', () => {
  const odd = [item('Pulao', 200, { grounding: { kind: 'unmatched' } })];
  const entries = entriesFor({ runs: [odd, odd, odd], corrected: odd });
  assert.equal(statusOf(score(entries), 'correction-burden'), 'pending');
  const ruled = (itemId: string | null) => scoreRecognition({ provider: 'openai', mealSet: mealSet([meal({ repeat: true })]), records: [record], entries, adjudications: { version: 1, rulings: [{ meal: 'm1', recognized: 'Pulao', itemId }] } });
  assert.equal(statusOf(ruled('rice'), 'correction-burden'), 'pass');
  assert.equal(statusOf(ruled(null), 'correction-burden'), 'fail');
});

test('ignores a correction that went to the wrong item, and asks for it again', () => {
  const items = [item('Raita', 100, { grounding: { kind: 'unmatched' } }), item('White rice', 300)];
  const result = score(entriesFor({ runs: [items, items, items], corrected: good }));
  assert.equal(result.missing, 2);
});

test('unweighed meals count for items and burden, never for nutrient error', () => {
  const result = score(entriesFor({ runs: [good, good, good], corrected: good }), meal({ repeat: true, items: [{ id: 'rice', name: 'White rice', aliases: [], acceptableFdcIds: [] }] }));
  assert.equal(result.metrics.all.recallPct, 100);
  assert.equal(result.metrics.all.correctionsPct.none, 100);
  assert.equal(result.metrics.all.kcalErrorPct.settled, null);
  assert.equal(result.metrics.all.matchCorrectPct, null);
});

test('judges a Recipe Estimate by portion, not by FDC ID, for a composite dish', () => {
  const recipe = item('Chicken curry', 200, { grounding: { kind: 'recipe', ingredients: [{ name: 'chicken', grams: 200, source: null }] }, nutrients: nutrients(200, 20) });
  const answer = [recipe, item('White rice', 200)];
  const result = score(entriesFor({ runs: [answer, answer, answer], corrected: good }), { ...curry, repeat: true });
  assert.equal(result.metrics.all.matchCorrectPct, 100, 'only the rice is judged');
  assert.equal(result.metrics.all.recipeEstimatePct, 50);
  assert.equal(result.metrics.all.portionErrorPct, 0);
});
