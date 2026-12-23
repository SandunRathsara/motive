import type { CoachingContext } from '@/lib/contracts/ai-proxy';

/**
 * D2 (AI-1, PLAN-12): every kcal, protein-gram and sessions-per-week number in an answer, and every Plan Change number, must be
 * one the request contained, or an exact count, meal total or difference the device can confirm from it. Pure text rules: a
 * doubtful number fails, and the deterministic explanation shows.
 */
export interface AllowedNumbers {
  kcal: readonly number[]; proteinG: readonly number[]; changeNumbers: readonly number[];
  /**
   * Targets and quoted weekly figures; then what the daily figures count: completed sessions by week, and over 7, 14 and 28 days.
   * A week or total with an unknown day has no figure, and `sessionsLeft` is null while this week's count is unknown.
   */
  sessionsPerWeek: readonly number[]; sessionWeeks: readonly number[]; sessionTotals: readonly number[]; sessionsLeft: number | null;
  unreadableSessions: number;
  /** Sums the device works out per meal; they describe the record and are never a new amount. */
  mealKcal: readonly number[]; mealProteinG: readonly number[];
}

const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 } as const;
const number = String.raw`(?<![\d.,#])(?:\d{1,3}(?:[ ,]\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)(?:k\b)?(?!\d)`;
const wordNumber = String.raw`(?:${number}|\b(?:${Object.keys(words).join('|')})\b)`;
const joined = (item: string) => String.raw`${item}(?:\s*(?:→|->|–|—|-|\/|to|and|or|of|from|then|versus|vs\.?)\s*${item})*`;
const kcalUnit = String.raw`(?:kilocalories?|kcals?|calories?|cals?)\b`;

export function normalizeAnswer(text: string): string {
  return text.normalize('NFKC').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[*_`]/g, '').toLowerCase();
}

const teens = ['eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const smallWords = Object.keys(words).join('|');
const spelledSmall = new RegExp(String.raw`\b(${tens.join('|')})(?:[\s-]+(${smallWords})\b)?(?![a-z])|\b(${teens.join('|')})\b|\b(${smallWords})(?=\s*-?\s*(?:${kcalUnit}|(?:grams?|g)\b))`, 'g');
/** "thirty grams" and "twelve sessions" as figures, so they are checked like any other. */
const withFigures = (text: string) => text.replace(spelledSmall, (_phrase, ten?: string, unit?: string, teen?: string, small?: string) => String(
  ten ? (tens.indexOf(ten) + 2) * 10 + (unit ? toNumber(unit) : 0) : teen ? teens.indexOf(teen) + 11 : toNumber(small ?? '')));

function toNumber(token: string): number {
  if (token in words) return words[token as keyof typeof words];
  const value = Number(token.replace(/[ ,k]/g, ''));
  return token.endsWith('k') ? value * 1_000 : value;
}
const tokens = (text: string, item = number): number[] => (text.match(new RegExp(item, 'g')) ?? []).map(toNumber);
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|[\n;]/).filter(Boolean);

/** Units and counts that make a number in an energy sentence something other than energy. */
const otherUnit = new RegExp(String.raw`^\s*-?\s*(?:kg|kilo(?:gram)?s?|g|grams?|ms|bpm|min(?:ute)?s?|h(?:ours?)?|ml|steps?|reps?|sets?|percent|(?:(?:logged|full|completed?|recorded|training|rest)\s+)*(?:days?|weeks?|months?|meals?|entries|items?|times|sessions?|workouts?))\b|^\s*%|^:\d`);
const month = String.raw`\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b`;
const monthAfter = new RegExp(String.raw`^\s*${month}`);
/** A date, a clock time's minutes, "v2", "day 3" or "Plan Change 3". */
const labelBefore = new RegExp(String.raw`${month}\.?\s*(?:\d{1,2},?\s*)?$|\d:$|[a-z]$|\b(?:day|week|plan change)\s+$`);

/** A number that is a date, a clock time, a label or an amount in another unit. */
function isElsewhere(text: string, match: RegExpExecArray): boolean {
  const after = text.slice(match.index + match[0].length), before = text.slice(0, match.index);
  return otherUnit.test(after) || monthAfter.test(after) || labelBefore.test(before) || /^\d{4}-\d{2}-\d{2}$/.test(match[0]);
}
const isIn = (pool: readonly number[], value: number) => pool.some((entry) => Math.abs(entry - value) < 0.05);
/** Wording that suggests a change. A figure the device derived may describe the record, never propose a new amount. */
const proposes = /\b(?:aim|eat|go|do|try|add|should|could|would|instead|better)\b|\b(?:set|move|raise|increase|lower|reduce|cut|drop|bring)\s+(?:it|to|by|your|the|that|down|up)\b/;

const gapUnit = String.raw`(?:\s*-?\s*(${kcalUnit}|(?:grams?|g)\b))?`;
const gapWord = '(?:below|under|over|above|short|less|more|fewer|lower|higher|left|cut|drop|decrease|reduction|increase|rise|gap|difference|deficit)';
const gap = new RegExp(String.raw`\bby\s+(${number})${gapUnit}|(${number})${gapUnit}\s+(?:(?:of\s+)?protein\s+)?${gapWord}\b`, 'g');
/** Drops "560 kcal below" when two of the request's figures in the same sentence differ by exactly that. */
function withoutGaps(sentence: string, allowed: AllowedNumbers): string {
  if (proposes.test(sentence)) return sentence;
  const figures = tokens(sentence);
  return sentence.replace(gap, (phrase: string, by?: string, byUnit?: string, size?: string, sizeUnit?: string) => {
    const pool = (byUnit ?? sizeUnit ?? '').startsWith('g') ? allowed.proteinG : allowed.kcal;
    const known = figures.filter((value) => isIn(pool, value)), difference = toNumber(by ?? size ?? '');
    return known.some((a) => known.some((b) => Math.abs(a - b - difference) < 0.05)) ? ' ' : phrase;
  });
}

const isEnergy = (sentence: string) => new RegExp(`${kcalUnit}|\\bintake\\b`).test(sentence);

/** `carried`: an earlier sentence was about energy, so "Your calories are high. Drop to 900." is checked. */
function kcalNumbers(sentence: string, carried: boolean): number[] {
  const found: number[] = [];
  for (const match of sentence.matchAll(new RegExp(`(${joined(number)})\\s*-?\\s*${kcalUnit}`, 'g'))) found.push(...tokens(match[1]));
  // "cut your calories by 400" and "aim for 2,000 instead": a number with no other unit is an energy number here. Smaller
  // ones are dates, day counts and portions ("5 of the last 7 days"); 1,000 or more is energy in any sentence.
  const other = sentence.includes('protein');
  const least = isEnergy(sentence) ? 50 : !other && /\b(?:target|eat|aim)/.test(sentence) ? 100 : !other && carried ? (proposes.test(sentence) ? 100 : 300) : 1_000;
  for (const match of sentence.matchAll(new RegExp(joined(number), 'g'))) {
    if (!isElsewhere(sentence, match)) found.push(...tokens(match[0]).filter((value) => value >= least));
  }
  return found;
}

const lastNutrient = (text: string) => text.match(/protein|carb|\bfats?\b|fibre|fiber|sugar/g)?.at(-1);

/** Gram weights of the foods a sentence names: "the 200 g chicken breast" is a portion, not protein. */
function portionGrams(sentence: string, food: CoachingContext['food']): number[] {
  return food.flatMap(({ name, portion }) => {
    const word = normalizeAnswer(name).match(/[^\s,()]{3,}/)?.[0];
    if (!word || !sentence.includes(word)) return [];
    return [...normalizeAnswer(portion).matchAll(new RegExp(`(${number})\\s*(?:grams?|g)\\b`, 'g'))].map((match) => toNumber(match[1]));
  });
}

/** `carried`: the last nutrient named before this sentence, so "Your protein is low. Aim for 160 g." is checked. */
function proteinNumbers(sentence: string, carried: string | undefined, food: CoachingContext['food']): number[] {
  if (!sentence.includes('protein') && carried !== 'protein') return [];
  const found: number[] = [];
  const portions = proposes.test(sentence) ? [] : portionGrams(sentence, food);
  for (const match of sentence.matchAll(new RegExp(`(${joined(number)})\\s*-?\\s*(?:grams?|g)\\b`, 'g'))) {
    const after = sentence.slice(match.index + match[0].length), values = tokens(match[1]);
    if (!/^\s*(?:of\s+(?:\w+\s+)?)?protein/.test(after)) {
      if (/^\s*(?:of\s+)?(?:total\s+)?(?:carb|fat|fib|sugar)/.test(after) || /^\s+of\s/.test(after)) continue;
      const nearest = lastNutrient(sentence.slice(0, match.index));
      if (nearest && nearest !== 'protein') continue;
      if (values.every((value) => portions.includes(value))) continue;
    }
    found.push(...values);
  }
  // "protein to 160", with the unit left out. A number with its own unit is read above, or isn't protein ("protein, 56 g carbs").
  for (const match of sentence.matchAll(new RegExp(`protein\\b[^.!?;\\d]{0,24}?(${joined(number)})`, 'g'))) {
    const after = sentence.slice(match.index + match[0].length);
    if (otherUnit.test(after) || monthAfter.test(after) || new RegExp(`^\\s*-?\\s*(?:${kcalUnit}|of\\b)`).test(after)) continue;
    found.push(...tokens(match[1]).filter((value) => value >= 30 && value < 500));
  }
  return found;
}

const perWeek = String.raw`(?:(?:\/\s*|(?:a|per|each|every)\s+)week|weekly)\b`;
const sessionCount = `(${joined(wordNumber)})\\s*-?\\s*(?:(?:training|full|completed|weekly|more|extra|additional)\\s+)*(?:sessions?|workouts?)\\b`;

const couldNotBeRead = /^\s+(?:that\s+)?(?:couldn['’]t|could not|can['’]t|cannot)\s+be\s+read\b/;
const noSessions = /\b(?:no|zero)\s+(?:(?:training|full|completed)\s+)*(?:sessions?|workouts?)\b/;
const thisWeekOnly = (sentence: string) => /\bthis week\b/.test(sentence) && !/\blast week\b/.test(sentence);
/** While this week holds a session that can't be read, a count of it is a guess, even one that equals the target or another week's: zero above all. */
const guessesThisWeek = (sentence: string, values: readonly number[], before: string, after: string) =>
  values.includes(0) || /^\s+(?:left|remaining)\b/.test(after)
  || (thisWeekOnly(sentence) && /\b(?:did|done|completed|finished|logged|trained|had)\b[^,;]*$/.test(before));

/** True when a sentence states a weekly target or a number of sessions that the request doesn't give. */
function contradictsSessions(sentence: string, allowed: AllowedNumbers): boolean {
  const recorded = !proposes.test(sentence) && /\b(?:did|done|completed|finished|logged|trained|had|were|was|last|past|so far)\b/.test(sentence);
  const isRate = (value: number) => isIn(allowed.sessionsPerWeek, value) || (recorded && allowed.sessionWeeks.includes(value));
  if (allowed.sessionsLeft === null && noSessions.test(sentence) && thisWeekOnly(sentence)) return true;
  for (const match of sentence.matchAll(new RegExp(sessionCount, 'g'))) {
    const values = tokens(match[1], wordNumber);
    const after = sentence.slice(match.index + match[0].length), before = sentence.slice(0, match.index);
    if (allowed.sessionsLeft === null && guessesThisWeek(sentence, values, before, after)) return true;
    if (values.every(isRate)) continue;
    if (match[0].includes('weekly') || new RegExp(`^\\s*${perWeek}`).test(after)) return true;
    // A bare "5 sessions" is checked too: "go up to 5 sessions" is a weekly target with the week left out.
    if (values.every((value) => isRate(value) || (recorded && allowed.sessionTotals.includes(value)))) continue;
    if (/\b(?:last|past|previous|next|first)\s+$/.test(before) || /^\s+(?:ago|in a row)\b/.test(after)) continue;
    if ((/^\s+(?:left|remaining|to go|short|away|more)\b/.test(after) || /\bmore\b/.test(match[0])) && values.every((value) => value === allowed.sessionsLeft)) continue;
    if ((couldNotBeRead.test(after) || /\bread\s+$/.test(before)) && values.every((value) => value === allowed.unreadableSessions)) continue;
    if (values.every((value) => value === 1) && !/\b(?:to|of)\s+$/.test(before)) continue;
    return true;
  }
  // "Weigh in 3 times a week" is about logging, not training.
  if (!/weigh|\blog|track|meal|food|sleep/.test(sentence) || /session|workout|train|lift|gym/.test(sentence)) {
    for (const match of sentence.matchAll(new RegExp(`(${joined(wordNumber)})\\s*-?\\s*(?:(?:training|full)\\s+)*(?:(?:times|days?|x|×)\\s*${perWeek}|(?:\\/\\s*|(?:a|per|each|every)\\s+)week\\b)`, 'g'))) {
      if (!tokens(match[1], wordNumber).every(isRate)) return true;
    }
  }
  for (const match of sentence.matchAll(new RegExp(`(?:weekly|session)\\s+(?:session\\s+)?target\\b[^.!?;\\d]{0,24}?(${joined(number)})`, 'g'))) {
    if (/^\s*(?:sessions?|workouts?|days?\s+(?:left|remaining|to go))\b/.test(sentence.slice(match.index + match[0].length))) continue;
    if (!tokens(match[1]).filter((value) => value <= 14).every((value) => isIn(allowed.sessionsPerWeek, value))) return true;
  }
  return false;
}

/** Plan Change numbers, "#3" or "Plan Change 3". */
const changeNumbers = (text: string): number[] => [...text.matchAll(/#\s*(\d+)|plan change\s+(\d+)/g)].map((match) => Number(match[1] ?? match[2]));

/** Session figures in Motive's own text: "3 of 4 sessions" and "2 done, target 4", never the 7 of "within 7 days". */
function quotedSessions(text: string): number[] {
  if (!/session|workout|\bdone\b/.test(text)) return [];
  return [
    ...[...text.matchAll(new RegExp(sessionCount, 'g'))].flatMap((match) => tokens(match[1], wordNumber)),
    ...[...text.matchAll(new RegExp(joined(wordNumber), 'g'))].filter((match) => !isElsewhere(text, match)).flatMap((match) => tokens(match[0], wordNumber)),
  ];
}

/** Monday-based week number of a day key. */
const weekOf = (day: string) => Math.floor((Date.parse(day) / 86_400_000 + 3) / 7);

export function allowedNumbers(context: CoachingContext): AllowedNumbers {
  const isKnown = (value: number | null): value is number => value !== null;
  const { planChange, nutrition, plan, days, food } = context;
  const stated = [
    ...(planChange ? [planChange.title, planChange.before, planChange.after, planChange.why, planChange.effect, planChange.horizon, planChange.howToReverse,
      ...planChange.evidence.map(({ label, value }) => `${label}: ${value}`)] : []),
    ...(nutrition ? [nutrition.insufficient, nutrition.adherence, nutrition.lastReview].filter((text) => text !== null) : []),
  ].map(normalizeAnswer);
  // Deterministic text states its own units; a figure it quotes may be repeated as kcal or grams.
  const quoted = stated.flatMap((text) => tokens(text, wordNumber));
  // "It lowers your target by 200 kcal": the size of the Plan Change itself.
  if (planChange?.kind === 'kcal' || planChange?.kind === 'protein') {
    const [from, to] = [planChange.before, planChange.after].map((text) => tokens(normalizeAnswer(text)).at(0));
    if (from !== undefined && to !== undefined) quoted.push(Math.abs(from - to));
  }
  // One unknown item makes its meal's total unknown, and one unknown day its week's.
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  const meals = new Map<string, { kcal: number | null; proteinG: number | null }>();
  for (const { day, mealSlot, kcal, proteinG } of food) {
    const meal = meals.get(`${day} ${mealSlot}`) ?? { kcal: 0, proteinG: 0 };
    meals.set(`${day} ${mealSlot}`, { kcal: sum(meal.kcal, kcal), proteinG: sum(meal.proteinG, proteinG) });
  }
  const mealTotals = [...meals.values()];
  const weeks = new Map<number, number | null>();
  for (const { day, completedSessions } of days) {
    const soFar = weeks.get(weekOf(day));
    weeks.set(weekOf(day), sum(soFar === undefined ? 0 : soFar, completedSessions));
  }
  return {
    kcal: [plan.kcalTarget, nutrition?.expenditureKcal ?? null, ...days.map((day) => day.kcal), ...food.map((item) => item.kcal), ...quoted].filter(isKnown),
    proteinG: [plan.proteinFloorG, ...days.map((day) => day.proteinG), ...food.map((item) => item.proteinG), ...quoted].filter(isKnown),
    mealKcal: mealTotals.map((meal) => meal.kcal).filter(isKnown), mealProteinG: mealTotals.map((meal) => meal.proteinG).filter(isKnown),
    sessionsPerWeek: [plan.weeklySessionTarget, plan.sessionsThisWeek, ...stated.flatMap(quotedSessions)].filter(isKnown),
    // An empty week may not lend its zero to the week that holds a session that can't be read.
    sessionWeeks: [...weeks.values()].filter(isKnown).filter((count) => count > 0 || context.unreadable.sessions === 0),
    sessionTotals: [7, 14, 28].map((length) => days.slice(-length).reduce<number | null>((total, day) => sum(total, day.completedSessions), 0)).filter(isKnown),
    sessionsLeft: plan.sessionsThisWeek === null ? null : Math.max(0, plan.weeklySessionTarget - plan.sessionsThisWeek),
    unreadableSessions: context.unreadable.sessions,
    changeNumbers: [...(planChange ? [planChange.number] : []), ...stated.flatMap(changeNumbers)],
  };
}

/** True when the answer states a number the request did not contain. */
export function contradictsContext(answer: string, context: CoachingContext): boolean {
  const text = withFigures(normalizeAnswer(answer));
  const allowed = allowedNumbers(context);
  // An amount spelled out in hundreds or thousands isn't read as a figure, so it can't be trusted.
  const spelledOut = /\b(?:hundred|thousand)\b/, amount = new RegExp(`${kcalUnit}|\\b(?:intake|grams?|g|target|eat|aim)\\b|protein`);
  const parts = sentences(text);
  if (parts.some((sentence) => spelledOut.test(sentence) && amount.test(sentence))) return true;
  if (!changeNumbers(text).every((value) => allowed.changeNumbers.includes(value))) return true;
  let nutrient: string | undefined;
  let energy = false;
  return parts.some((sentence) => {
    const carriedNutrient = nutrient, carriedEnergy = energy;
    nutrient = lastNutrient(sentence) ?? nutrient;
    energy = energy || isEnergy(sentence);
    const checked = withoutGaps(sentence, allowed), describes = !proposes.test(sentence);
    return !kcalNumbers(checked, carriedEnergy).every((value) => isIn(allowed.kcal, value) || (describes && isIn(allowed.mealKcal, value)))
      || !proteinNumbers(checked, carriedNutrient, context.food).every((value) => isIn(allowed.proteinG, value) || (describes && isIn(allowed.mealProteinG, value)))
      || contradictsSessions(sentence, allowed);
  });
}
