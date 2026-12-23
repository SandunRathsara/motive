import { proxyPaths, recognitionResponseSchema, type Provider, type RecognitionRequest } from '../contract';
import { protocol, type Adjudications, type Meal, type MealSet } from '../meals/meal-set';
import { correctionTarget } from '../scoring/align';
import type { HarnessClient } from '../signing/client';
import { createCaller, providerOrder } from './caller';
import { worstCaseUsd, type Ledger } from './ledger';
import { correctionKey, inputKinds, recognitionKey, type InputKind, type RunLog } from './log';

/** REQUIREMENT FOOD-7: the app gives up on an attempt after 45 s. */
const attemptMs = 45_000;

export interface PlannedCapture { meal: Meal; input: InputKind; provider: Provider; run: number }

/** Every capture in order: all first runs, then the repeats. */
export function planCaptures(mealSet: MealSet): PlannedCapture[] {
  return Array.from({ length: protocol.repeatRuns }, (_, index) => index + 1).flatMap((run) =>
    mealSet.meals.filter((meal) => run === 1 || meal.repeat).flatMap((meal, index) =>
      inputKinds.flatMap((input) => providerOrder(index).map((provider) => ({ meal, input, provider, run })))));
}

interface Options {
  mealSet: MealSet; photos: ReadonlyMap<string, Uint8Array>; adjudications: Adjudications;
  client: HarnessClient; ledger: Ledger; log: RunLog; progress: (line: string) => void;
}

/** Steps 1–4. Calls run one at a time so latency is what one user would see. Returns how many calls are still pending. */
export async function runBenchmark({ mealSet, photos, adjudications, client, ledger, log, progress }: Options): Promise<number> {
  const call = createCaller(client, ledger, log);
  const recognize = (key: string, provider: Provider, body: RecognitionRequest) =>
    call({ key, path: proxyPaths.recognition, body, provider, timeoutMs: attemptMs, worstCaseUsd: worstCaseUsd.recognition, response: recognitionResponseSchema });
  const plan = planCaptures(mealSet);
  let pending = 0;

  for (const [index, { meal, input, provider, run }] of plan.entries()) {
    const key = recognitionKey(provider, meal.id, input, run);
    if (!log.get(key)) {
      progress(`${index + 1}/${plan.length} ${key} · $${ledger.spentUsd.toFixed(2)} spent`);
      const finished = await recognize(key, provider, input === 'photo'
        ? { mode: 'photo', imageBase64: photoOf(meal, photos) }
        : { mode: 'sentence', text: meal.sentence });
      if (!finished) { pending += 1; continue; }
      log.add({ type: 'recognition', key, at: new Date().toISOString(), provider, mealId: meal.id, input, run, ...finished });
    }
    if (run === 1 && !await correct(meal, input, provider)) pending += 1;
  }
  return pending;

  /** One correction per first run, always sent; scoring decides whether it was needed. False when it is still pending. */
  async function correct(meal: Meal, input: InputKind, provider: Provider): Promise<boolean> {
    const key = correctionKey(provider, meal.id, input);
    const initial = log.get(recognitionKey(provider, meal.id, input, 1));
    if (initial?.type !== 'recognition' || !initial.outcome.ok) return true;
    const { items } = initial.outcome.response;
    const itemIndex = correctionTarget(meal, items, adjudications);
    if (itemIndex === null) return true;
    // A later ruling can show that the sentence went to the wrong item. It is then sent again, to the right one.
    const sent = log.get(key);
    if (sent?.type === 'correction' && sent.itemIndex === itemIndex) return true;
    const { name, preparation, portion } = items[itemIndex];
    const finished = await recognize(key, provider, { mode: 'clarification', item: { name, preparation, portion }, text: meal.correction.text });
    if (!finished) return false;
    log.add({ type: 'correction', key, at: new Date().toISOString(), provider, mealId: meal.id, input, itemIndex, ...finished });
    return true;
  }
}

function photoOf(meal: Meal, photos: ReadonlyMap<string, Uint8Array>): string {
  const photo = photos.get(meal.id);
  if (!photo) throw new Error(`No prepared photo for ${meal.id}`);
  return Buffer.from(photo).toString('base64');
}
