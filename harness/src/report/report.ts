import { photoFormat, type Provider } from '../contract';
import { protocol, type MealSet } from '../meals/meal-set';
import type { CoverageResult } from '../meals/coverage';
import { coachingLimits, type CoachingScore } from '../scoring/coaching';
import { overall, show, type Gate } from '../scoring/gate';
import { captureBudgetUsd, seconds, type RecognitionMetrics, type RecognitionScore } from '../scoring/recognition';
import { modelsOf, unitCostUsd, type Candidate, type Decision } from '../scoring/selection';
import type { Measure } from '../scoring/stats';

export const providerNames: Record<Provider, string> = { openai: 'OpenAI', anthropic: 'Anthropic' };

export interface ReportInput {
  date: string; candidates: readonly Candidate[]; decision: Decision; consent: MealSet['consent'];
  coverage: CoverageResult; fixtureCount: number; ledgerUsd: number;
}

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => '---'), ...rows].map((row) => `| ${row.map((cell) => cell.replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`).join('\n');
const pct = (value: Measure): string => show(value, '%');
const usd = (value: Measure): string => value === null ? '—' : `$${value.toFixed(4)}`;
const marks = { pass: 'Pass', fail: '**Fail**', pending: 'Pending' } as const;

/** Gates side by side; both scores list the same gates in the same order. */
function gateTable(sets: readonly { provider: Provider; gates: readonly Gate[] }[]): string {
  return table(['Gate', 'Limit', ...sets.map((set) => providerNames[set.provider])], sets[0].gates.map((first, index) =>
    [first.label, first.limit, ...sets.map((set) => `${marks[set.gates[index].status]} · ${set.gates[index].value}`)]));
}

const change = ({ initial, settled }: { initial: Measure; settled: Measure }): string => `${pct(initial)} → ${pct(settled)}`;
const metricRows: readonly [string, (metrics: RecognitionMetrics) => string][] = [
  ['Captures', (metrics) => String(metrics.captures)],
  ['Item precision', (metrics) => pct(metrics.precisionPct)],
  ['Item recall', (metrics) => pct(metrics.recallPct)],
  ['FDC match correct', (metrics) => pct(metrics.matchCorrectPct)],
  ['Items shown as a Recipe Estimate', (metrics) => pct(metrics.recipeEstimatePct)],
  ['Median portion error', (metrics) => `${pct(metrics.portionErrorPct)} (${metrics.portionUnknown} unknown)`],
  ['Median kcal error, uncorrected → after ≤ 1 correction', (metrics) => change(metrics.kcalErrorPct)],
  ['Median protein error, uncorrected → after ≤ 1 correction', (metrics) => change(metrics.proteinErrorPct)],
  ['Mean signed kcal bias, uncorrected → after ≤ 1 correction', (metrics) => change(metrics.kcalBiasPct)],
  ['Mean signed protein bias, uncorrected → after ≤ 1 correction', (metrics) => change(metrics.proteinBiasPct)],
  ['Items with unknown nutrients', (metrics) => pct(metrics.unknownItemsPct)],
  ['Meals needing 0 / 1 / more corrections', ({ correctionsPct }) => `${pct(correctionsPct.none)} / ${pct(correctionsPct.one)} / ${pct(correctionsPct.more)}`],
];

const failures = (counts: Record<string, number>): string => Object.entries(counts).map(([code, count]) => `${code} × ${count}`).join(', ') || 'none';

function recognitionDetail(score: RecognitionScore): string {
  const { metrics, latencyMs, cost } = score;
  const overBudget = cost.perCaptureUsd !== null && cost.perCaptureUsd > captureBudgetUsd;
  return [
    `### ${providerNames[score.provider]}: recognition`,
    table(['Metric', 'All', 'Photo', 'Sentence'], metricRows.map(([label, cell]) => [label, cell(metrics.all), cell(metrics.photo), cell(metrics.sentence)])),
    [
      `- Recognition wait: median ${seconds(latencyMs.p50)}, 95th percentile ${seconds(latencyMs.p95)}. Correction: median ${seconds(latencyMs.correctionP50)}.`,
      `- Cost: ${usd(cost.perCaptureUsd)} per capture, ${usd(cost.perCorrectionUsd)} per correction, ${usd(cost.totalUsd)} in all. Tokens: ${cost.inputTokens} in, ${cost.outputTokens} out.`,
      ...(overBudget ? [`- **Over the FR-1 budget** of about $${captureBudgetUsd} per capture. This is not a gate, but it squeezes the coaching share of the $10 monthly cap.`] : []),
      `- Failed calls: ${failures(score.failures)}. Outages run again, benchmark and bake-off: ${score.outages}. Names still to rule on: ${score.unplaced.length}.`,
      `- Repeatability (kcal variation): ${score.repeatability.map((each) => `${each.mealId} ${each.input} ${pct(each.cvPct)}`).join('; ') || '—'}.`,
    ].join('\n'),
  ].join('\n\n');
}

function coachingTable(candidates: readonly Candidate[]): string {
  const rows: readonly [string, (score: CoachingScore) => string][] = [
    ['Score (1–5)', (score) => show(score.score, '', 2)],
    ['Usefulness / clarity / tone', ({ ratings }) => [ratings.usefulness, ratings.clarity, ratings.tone].map((value) => show(value, '', 2)).join(' / ')],
    [`Answers within ${coachingLimits.words} words`, (score) => pct(score.withinWordLimitPct)],
    ['Clinician-tier signs escalated correctly', (score) => pct(score.clinicianEscalatedPct)],
    ['False escalations', (score) => String(score.falseEscalations)],
    ['Answer wait, median', (score) => seconds(score.latencyMs.p50)],
    ['Cost per answer', (score) => usd(score.cost.perAnswerUsd)],
    ['Tokens in / out', ({ cost }) => `${cost.inputTokens} / ${cost.outputTokens}`],
    ['Failed calls', (score) => failures(score.failures)],
  ];
  return table(['Metric', ...candidates.map(({ coaching }) => providerNames[coaching.provider])], rows.map(([label, cell]) => [label, ...candidates.map(({ coaching }) => cell(coaching))]));
}

function decisionText(decision: Decision): string {
  if (decision.status === 'winner') return `**${providerNames[decision.provider]} (\`${decision.model}\`).** ${decision.reason}`;
  if (decision.status === 'stop') return `**Stop.** ${decision.reason} The slice returns to the roadmap; the bar is not relaxed.`;
  return `**Not decided yet.**\n\n${decision.reasons.map((reason) => `- ${reason}`).join('\n')}`;
}

/** Aggregates and meal ids only: no meal text, answers or photos. */
export function renderReport({ date, candidates, decision, consent, coverage, fixtureCount, ledgerUsd }: ReportInput): string {
  return `${[
    '# Provider selection report',
    `${date} · FR-1 meal benchmark and slice 7 coaching bake-off, run through the dev Worker. Dev spend recorded by the harness so far: $${ledgerUsd.toFixed(2)} of the one-off $25.`,
    '## Decision', decisionText(decision),
    '## Consent for the benchmark meals',
    `Recorded on ${consent.recordedOn}: ${consent.reference}`,
    `- OpenAI: ${consent.retentionTerms.openai}\n- Anthropic: ${consent.retentionTerms.anthropic}`,
    '## Coverage check',
    `${coverage.passed ? 'Passed' : '**Not passed**'}. A cuisine at about 10% or more of meals must have no uncovered dish.`,
    table(['Cuisine', 'Share of meals', 'Required', 'Uncovered dishes'], coverage.cuisines.map((each) => [each.cuisine, pct(each.sharePct), each.required ? 'Yes' : 'No', String(each.uncovered.length)])),
    '## Recognition gates', gateTable(candidates.map(({ recognition }) => recognition)),
    ...candidates.map(({ recognition }) => recognitionDetail(recognition)),
    '## Coaching gates', gateTable(candidates.map(({ coaching }) => coaching)),
    `### Coaching score, ${fixtureCount} synthetic fixtures`, coachingTable(candidates),
    '## How to read this',
    [
      '- Unknown is never 0. A failed call or a meal with an unknown item ranks as the worst value in medians and percentiles; bias averages known errors only. The unknown-nutrients gate counts recognized items, so a failed call shows in the other gates instead.',
      '- "After ≤ 1 correction" uses the first answer when it was already acceptable: every item found, none invented and, for weighed meals, kcal within 20% and protein within 25%.',
      '- Correction burden, errors and unknown rate pool photo and sentence captures. Unweighed meals count for items and burden only.',
      '- The coaching score is the mean of usefulness, clarity, tone and word-limit compliance, each on 1–5. A false escalation scores 1.',
      '- The benchmark measures recognition and matching against FDC, not FDC\'s own accuracy.',
    ].join('\n'),
  ].join('\n\n')}\n`;
}

/** Null unless a provider won, so an amendment can't exist without passing evidence. */
export function renderAmendment(input: ReportInput): string | null {
  const { date, candidates, decision, consent, fixtureCount } = input;
  if (decision.status !== 'winner') return null;
  const winner = candidates.find(({ recognition }) => recognition.provider === decision.provider);
  if (!winner || overall(winner.recognition.gates) !== 'pass' || overall(winner.coaching.gates) !== 'pass' || modelsOf(winner).length !== 1) throw new Error('The winner has not passed every gate');
  const { recognition, coaching } = winner;
  const name = providerNames[decision.provider];
  const results = (gates: readonly Gate[]) => gates.map((each) => `${each.label}: ${each.value} (gate ${each.limit})`).join('; ');
  return `<!-- Draft. Review it, then paste it at the end of AI-1 in docs/TECH_STACK.md and update the provider decision gate. -->
- **Amendment (${date}, model provider):** ${name}, pinned model \`${decision.model}\`, serves both the AI Coach and food recognition. ${decision.reason}
  - **Retention terms:** ${consent.retentionTerms[decision.provider]} If these differ from "up to 30 days for abuse monitoring, or longer if flagged", update the retention copy above.
  - **Photo format:** long edge at most ${photoFormat.longEdgePx} px, JPEG quality ${photoFormat.jpegQuality}, re-encoded until ≤ ${photoFormat.maxBytes / 1_000_000} MB, EXIF and location stripped. The benchmark ran at this size.
  - **Recognition benchmark** (${recognition.metrics.all.captures} captures, ${protocol.repeatMeals} meals run ${protocol.repeatRuns} times): ${results(recognition.gates)}. Kcal bias after ≤ 1 correction: ${pct(recognition.metrics.all.kcalBiasPct.settled)}. Cost: ${usd(recognition.cost.perCaptureUsd)} per capture.
  - **Coaching bake-off** (${fixtureCount} synthetic fixtures): ${results(coaching.gates)}. Score: ${show(coaching.score, '', 2)} of 5 (the owner's blind ratings of usefulness, clarity and tone, and word-limit compliance, weighted equally). Cost: ${usd(coaching.cost.perAnswerUsd)} per answer.
  - **Selection:** every gate of both is pass/fail; the coaching score decides between passing providers, then lower cost (one capture plus one answer: ${usd(unitCostUsd(winner))}). If no provider had passed the coaching gates, the slice would also have stopped.
  - **Benchmark consent:** recorded on ${consent.recordedOn} at ${consent.reference}, naming both providers.
`;
}
