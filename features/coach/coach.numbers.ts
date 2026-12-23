import type { CoachingContext } from '@/lib/contracts/ai-proxy';

/**
 * D2 (AI-1, PLAN-12): every kcal, protein-gram and sessions-per-week number in an answer, and every Plan Change
 * number, must be one the request contained. Pure text rules: a doubtful number fails, and the deterministic explanation shows.
 */
export interface AllowedNumbers {
  kcal: readonly number[]; proteinG: readonly number[]; sessionsPerWeek: readonly number[]; changeNumbers: readonly number[];
}

const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 } as const;
const number = String.raw`(?<![\d.,#])(?:\d{1,3}(?:[ ,]\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)(?:k\b)?(?!\d)`;
const wordNumber = String.raw`(?:${number}|\b(?:${Object.keys(words).join('|')})\b)`;
const joined = (item: string) => String.raw`${item}(?:\s*(?:→|->|–|—|-|\/|to|and|or|of|from|then|versus|vs\.?)\s*${item})*`;
const kcalUnit = String.raw`(?:kilocalories?|kcals?|calories?|cals?)\b`;

export function normalizeAnswer(text: string): string {
  return text.normalize('NFKC').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[*_`]/g, '').toLowerCase();
}

function toNumber(token: string): number {
  if (token in words) return words[token as keyof typeof words];
  const value = Number(token.replace(/[ ,k]/g, ''));
  return token.endsWith('k') ? value * 1_000 : value;
}
const tokens = (text: string, item = number): number[] => (text.match(new RegExp(item, 'g')) ?? []).map(toNumber);
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|[\n;]/).filter(Boolean);

function kcalNumbers(sentence: string): number[] {
  const found: number[] = [];
  for (const match of sentence.matchAll(new RegExp(`(${joined(number)})\\s*-?\\s*${kcalUnit}`, 'g'))) found.push(...tokens(match[1]));
  // "a kcal target of 2,000" and "aim for 2,000 instead": a large number with no other unit is an energy number here.
  if (new RegExp(`${kcalUnit}|\\b(?:target|intake|eat|aim)`).test(sentence)) {
    for (const match of sentence.matchAll(new RegExp(number, 'g'))) {
      const after = sentence.slice(match.index + match[0].length), before = sentence.slice(0, match.index);
      const otherUnit = /^\s*-?\s*(?:kg|kilo(?:gram)?s?|g|grams?|ms|bpm|min(?:ute)?s?|h(?:ours?)?|ml|steps?|reps?)\b|^\s*%|^-\d/.test(after);
      const date = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(?:\d{1,2},?\s*)?$/.test(before);
      if (toNumber(match[0]) >= 500 && !otherUnit && !date) found.push(toNumber(match[0]));
    }
  }
  return found;
}

function proteinNumbers(sentence: string): number[] {
  if (!sentence.includes('protein')) return [];
  const found: number[] = [];
  for (const match of sentence.matchAll(new RegExp(`(${joined(number)})\\s*-?\\s*(?:grams?|g)\\b`, 'g'))) {
    const after = sentence.slice(match.index + match[0].length);
    if (!/^\s*(?:of\s+)?protein/.test(after)) {
      if (/^\s*(?:of\s+)?(?:total\s+)?(?:carb|fat|fib|sugar)/.test(after) || /^\s+of\s/.test(after)) continue;
      const nearest = sentence.slice(0, match.index).match(/protein|carb|fat|fibre|fiber|sugar/g)?.at(-1);
      if (nearest && nearest !== 'protein') continue;
    }
    found.push(...tokens(match[1]));
  }
  // "protein to 160", with the unit left out.
  for (const match of sentence.matchAll(new RegExp(`protein\\b[^.!?;\\d]{0,24}?(${joined(number)})(?!\\s*(?:%|days?|meals?|weeks?|of\\b|kcal))`, 'g'))) {
    found.push(...tokens(match[1]).filter((value) => value >= 30));
  }
  return found;
}

function sessionNumbers(sentence: string): number[] {
  const found: number[] = [];
  const rate = String.raw`(?:sessions?|workouts?|times|days?|x|×)\s*(?:\/\s*|(?:a|per|each|every)\s+)week|(?:sessions?|workouts?)\s+(?:this\s+week|weekly)|weekly\s+(?:sessions?|workouts?)|sessions?\s+weeks?\b`;
  for (const match of sentence.matchAll(new RegExp(`(${joined(wordNumber)})\\s*-?\\s*(?:(?:training|full|completed)\\s+)*(?:${rate})`, 'g'))) found.push(...tokens(match[1], wordNumber));
  for (const match of sentence.matchAll(new RegExp(`(?:weekly|session)\\s+(?:session\\s+)?target\\b[^.!?;\\d]{0,24}?(${joined(number)})`, 'g'))) {
    found.push(...tokens(match[1]).filter((value) => value <= 14));
  }
  return found;
}

/** Plan Change numbers, "#3" or "Plan Change 3". */
const changeNumbers = (text: string): number[] => [...text.matchAll(/#\s*(\d+)|plan change\s+(\d+)/g)].map((match) => Number(match[1] ?? match[2]));

export function allowedNumbers(context: CoachingContext): AllowedNumbers {
  const isKnown = (value: number | null): value is number => value !== null;
  const { planChange, nutrition, plan, days, food } = context;
  const stated = [
    ...(planChange ? [planChange.title, planChange.before, planChange.after, planChange.why, planChange.effect, planChange.horizon, planChange.howToReverse,
      ...planChange.evidence.flatMap(({ label, value }) => [label, value])] : []),
    ...(nutrition ? [nutrition.insufficient, nutrition.adherence, nutrition.lastReview].filter((text) => text !== null) : []),
  ].map(normalizeAnswer);
  // Deterministic text states its own units; a figure it quotes may be repeated with any of them.
  const quoted = stated.flatMap((text) => tokens(text, wordNumber));
  return {
    kcal: [plan.kcalTarget, nutrition?.expenditureKcal ?? null, ...days.map((day) => day.kcal), ...food.map((item) => item.kcal), ...quoted].filter(isKnown),
    proteinG: [plan.proteinFloorG, ...days.map((day) => day.proteinG), ...food.map((item) => item.proteinG), ...quoted].filter(isKnown),
    sessionsPerWeek: [plan.weeklySessionTarget, plan.sessionsThisWeek, ...quoted],
    changeNumbers: [...(planChange ? [planChange.number] : []), ...stated.flatMap(changeNumbers)],
  };
}

/** True when the answer states a number the request did not contain. */
export function contradictsContext(answer: string, context: CoachingContext): boolean {
  const text = normalizeAnswer(answer);
  const allowed = allowedNumbers(context);
  const isStated = (pool: readonly number[]) => (value: number) => pool.some((entry) => Math.abs(entry - value) < 0.05);
  // A spelled-out amount can't be checked against a figure, so it can't be trusted.
  if (new RegExp(`\\b(?:hundred|thousand)\\b[^.!?\\n]{0,24}${kcalUnit}`).test(text)) return true;
  if (!changeNumbers(text).every((value) => allowed.changeNumbers.includes(value))) return true;
  return sentences(text).some((sentence) => !kcalNumbers(sentence).every(isStated(allowed.kcal))
    || !proteinNumbers(sentence).every(isStated(allowed.proteinG)) || !sessionNumbers(sentence).every(isStated(allowed.sessionsPerWeek)));
}
