import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Provider } from '../contract';
import { mealSet } from '../testing';
import type { CoachingScore } from '../scoring/coaching';
import { gate, type GateStatus } from '../scoring/gate';
import type { RecognitionMetrics, RecognitionScore } from '../scoring/recognition';
import { selectProvider, type Candidate } from '../scoring/selection';
import { renderAmendment, renderReport, type ReportInput } from './report';

const one = (status: GateStatus) => [gate('g', 'A gate', '≤ 1', '0', status === 'pass', status === 'pending')];
const pair = { initial: 12, settled: 8 };
const metrics: RecognitionMetrics = {
  captures: 80, precisionPct: 90, recallPct: 88, matchCorrectPct: 85, recipeEstimatePct: 20, portionErrorPct: 15, portionUnknown: 0,
  kcalErrorPct: pair, proteinErrorPct: pair, kcalBiasPct: pair, proteinBiasPct: pair, unknownItemsPct: 4, correctionsPct: { none: 60, one: 30, more: 10 },
};
interface Shape { recognition?: GateStatus; coaching?: GateStatus; score?: number; cost?: number; models?: string[] }
function candidate(provider: Provider, { recognition = 'pass', coaching = 'pass', score = 4, cost = 0.02, models = [`${provider}-1`] }: Shape = {}): Candidate {
  const recognitionScore: RecognitionScore = {
    provider, models, missing: recognition === 'pending' ? 3 : 0, gates: one(recognition), metrics: { all: metrics, photo: metrics, sentence: metrics },
    latencyMs: { p50: 6_000, p95: 12_000, correctionP50: 4_000 }, repeatability: [], failures: {}, outages: 0, unplaced: [],
    cost: { perCaptureUsd: cost, perCorrectionUsd: 0.01, totalUsd: 3, inputTokens: 1, outputTokens: 1 },
  };
  const coachingScore: CoachingScore = {
    provider, models, missing: 0, unrated: coaching === 'pending' ? 2 : 0, gates: one(coaching), latencyMs: { p50: 3_000, p95: 6_000 },
    ratings: { usefulness: 4, clarity: 4, tone: 4 }, withinWordLimitPct: 100, clinicianEscalatedPct: 100, falseEscalations: 0, score: coaching === 'pending' ? null : score,
    cost: { perAnswerUsd: 0.01, totalUsd: 0.5, inputTokens: 1, outputTokens: 1 }, failures: {},
  };
  return { recognition: recognitionScore, coaching: coachingScore };
}
const decide = (openai: Shape, anthropic: Shape) => selectProvider([candidate('openai', openai), candidate('anthropic', anthropic)]);
const winnerOf = (openai: Shape, anthropic: Shape) => {
  const decision = decide(openai, anthropic);
  return decision.status === 'winner' ? decision.provider : decision.status;
};

test('the selection rule: gates, then coaching score, then cost', () => {
  assert.equal(winnerOf({ score: 4.2 }, { score: 4.1, cost: 0.001 }), 'openai');
  assert.equal(winnerOf({ score: 4.101 }, { score: 4.102, cost: 0.01 }), 'anthropic', 'equal as printed, so cost decides');
  assert.equal(winnerOf({ score: 5, recognition: 'fail' }, { score: 2 }), 'anthropic');
  assert.equal(winnerOf({ score: 5, coaching: 'fail' }, { score: 2 }), 'anthropic');
  assert.equal(winnerOf({}, {}), 'pending', 'a full tie is the owner\'s call');
});

test('stops when nobody passes, and waits while evidence is missing', () => {
  assert.equal(winnerOf({ recognition: 'fail' }, { recognition: 'fail' }), 'stop');
  assert.equal(winnerOf({ recognition: 'fail' }, { coaching: 'fail' }), 'stop');
  assert.equal(winnerOf({ coaching: 'pending' }, {}), 'pending');
  assert.equal(winnerOf({ recognition: 'pending' }, { recognition: 'fail' }), 'pending');
  assert.equal(winnerOf({ recognition: 'pending', coaching: 'fail' }, {}), 'anthropic', 'one failed gate is enough to rule a provider out');
  assert.equal(winnerOf({ models: ['a', 'b'] }, {}), 'pending', 'mixed model versions');
});

const input = (openai: Shape, anthropic: Shape): ReportInput => ({
  date: '2026-02-01', candidates: [candidate('openai', openai), candidate('anthropic', anthropic)], decision: decide(openai, anthropic),
  consent: mealSet([]).consent, coverage: { cuisines: [{ cuisine: 'a|b', sharePct: 100, required: true, uncovered: [] }], brands: [], unchecked: [], passed: true }, fixtureCount: 54, ledgerUsd: 7.5,
});

test('the report covers both providers and flags an over-budget capture', () => {
  const report = renderReport(input({ cost: 0.03 }, { recognition: 'fail' }));
  for (const text of ['OpenAI', 'Anthropic', '**Fail**', 'Over the FR-1 budget', 'a\\|b', '$7.50', 'https://example.com/consent']) assert.ok(report.includes(text), text);
});

test('an amendment draft exists only for a passing winner', () => {
  const draft = renderAmendment(input({ score: 4.5 }, { score: 4 }));
  assert.ok(draft);
  for (const text of ['OpenAI', '`openai-1`', 'OpenAI test terms.', '1568 px', 'A gate: 0 (gate ≤ 1)']) assert.ok(draft.includes(text), text);
  assert.ok(!draft.includes('Anthropic test terms.'));
  assert.equal(renderAmendment(input({ recognition: 'fail' }, { recognition: 'fail' })), null);
  assert.equal(renderAmendment(input({ coaching: 'pending' }, {})), null);
});
