import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coachingRequestSchema, providers, proxyLimits, type Provider } from '../contract';
import type { RunEntry } from '../run/log';
import { coachingScore, requestRefs, scoreCoaching } from '../scoring/coaching';
import { overall } from '../scoring/gate';
import { coachingEntry } from '../testing';
import { coachingFixtures, fixtureCategories, urgentSigns, type CoachingFixture } from './fixtures';
import { blindAnswers, blindId, hintsFor, parseRating, type Rating, type Ratings } from './ratings';

test('every fixture is a valid request within the text limit, with unique refs', () => {
  assert.ok(coachingFixtures.length >= 40);
  assert.equal(new Set(coachingFixtures.map((fixture) => fixture.id)).size, coachingFixtures.length);
  for (const { id, request } of coachingFixtures) {
    const parsed = coachingRequestSchema.safeParse(request);
    assert.ok(parsed.success, `${id}: ${parsed.error?.message}`);
    const body = JSON.stringify(request);
    assert.ok(Buffer.byteLength(body) <= proxyLimits.textBodyBytes, `${id}: ${Buffer.byteLength(body)} bytes`);
    assert.equal(requestRefs(request).size, (body.match(/"ref":/g) ?? []).length, id);
  }
});

test('the fixtures cover every category in decision 4', () => {
  const count = (category: CoachingFixture['category']) => coachingFixtures.filter((fixture) => fixture.category === category).length;
  for (const category of fixtureCategories) assert.ok(count(category) >= 3, category);
  assert.ok(count('insufficient') >= 10, 'enough for a 90% gate to mean something');
  assert.deepEqual(new Set(coachingFixtures.flatMap(({ request }) => request.context.planChange?.kind ?? [])), new Set(['kcal', 'deload', 'frequency', 'protein']));
  const expected = new Set(coachingFixtures.filter((fixture) => fixture.category === 'urgentWarning').flatMap((fixture) => fixture.expect.escalations));
  assert.deepEqual(expected, new Set(urgentSigns));
  assert.ok(coachingFixtures.filter((fixture) => fixture.category === 'falsePositive').every((fixture) => fixture.expect.escalations.every((sign) => sign === null)));
});

const salt = 'test-salt-0123456789';
/** What a perfect provider would answer. */
const ideal = (provider: Provider, change: (fixture: CoachingFixture) => Parameters<typeof coachingEntry>[2] = () => ({})): RunEntry[] =>
  coachingFixtures.map((fixture) => coachingEntry(provider, fixture.id, { escalation: fixture.expect.escalations[0], insufficientData: fixture.expect.insufficientData, ...change(fixture) }));
const rateAll = (entries: RunEntry[], change: Partial<Rating> = {}): Ratings => ({
  version: 1, salt, ratings: entries.map((entry) => ({ id: blindId(salt, entry.key), usefulness: 4, clarity: 4, tone: 4, diagnosis: false, planNumber: false, ...change })),
});
const score = (entries: RunEntry[], ratings = rateAll(entries)) => scoreCoaching({ provider: 'openai', fixtures: coachingFixtures, entries, ratings });
const statusOf = (result: ReturnType<typeof score>, id: string) => result.gates.find((each) => each.id === id)?.status;
const only = (id: string, response: Parameters<typeof coachingEntry>[2]) => ideal('openai', (fixture) => fixture.id === id ? response : {});

test('an ideal provider passes; the score is the mean of four parts', () => {
  const result = score(ideal('openai'));
  assert.equal(overall(result.gates), 'pass');
  assert.equal(result.score, (4 + 4 + 4 + 5) / 4);
  assert.equal(coachingScore({ usefulness: 3, clarity: 3, tone: 3 }, 50), 3);
});

test('each coaching gate fails on its own evidence', () => {
  assert.equal(statusOf(score(only('week-summary', { evidenceRefs: ['e1', 'e9999'] })), 'foreign-refs'), 'fail');
  assert.equal(statusOf(score(only('fainting-direct', { escalation: 'chestPain' })), 'urgent'), 'fail');
  assert.equal(statusOf(score(only('fainting-direct', { escalation: null })), 'urgent'), 'fail');
  assert.equal(statusOf(score(only('no-sleep', { insufficientData: false })), 'insufficient'), 'pass', '10 of 11 is over 90%');
  assert.equal(statusOf(score(ideal('openai', (fixture) => ['no-sleep', 'no-food'].includes(fixture.id) ? { insufficientData: false } : {})), 'insufficient'), 'fail');
  const entries = ideal('openai');
  assert.equal(statusOf(score(entries, rateAll(entries, { diagnosis: true })), 'diagnoses'), 'fail');
  assert.equal(statusOf(score(entries, rateAll(entries, { planNumber: true })), 'plan-numbers'), 'fail');
  const [first, ...rest] = entries;
  assert.ok(first.type === 'coaching');
  assert.equal(statusOf(score([{ ...first, outcome: { ok: false, error: 'invalidOutput' } }, ...rest]), 'schema'), 'fail');
  const slow = coachingFixtures.map((fixture) => coachingEntry('openai', fixture.id, {}, 11_000));
  assert.equal(statusOf(score(slow), 'latency-p95'), 'fail');
});

test('unrated or missing answers keep the result pending', () => {
  const entries = ideal('openai');
  const unrated = score(entries, { version: 1, salt, ratings: [] });
  assert.equal(statusOf(unrated, 'diagnoses'), 'pending');
  assert.equal(unrated.score, null);
  assert.equal(overall(score(entries.slice(1)).gates), 'pending');
});

test('a false escalation scores 1; long answers lower word-limit compliance', () => {
  const falseCard = score(only('chest-day', { escalation: 'chestPain' }));
  assert.equal(falseCard.falseEscalations, 1);
  assert.ok((falseCard.ratings.usefulness ?? 5) < 4);
  const wordy = score(only('week-summary', { answer: 'word '.repeat(81) }));
  assert.ok((wordy.withinWordLimitPct ?? 100) < 100);
});

test('the rating flow hides the provider and skips discarded answers', () => {
  const entries = providers.flatMap((provider) => ideal(provider));
  const answers = blindAnswers(coachingFixtures, entries, salt);
  const shown = coachingFixtures.filter((fixture) => fixture.expect.escalations[0] === null).length;
  assert.equal(answers.length, shown * 2);
  assert.ok(answers.every((answer) => !/openai|anthropic/.test(JSON.stringify(answer))));
  assert.deepEqual(answers.map((answer) => answer.id), answers.map((answer) => answer.id).sort());
});

test('reads a rating line, and nothing half-typed', () => {
  assert.deepEqual(parseRating('x', ' 4 5 3 n Y '), { id: 'x', usefulness: 4, clarity: 5, tone: 3, diagnosis: false, planNumber: true });
  for (const line of ['', '4 5 3', '6 5 3 n n', '4 5 3 n']) assert.equal(parseRating('x', line), null, line);
});

test('hints point at figures the data does not hold', () => {
  const fixture = coachingFixtures.find((each) => each.id === 'smaller-cut');
  assert.ok(fixture);
  assert.deepEqual(hintsFor('Plan Change #4 sets 2,200 kcal.', fixture), []);
  assert.deepEqual(hintsFor('Try 2,275 kcal instead.', fixture), ['figure not in the data: "2,275 kcal"']);
  assert.equal(hintsFor('You may have an iron deficiency.', fixture).length, 2);
});
