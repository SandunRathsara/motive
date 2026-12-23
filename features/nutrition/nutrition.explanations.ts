import type { PlanChangeExplanation, PlanChangeRecord } from '@/lib/contracts/plan-change';
import { formatDay, formatGrams, formatKcal, formatRate, formatSigned, slowerPresetText } from './nutrition.format';
import type { KcalSnapshot, ProteinSnapshot } from './nutrition.schemas';
import { goalOptions, type Goal } from './nutrition.types';

const goalLabel = (goal: Goal) => goalOptions.find((option) => option.value === goal)!.label;
const horizon = 'Judged at the next review in 7 days.';
const howToReverse = (setting: string) => `You can revert this from the Plan screen for 7 days after applying it, or edit your ${setting} in Settings at any time.`;

/** Deterministic and offline (PLAN-2, PLAN-4): only frozen snapshot figures, one fixed sentence per flag. */
export function explainKcalChange({ snapshot }: Pick<PlanChangeRecord<KcalSnapshot>, 'snapshot'>): PlanChangeExplanation {
  const { previousTargetKcal: before, proposedTargetKcal: after, goal, ratePreset } = snapshot;
  const up = after > before;
  const rate = ratePreset === null ? 'a steady weight' : formatRate(ratePreset);
  const why = [
    `Your logged intake and weigh-ins suggest you use about ${formatKcal(snapshot.smoothedEstimateKcal)} a day.`,
    snapshot.guardrail === 'lossTooFast' && up && 'You’ve been losing faster than 1% of your body weight per week, so this raises your target toward your Goal rate.',
    snapshot.guardrail === 'gainTooFast' && !up && 'You’ve been gaining faster than planned, so this lowers your target toward your Goal rate.',
    snapshot.guardrail === null && `This moves your target toward ${goalLabel(goal)} at ${rate}.`,
    snapshot.exceedsCap && `Your floor is now ${formatKcal(snapshot.floorKcal)}, so this goes straight to it, even though it’s more than 250 kcal.`,
    snapshot.floorApplied && !snapshot.exceedsCap && `It stops at your floor of ${formatKcal(snapshot.floorKcal)}.`,
    snapshot.capApplied && 'It’s limited to 250 kcal at a time.',
    snapshot.rateUnreachable && slowerPresetText(snapshot.suggestedSlowerPreset),
  ].filter((line) => typeof line === 'string').join(' ');
  return {
    title: `kcal target ${before.toLocaleString()} → ${after.toLocaleString()}`,
    beforeText: formatKcal(before), afterText: formatKcal(after), why,
    evidence: [
      { label: 'Window', value: `${formatDay(snapshot.window.from)} – ${formatDay(snapshot.window.to)}` },
      { label: 'Logged Days', value: `${snapshot.loggedDays} of ${snapshot.totalDays}` },
      { label: 'Weigh-ins', value: String(snapshot.weighIns) },
      { label: 'Average logged intake', value: `${formatKcal(snapshot.meanIntakeKcal)} per day` },
      { label: 'Weight change', value: `${formatSigned(snapshot.slopeKgPerWeek, 2)} kg per week (${formatSigned(snapshot.slopePctPerWeek, 2)}%)` },
      { label: 'Estimate from this window', value: formatKcal(snapshot.rawEstimateKcal) },
      { label: 'Expenditure Estimate used', value: formatKcal(snapshot.smoothedEstimateKcal) },
      { label: 'Goal', value: ratePreset === null ? goalLabel(goal) : `${goalLabel(goal)}, ${rate}` },
      { label: 'Your floor', value: `${formatKcal(snapshot.floorKcal)}${snapshot.floorApplied ? ' · applied' : ''}` },
      { label: '250 kcal limit', value: snapshot.exceedsCap ? 'Passed to reach your floor' : snapshot.capApplied ? 'Applied' : 'Not needed' },
    ],
    effect: `If your intake follows the new target, your weight change should move closer to ${rate}.`,
    horizon, howToReverse: `${howToReverse('kcal target')} Reverting never sets a target below your floor.`,
  };
}

export function explainProteinChange({ snapshot }: Pick<PlanChangeRecord<ProteinSnapshot>, 'snapshot'>): PlanChangeExplanation {
  const { previousFloorG: before, proposedFloorG: after } = snapshot;
  const kg = (value: number) => `${value.toFixed(1)} kg`;
  return {
    title: `Protein floor ${before} → ${after} g`,
    beforeText: formatGrams(before), afterText: formatGrams(after),
    why: `Your Trend Weight has moved ${kg(Math.abs(snapshot.changeKg))} since your protein floor was last set. For ${goalLabel(snapshot.goal)}, the floor is ${snapshot.factorGPerKg} g per kg of Trend Weight.`,
    evidence: [
      { label: 'Trend Weight when last set', value: kg(snapshot.trendWeightThenKg) },
      { label: 'Trend Weight now', value: kg(snapshot.trendWeightNowKg) },
      { label: 'Change', value: `${formatSigned(snapshot.changeKg, 1)} kg` },
      { label: 'Weigh-ins in the last 7 days', value: String(snapshot.weighInsLast7Days) },
      { label: 'Goal', value: goalLabel(snapshot.goal) },
      { label: 'Protein per kg', value: `${snapshot.factorGPerKg} g` },
    ],
    effect: 'Your daily protein floor matches your current weight. Your kcal target stays the same.',
    horizon, howToReverse: howToReverse('protein floor'),
  };
}
