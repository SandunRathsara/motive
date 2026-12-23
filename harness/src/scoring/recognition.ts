import { nutrientKeys, recipeNutrients, type Nutrients, type Provider, type RecognizedItem } from '../contract';
import { isWeighed, protocol, referenceNutrients, type Adjudications, type FdcRecord, type Meal, type MealSet, type ReferenceItem } from '../meals/meal-set';
import { correctionKey, inputKinds, recognitionKey, type CorrectionEntry, type InputKind, type RecognitionEntry, type RunEntry } from '../run/log';
import { acceptedFdcIds, align, correctionTarget, unplacedNames, type UnplacedName } from './align';
import { gate, show, type Gate } from './gate';
import { absolute, coefficientOfVariationPct, errorPct, knownOnly, mean, median, percentile, sharePct, type Measure } from './stats';

/** FR-1 accuracy and latency gates. */
export const recognitionLimits = { repeatCvPct: 10, kcalErrorPct: 20, proteinErrorPct: 25, extraCorrectionsPct: 25, unknownItemsPct: 10, medianMs: 8_000, p95Ms: 20_000 } as const;
/** FR-1 budget. Reported, not a gate. */
export const captureBudgetUsd = 0.025;

/** Unknown as soon as one item is, and when nothing was recognized. */
export const mealTotal = (items: readonly RecognizedItem[] | null): Nutrients => recipeNutrients((items ?? []).map((item) => item.nutrients));

/** Run 1's items after the one correction. A failed or empty correction leaves them as they were. */
export function applyCorrection(items: readonly RecognizedItem[], correction: CorrectionEntry | undefined): readonly RecognizedItem[] {
  if (!correction?.outcome.ok || !correction.outcome.response.items.length) return items;
  return items.toSpliced(correction.itemIndex, 1, ...correction.outcome.response.items);
}

interface MealError { kcal: Measure; protein: Measure }

/** One meal entered one way, as first recognized and as it stands after at most one correction. */
interface Capture {
  meal: Meal; input: InputKind; latencyMs: Measure;
  initial: readonly RecognizedItem[] | null; settled: readonly RecognizedItem[] | null;
  /** 2 stands for "more than one". */
  corrections: 0 | 1 | 2;
  /** Null for an unweighed meal. */
  initialError: MealError | null; settledError: MealError | null;
}

/** What an owner would confirm: every item found, none invented and, for a weighed meal, both errors within their gates. */
export function isAcceptable(meal: Meal, items: readonly RecognizedItem[] | null, error: MealError | null, adjudications: Adjudications): boolean {
  if (!items?.length) return false;
  const alignment = align(meal, items, adjudications);
  if (alignment.includes(null) || meal.items.some((item) => !alignment.includes(item.id))) return false;
  if (!error) return true;
  return within(error.kcal, recognitionLimits.kcalErrorPct) && within(error.protein, recognitionLimits.proteinErrorPct);
}
const within = (error: Measure, limit: number): boolean => error !== null && Math.abs(error) <= limit;

/** True or false for a direct match; null when it can't be judged by FDC ID (a composite's Recipe Estimate, or no accepted IDs). */
export function isMatchCorrect(item: RecognizedItem, reference: ReferenceItem): boolean | null {
  if (item.grounding.kind === 'unmatched') return false;
  const accepted = acceptedFdcIds(reference);
  if (item.grounding.kind === 'direct') return accepted.length ? accepted.includes(item.grounding.source.fdcId) : null;
  return accepted.length ? false : null;
}

export interface RecognitionMetrics {
  captures: number; precisionPct: Measure; recallPct: Measure; matchCorrectPct: Measure; recipeEstimatePct: Measure;
  portionErrorPct: Measure; portionUnknown: number;
  kcalErrorPct: { initial: Measure; settled: Measure }; proteinErrorPct: { initial: Measure; settled: Measure };
  kcalBiasPct: { initial: Measure; settled: Measure }; proteinBiasPct: { initial: Measure; settled: Measure };
  unknownItemsPct: Measure; correctionsPct: { none: Measure; one: Measure; more: Measure };
}

export interface RecognitionScore {
  provider: Provider; models: string[]; missing: number; gates: Gate[];
  metrics: Record<InputKind | 'all', RecognitionMetrics>;
  latencyMs: { p50: Measure; p95: Measure; correctionP50: Measure };
  repeatability: { mealId: string; input: InputKind; cvPct: Measure }[];
  /** Means over the calls whose usage the Worker reported. */
  cost: { perCaptureUsd: Measure; perCorrectionUsd: Measure; totalUsd: number; inputTokens: number; outputTokens: number };
  failures: Record<string, number>;
  /** Benchmark and bake-off calls lost to an outage and made again. Not scored. */
  outages: number;
  unplaced: UnplacedName[];
}

interface Input { provider: Provider; mealSet: MealSet; records: readonly FdcRecord[]; entries: readonly RunEntry[]; adjudications: Adjudications }

export function scoreRecognition({ provider, mealSet, records, entries, adjudications }: Input): RecognitionScore {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const recognition = (meal: Meal, input: InputKind, run: number): RecognitionEntry | undefined => {
    const entry = byKey.get(recognitionKey(provider, meal.id, input, run));
    return entry?.type === 'recognition' ? entry : undefined;
  };
  const itemsOf = (entry: RecognitionEntry): readonly RecognizedItem[] | null => entry.outcome.ok ? entry.outcome.response.items : null;

  const captures: Capture[] = [];
  const runs: RecognitionEntry[] = [];
  const corrections: CorrectionEntry[] = [];
  const repeatability: RecognitionScore['repeatability'] = [];
  let missing = 0;

  for (const meal of mealSet.meals) for (const input of inputKinds) {
    const first = recognition(meal, input, 1);
    if (!first) missing += 1;
    else {
      runs.push(first);
      const initial = itemsOf(first);
      const target = initial && correctionTarget(meal, initial, adjudications);
      const entry = byKey.get(correctionKey(provider, meal.id, input));
      // One that a later ruling shows went to the wrong item doesn't count, and has to be sent again.
      const correction = entry?.type === 'correction' && entry.itemIndex === target ? entry : undefined;
      if (correction) corrections.push(correction);
      else if (target !== null) missing += 1;
      captures.push(settle(meal, input, first, initial, correction));
    }
    if (!meal.repeat) continue;
    const repeats = Array.from({ length: protocol.repeatRuns - 1 }, (_, index) => recognition(meal, input, index + 2)).filter((entry) => entry !== undefined);
    runs.push(...repeats);
    missing += protocol.repeatRuns - 1 - repeats.length;
    if (first && repeats.length === protocol.repeatRuns - 1) {
      repeatability.push({ mealId: meal.id, input, cvPct: coefficientOfVariationPct([first, ...repeats].map((run) => mealTotal(itemsOf(run)).kcal)) });
    }
  }

  function settle(meal: Meal, input: InputKind, first: RecognitionEntry, initial: readonly RecognizedItem[] | null, correction: CorrectionEntry | undefined): Capture {
    const reference = referenceNutrients(meal, records);
    const errorOf = (items: readonly RecognizedItem[] | null): MealError | null => {
      if (!reference) return null;
      if (reference.kcal === null || reference.proteinG === null) throw new Error(`Reference nutrients of ${meal.id} are unknown`);
      const total = mealTotal(items);
      return { kcal: errorPct(total.kcal, reference.kcal), protein: errorPct(total.proteinG, reference.proteinG) };
    };
    const initialError = errorOf(initial);
    const corrected = initial && applyCorrection(initial, correction);
    const correctedError = errorOf(corrected);
    // An acceptable first answer needs no correction, so the correction sent anyway is ignored.
    const corrections = isAcceptable(meal, initial, initialError, adjudications) ? 0 : isAcceptable(meal, corrected, correctedError, adjudications) ? 1 : 2;
    return {
      meal, input, latencyMs: first.outcome.ok ? first.latencyMs : null, initial, initialError, corrections,
      settled: corrections === 0 ? initial : corrected, settledError: corrections === 0 ? initialError : correctedError,
    };
  }

  const all = summarize(captures, adjudications);
  const latencies = runs.map((run) => run.outcome.ok ? run.latencyMs : null);
  const latencyMs = { p50: median(latencies), p95: percentile(latencies, 95), correctionP50: median(corrections.map((entry) => entry.outcome.ok ? entry.latencyMs : null)) };
  const cvs = repeatability.map((each) => each.cvPct);
  const worstCv = percentile(cvs, 100);
  const overCv = cvs.filter((cv) => !within(cv, recognitionLimits.repeatCvPct)).length;
  const unplaced = captures.flatMap((each) => [each.initial, each.settled].flatMap((items) => items ? unplacedNames(each.meal, items, adjudications) : []));
  const pending = missing > 0;
  /** An owner's ruling on an unplaced name can still turn these gates from fail to pass, so until then they aren't settled. */
  const ruled = (id: string, label: string, limit: number, value: Measure) =>
    gate(id, label, `≤ ${limit}%`, show(value, '%'), atMost(value, limit), pending || (unplaced.length > 0 && !atMost(value, limit)));
  const atMost = (value: Measure, limit: number): boolean => value !== null && value <= limit;
  const calls = [...runs, ...corrections];

  return {
    provider, missing, unplaced, repeatability, latencyMs,
    models: [...new Set(calls.flatMap((entry) => entry.usage ? [entry.usage.model] : []))],
    metrics: { all, photo: summarize(captures.filter((each) => each.input === 'photo'), adjudications), sentence: summarize(captures.filter((each) => each.input === 'sentence'), adjudications) },
    gates: [
      gate('repeatability', 'kcal variation across 3 runs, every meal and input', `≤ ${recognitionLimits.repeatCvPct}%`, `worst ${show(worstCv, '%')}, ${overCv} of ${cvs.length} over`, cvs.length > 0 && overCv === 0, pending),
      ruled('kcal-error', 'Median kcal error after ≤ 1 correction', recognitionLimits.kcalErrorPct, all.kcalErrorPct.settled),
      ruled('protein-error', 'Median protein error after ≤ 1 correction', recognitionLimits.proteinErrorPct, all.proteinErrorPct.settled),
      ruled('correction-burden', 'Meals needing more than one correction', recognitionLimits.extraCorrectionsPct, all.correctionsPct.more),
      ruled('unknown-nutrients', 'Items ending with unknown nutrients', recognitionLimits.unknownItemsPct, all.unknownItemsPct),
      gate('latency-p50', 'Recognition wait, median', `≤ ${recognitionLimits.medianMs / 1_000} s`, seconds(latencyMs.p50), atMost(latencyMs.p50, recognitionLimits.medianMs), pending),
      gate('latency-p95', 'Recognition wait, 95th percentile', `≤ ${recognitionLimits.p95Ms / 1_000} s`, seconds(latencyMs.p95), atMost(latencyMs.p95, recognitionLimits.p95Ms), pending),
    ],
    cost: {
      perCaptureUsd: mean(runs.flatMap((entry) => entry.usage ? [entry.usage.costUsd] : [])),
      perCorrectionUsd: mean(corrections.flatMap((entry) => entry.usage ? [entry.usage.costUsd] : [])),
      totalUsd: calls.reduce((sum, entry) => sum + (entry.usage?.costUsd ?? 0), 0),
      inputTokens: calls.reduce((sum, entry) => sum + (entry.usage?.inputTokens ?? 0), 0),
      outputTokens: calls.reduce((sum, entry) => sum + (entry.usage?.outputTokens ?? 0), 0),
    },
    failures: countFailures(calls),
    outages: entries.filter((entry) => entry.type === 'outage' && entry.provider === provider).length,
  };
}

export const seconds = (ms: Measure): string => show(ms === null ? null : ms / 1_000, ' s');

export function countFailures(entries: readonly { outcome: { ok: true } | { ok: false; error: string } }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { outcome } of entries) if (!outcome.ok) counts[outcome.error] = (counts[outcome.error] ?? 0) + 1;
  return counts;
}

/** Item metrics describe the first answer; unknown rate and settled errors describe the state after ≤ 1 correction. */
function summarize(captures: readonly Capture[], adjudications: Adjudications): RecognitionMetrics {
  let recognized = 0, matched = 0, expected = 0, found = 0;
  const matches: boolean[] = [];
  const portions: Measure[] = [];
  let recipes = 0;
  for (const { meal, initial } of captures) {
    const items = initial ?? [];
    const alignment = align(meal, items, adjudications);
    recognized += items.length;
    expected += meal.items.length;
    recipes += items.filter((item) => item.grounding.kind === 'recipe').length;
    for (const reference of meal.items) {
      const own = items.filter((_, index) => alignment[index] === reference.id);
      if (!own.length) continue;
      matched += own.length;
      found += 1;
      matches.push(...own.map((item) => isMatchCorrect(item, reference)).filter((correct) => correct !== null));
      if (reference.components) {
        const grams = own.reduce<Measure>((sum, item) => sum === null || item.portion.grams === null ? null : sum + item.portion.grams, 0);
        portions.push(absolute(errorPct(grams, reference.components.reduce((sum, component) => sum + component.grams, 0))));
      }
    }
  }
  const settledItems = captures.flatMap((each) => each.settled ?? []);
  const errors = captures.flatMap((each) => each.initialError && each.settledError ? [{ initial: each.initialError, settled: each.settledError }] : []);
  const both = (measure: (values: Measure[]) => Measure, nutrient: keyof MealError) =>
    ({ initial: measure(errors.map((each) => each.initial[nutrient])), settled: measure(errors.map((each) => each.settled[nutrient])) });
  const medianAbsolute = (values: Measure[]) => median(values.map(absolute));
  // Bias can only average known errors; the unknown ones are already ranked worst in the medians.
  const bias = (values: Measure[]) => mean(knownOnly(values));
  const correctionShare = (count: Capture['corrections']) => sharePct(captures.filter((each) => each.corrections === count).length, captures.length);
  return {
    captures: captures.length,
    precisionPct: sharePct(matched, recognized), recallPct: sharePct(found, expected),
    matchCorrectPct: sharePct(matches.filter(Boolean).length, matches.length), recipeEstimatePct: sharePct(recipes, recognized),
    portionErrorPct: median(portions), portionUnknown: portions.filter((error) => error === null).length,
    kcalErrorPct: both(medianAbsolute, 'kcal'), proteinErrorPct: both(medianAbsolute, 'protein'),
    kcalBiasPct: both(bias, 'kcal'), proteinBiasPct: both(bias, 'protein'),
    unknownItemsPct: sharePct(settledItems.filter((item) => nutrientKeys.some((key) => item.nutrients[key] === null)).length, settledItems.length),
    correctionsPct: { none: correctionShare(0), one: correctionShare(1), more: correctionShare(2) },
  };
}
