import { formatDay, formatGrams, formatKcal, formatRate, formatSigned, plural, slowerPresetText } from './nutrition.format';
import { evidenceShortfall, reviewRules, type DayStatus, type ExcludedDayStatus, type LoggedDayMarkValue, type RateOfGain, type WindowEvidence } from './nutrition.rules';
import type { NutritionReview } from './nutrition.schemas';

/** NUT-10 fixed copy. */
export const underFloorText = (floorKcal: number) =>
  `Your intake has averaged below your floor of ${formatKcal(floorKcal)} over your last 7 Logged Days. Motive won't lower your target while this continues. If some days weren't fully logged, mark them and they'll be left out.`;

const shortfallLabels = {
  loggedDays: 'Logged Days', weighIns: 'weigh-ins',
  firstWeekWeighIns: 'weigh-ins in the first 7 days', lastWeekWeighIns: 'weigh-ins in the last 7 days',
};
/** "11 of 14 Logged Days, 5 of 8 weigh-ins"; null when the evidence is complete. */
export function shortfallText(evidence: Omit<WindowEvidence, 'window' | 'excluded'>): string | null {
  return evidenceShortfall(evidence).map(({ item, have, need }) => `${have} of ${need} ${shortfallLabels[item]}`).join(', ') || null;
}

const excludedLabels: Record<ExcludedDayStatus, string> = {
  pendingReview: 'with a meal still to review', unknownKcal: 'with an unknown kcal item', notFullyLogged: 'marked not fully logged',
  probablyIncomplete: 'probably incomplete', noEntries: 'with nothing logged',
};
export const excludedTexts = (excluded: WindowEvidence['excluded']): string[] =>
  (Object.keys(excludedLabels) as ExcludedDayStatus[]).filter((status) => excluded[status] > 0)
    .map((status) => `${plural(excluded[status], 'day')} ${excludedLabels[status]}`);

// ── Rate of gain (NUT-3): informative wording only, never praise. ──
export type RateOfGainViewModel = { text: string; detail: string | null };
const rateOfGainLabels: Record<RateOfGain, string> = {
  onPace: 'on pace', slower: 'slower than planned', faster: 'gaining faster than planned', notYetAvailable: 'not yet available',
};
export function rateOfGainViewModel(status: RateOfGain | null, review: { slopePctPerWeek: number | null; day: string } | null, planned: number | null): RateOfGainViewModel | null {
  if (status === null) return null;
  return {
    text: `Rate of gain: ${rateOfGainLabels[status]}`,
    detail: status === 'notYetAvailable' || !review || review.slopePctPerWeek === null || planned === null ? null
      : `${formatSigned(review.slopePctPerWeek, 2)}% per week at your review on ${formatDay(review.day)}. Planned ${formatSigned(planned, 2)}%.`,
  };
}

// ── Logged Day marking (S7) ──
export type LoggedDayAction = { mark: LoggedDayMarkValue | null; label: string };
export type LoggedDayContent = { statusText: string; detail: string; actions: LoggedDayAction[] };
const dayTexts: Record<DayStatus, [string, string]> = {
  logged: ['Logged Day', 'Counts toward your Expenditure Estimate once the day is over.'],
  noEntries: ['Nothing logged', 'This day is unknown, so it’s left out of your estimate.'],
  notFullyLogged: ['Not fully logged', 'You marked this day, so it’s left out of your estimate.'],
  pendingReview: ['Meal to review', 'This day isn’t counted until every meal is reviewed.'],
  unknownKcal: ['Unknown kcal', 'An item’s kcal is unknown, so this day is left out of your estimate.'],
  probablyIncomplete: ['Probably incomplete', 'Under half of the day’s target is logged, so it’s left out unless you confirm it.'],
};
const markIncomplete: LoggedDayAction = { mark: 'notFullyLogged', label: 'Mark not fully logged' };
/** Today is never a Logged Day yet (NUT-5). A mark, a pending meal and an unknown kcal still show as themselves. */
const openDayTexts: [string, string] = ['Not a Logged Day yet', 'Today can count once it’s over, at 04:00.'];
/** `also` holds the day's further reasons, shown after the first (NUT-5). */
export function loggedDayContent(
  dayStatus: DayStatus, mark: LoggedDayMarkValue | null, isToday = false, also: readonly ExcludedDayStatus[] = [],
): LoggedDayContent {
  const open = isToday && (dayStatus === 'logged' || dayStatus === 'noEntries' || dayStatus === 'probablyIncomplete');
  const status = open ? 'open' : dayStatus;
  const texts = [status === 'open' ? openDayTexts : dayTexts[status], ...also.map((reason) => dayTexts[reason])];
  const statusText = texts.map(([title]) => title).join(' · ');
  const detail = texts.map(([, text]) => text).join(' ');
  const actions: LoggedDayAction[] = mark === 'notFullyLogged' ? [{ mark: null, label: 'Undo not fully logged' }]
    : mark === 'confirmedComplete' ? [{ mark: null, label: 'Undo confirmed complete' }, markIncomplete]
      : status === 'probablyIncomplete' ? [{ mark: 'confirmedComplete', label: 'Confirm day complete' }, markIncomplete]
        : [markIncomplete];
  return { statusText: status === 'logged' && mark === 'confirmedComplete' ? 'Logged Day · confirmed complete' : statusText, detail, actions };
}

// ── Review results (NUT-7) ──
export type ReviewResultViewModel = {
  id: string; dateText: string; headline: string; details: string[]; estimateText: string | null; underFloorText: string | null;
};
export function reviewResultViewModel(review: NutritionReview, day: string): ReviewResultViewModel {
  const { kcal, protein } = review;
  const change = kcal.after === null ? '' : `${kcal.before.toLocaleString()} → ${formatKcal(kcal.after)}`;
  const reasons: Record<typeof kcal.outcome, [string, string | null]> = {
    insufficientEvidence: ['No change', `Insufficient: ${shortfallText(review) ?? 'not enough data'}.`],
    maintenanceBand: ['No change', `Your weight is steady, within ${reviewRules.maintenanceBandPct}% per week.`],
    underFloor: ['No change', 'Your target isn’t lowered while your recent intake is below your floor.'],
    floorReached: ['No change', `Your floor of ${formatKcal(review.floorKcal)} stops a lower target.`],
    deadband: ['No change', `Change under ${formatKcal(reviewRules.deadbandKcal)}.`],
    proposed: [`Proposed ${change}`, null],
    held: [`Held: ${change}`, 'Another Plan Change was pending at this review.'],
    suppressed: ['No change', 'You passed on or reverted a change in this direction in the last 14 days, so it wasn’t proposed.'],
  };
  const [headline, reason] = reasons[kcal.outcome];
  const proteinChange = protein.after === null ? null : `${formatGrams(protein.before)} → ${formatGrams(protein.after)}`;
  return {
    id: review.dueDay, dateText: formatDay(day),
    headline: kcal.number === null ? headline : `${headline} · #${kcal.number}`,
    details: [
      reason,
      ...(kcal.outcome === 'insufficientEvidence' ? excludedTexts(review.excluded) : []),
      kcal.guardrail === 'gainTooFast' && 'You’re gaining faster than planned.',
      kcal.guardrail === 'lossTooFast' && 'You’re losing faster than 1% of your body weight per week.',
      kcal.rateUnreachable && slowerPresetText(kcal.suggestedSlowerPreset),
      proteinChange && protein.outcome === 'proposed' && `Protein floor proposed: ${proteinChange}${protein.number === null ? '' : ` · #${protein.number}`}.`,
      proteinChange && protein.outcome === 'held' && `Protein floor held: ${proteinChange}.`,
    ].filter((line) => typeof line === 'string'),
    estimateText: review.smoothedKcal === null ? null : `Expenditure Estimate ${formatKcal(review.smoothedKcal)} per day`,
    underFloorText: review.underFloorRaised ? underFloorText(review.floorKcal) : null,
  };
}

// ── Expenditure detail (NUT-6) ──
export type ExpenditureDetailContent = {
  estimate: { known: true; valueText: string } | { known: false; shortfallText: string };
  windowText: string;
  excluded: string[];
  figures: { label: string; value: string }[];
  /** Which estimate the target works from today. */
  usedText: string;
  targetText: string;
  nextReviewText: string;
  underFloorText: string | null;
  reviews: ReviewResultViewModel[];
  skippedText: string | null;
};
export const figureRows = (known: { meanIntakeKcal: number; slopeKgPerWeek: number; slopePctPerWeek: number } & Pick<WindowEvidence, 'loggedDays' | 'weighIns'>) => [
  { label: 'Average logged intake', value: `${formatKcal(known.meanIntakeKcal)} per day` },
  { label: 'Weight change', value: `${formatSigned(known.slopeKgPerWeek, 2)} kg per week (${formatSigned(known.slopePctPerWeek, 2)}%)` },
  { label: 'Logged Days', value: `${known.loggedDays} of ${reviewRules.windowDays}` },
  { label: 'Weigh-ins', value: String(known.weighIns) },
];
export const goalRateText = (ratePreset: NutritionReview['ratePreset']) => ratePreset === null ? 'steady weight' : formatRate(ratePreset);
export type NutritionStatusContent = { underFloorText: string | null; rateOfGain: RateOfGainViewModel | null; estimateReviewed: boolean };
