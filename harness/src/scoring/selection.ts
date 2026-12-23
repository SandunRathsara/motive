import type { Provider } from '../contract';
import type { CoachingScore } from './coaching';
import { overall } from './gate';
import type { RecognitionScore } from './recognition';

export interface Candidate { recognition: RecognitionScore; coaching: CoachingScore }

export type Decision =
  | { status: 'winner'; provider: Provider; model: string; reason: string }
  /** FR-1: the slice stops and returns to the roadmap. The bar is not relaxed. */
  | { status: 'stop'; reason: string }
  | { status: 'pending'; reasons: string[] };

/** Scores are compared as the report prints them, so a tie on paper is a tie here. */
const rounded = (value: number, digits: number): number => Number(value.toFixed(digits));

/** One capture plus one coach answer. Both providers ran identical inputs. */
export function unitCostUsd({ recognition, coaching }: Candidate): number | null {
  const capture = recognition.cost.perCaptureUsd, answer = coaching.cost.perAnswerUsd;
  return capture === null || answer === null ? null : capture + answer;
}

export const modelsOf = ({ recognition, coaching }: Candidate): string[] => [...new Set([...recognition.models, ...coaching.models])];

/** FR-1 selection rule: pass every gate of both, then the higher coaching score, then the lower cost. */
export function selectProvider(candidates: readonly Candidate[]): Decision {
  const judged = candidates.map((candidate) => ({
    candidate, provider: candidate.recognition.provider,
    recognition: overall(candidate.recognition.gates), coaching: overall(candidate.coaching.gates),
  }));
  if (judged.every((each) => each.recognition === 'fail')) return { status: 'stop', reason: 'No provider passes the recognition gates.' };

  const alive = judged.filter((each) => each.recognition !== 'fail' && each.coaching !== 'fail');
  if (!alive.length) return { status: 'stop', reason: 'No provider passes both the recognition and the coaching gates.' };

  const reasons = alive.flatMap(({ candidate, provider, recognition, coaching }) => [
    ...(recognition === 'pending' ? [`${provider}: ${candidate.recognition.missing} benchmark calls are missing and ${candidate.recognition.unplaced.length} food names need your ruling.`] : []),
    ...(coaching === 'pending' ? [`${provider}: ${candidate.coaching.missing} bake-off calls are missing and ${candidate.coaching.unrated} answers are unrated.`] : []),
    ...(modelsOf(candidate).length > 1 ? [`${provider}: results mix model versions (${modelsOf(candidate).join(', ')}). Run it again on one.`] : []),
  ]);
  if (reasons.length) return { status: 'pending', reasons };

  const ranked = alive.map(({ candidate, provider }) => {
    const [model] = modelsOf(candidate);
    const score = candidate.coaching.score, cost = unitCostUsd(candidate);
    if (model === undefined || score === null || cost === null) throw new Error(`${provider} passed without a model, score or cost`);
    return { provider, model, score: rounded(score, 2), cost: rounded(cost, 5) };
  }).sort((a, b) => b.score - a.score || a.cost - b.cost);

  const [first, second] = ranked;
  const winner = (reason: string): Decision => ({ status: 'winner', provider: first.provider, model: first.model, reason });
  if (!second) return winner('It is the only provider that passes every gate.');
  if (first.score !== second.score) return winner(`Both pass every gate; its coaching score is higher (${first.score.toFixed(2)} against ${second.score.toFixed(2)}).`);
  if (first.cost !== second.cost) return winner(`Both pass every gate with a coaching score of ${first.score.toFixed(2)}; it costs less.`);
  return { status: 'pending', reasons: ['Both providers tie on score and cost. FR-1 has no further rule, so this one is yours to decide.'] };
}
