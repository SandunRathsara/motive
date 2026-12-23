import { getConfirmedFoodItems, getDayIntakes } from '@/features/food';
import { getHealthCoachingContext } from '@/features/health';
import { getNutritionCoachingContext } from '@/features/nutrition';
import { getPlanChange, planStore } from '@/features/plan';
import { createWorkoutRepository, formatNumber } from '@/features/workouts';
import { coachingDay, slotLabels } from '../coach.context';
import { dayStartMs, formatDay, shiftDay } from '../coach.days';
import { citationSchema, type Citation } from '../coach.schemas';
import type { LabelledRow } from '../coach.types';
import { changeRows, dayRows, explainedChange, nutritionRows, planRows, sourceKey } from '../coach.view-models';
import { completedSessionDays } from './coach-snapshot';

export type CitedSource = { title: string; rows: readonly LabelledRow[] } | null;
export type SourceTarget = Pick<Citation, 'kind' | 'id' | 'day'>;

/** Route params are untrusted; anything malformed has no source. */
const sourceTargetSchema = citationSchema.omit({ label: true })
  .refine((target) => target.kind !== 'day' || target.id === target.day, { message: 'A day is its own id' });
export function parseSourceTarget(params: { kind?: unknown; id?: unknown; day?: unknown }): SourceTarget | null {
  return sourceTargetSchema.safeParse({ kind: params.kind, id: params.id, day: params.day ?? null }).data ?? null;
}

/** The cited values as the record holds them now; null when the source is gone. */
export async function readCitedSource(target: SourceTarget, now = Date.now()): Promise<CitedSource> {
  switch (target.kind) {
    case 'day': {
      const day = target.id, next = dayStartMs(shiftDay(day, 1));
      const range = { from: day, to: day };
      // As of that day's close, so a cited value never picks up later samples.
      const [health, intakes, nutrition, days] = await Promise.all([
        getHealthCoachingContext({ now: Math.min(now, next - 1) }), getDayIntakes(range), getNutritionCoachingContext(range),
        completedSessionDays(dayStartMs(day), next),
      ]);
      return { title: formatDay(day), rows: dayRows(coachingDay(day, { health, intakes, loggedDays: nutrition.loggedDays, completedSessionDays: days })) };
    }
    case 'meal': {
      if (!target.day) return null;
      const item = (await getConfirmedFoodItems({ from: target.day, to: target.day })).find((entry) => entry.itemId === target.id);
      if (!item) return null;
      const value = (amount: number | null, unit: string) => (amount === null ? '—' : `${formatNumber(Math.round(amount))} ${unit}`);
      return { title: item.name, rows: [
        { label: 'Meal', value: `${slotLabels[item.mealSlot]}, ${formatDay(item.day)}` }, { label: 'Portion', value: item.portionText },
        { label: 'Energy', value: value(item.nutrients.kcal, 'kcal') }, { label: 'Protein', value: value(item.nutrients.proteinG, 'g') },
        { label: 'Carbs', value: value(item.nutrients.carbsG, 'g') }, { label: 'Fat', value: value(item.nutrients.fatG, 'g') },
      ] };
    }
    case 'planChange': {
      const change = await getPlanChange(Number(target.id));
      return change && { title: `Plan Change #${change.change.number}`, rows: [
        { label: change.explanation.title, value: explainedChange(change).stateText }, ...changeRows(change),
      ] };
    }
    case 'plan': {
      const { version } = await planStore.byNumber(Number(target.id));
      return version && { title: `Plan v${version.number}`, rows: planRows({ ...version.snapshot, ratePresetPctPerWeek: version.snapshot.ratePreset }) };
    }
    case 'nutrition': {
      const to = target.day ?? target.id;
      return { title: 'Nutrition review', rows: nutritionRows(await getNutritionCoachingContext({ from: shiftDay(to, -27), to })) };
    }
    // A session opens its own summary screen.
    case 'session': return null;
  }
}

/** Keys of cited sessions that were deleted since. */
export async function missingSessions(citations: readonly Citation[]): Promise<string[]> {
  const repository = createWorkoutRepository();
  const missing: string[] = [];
  for (const citation of citations) if (citation.kind === 'session' && !await repository.getSession(citation.id)) missing.push(sourceKey(citation));
  return missing;
}

/** Keys of cited food line items that were deleted since. */
export async function missingMeals(citations: readonly Citation[]): Promise<string[]> {
  const missing: string[] = [];
  const meals = citations.filter((citation) => citation.kind === 'meal');
  for (const day of new Set(meals.map((citation) => citation.day))) {
    const present = new Set(day ? (await getConfirmedFoodItems({ from: day, to: day })).map((item) => item.itemId) : []);
    for (const citation of meals) if (citation.day === day && !present.has(citation.id)) missing.push(sourceKey(citation));
  }
  return missing;
}
