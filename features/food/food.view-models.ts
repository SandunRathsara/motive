import { sumNutrients, unknownNutrients, type ItemGrounding, type NutrientTotals, type PartialTotal, type ProxyErrorCode } from '@/lib/contracts/ai-proxy';
import type { EscalationCardViewModel } from '@/features/safety';
import { dayKey } from '@/lib/utils/time';
import { dayTitle, formatDate, formatDay, formatNutrient, formatTime, formatTotal, mealSlotLabels, plural, shiftCalendarDay, shiftDay, unknownItemsText } from './food.format';
import { acceptedGrams, checkReasonText, confirmState, effectiveCheckReasons, itemNutrients, portionLabel, remainingKcal, supportsExactAmount } from './food.rules';
import { mealSlots, type EntryWithItems, type FoodDraft, type FoodEntry, type FoodItem, type FoodOwner } from './food.schemas';
import type {
  FoodDraftRowViewModel, FoodEntryRowViewModel, FoodItemViewModel, FoodProgressViewModel, FoodReviewContent, FuelDayContent, IntakeViewModel, MealTimeViewModel, TodayIntakeContent,
} from './food.types';
import type { FuelDayData, ReviewData, Targets, TodayIntakeData } from './services/food-service';
import type { ItemRunError, ItemRunState } from './services/item-runs';

type CardFor = (sign: NonNullable<FoodDraft['warningSign']>) => EscalationCardViewModel;
const cardOf = (owner: Pick<FoodDraft, 'warningSign'>, cardFor: CardFor) => (owner.warningSign ? cardFor(owner.warningSign) : null);
const countText = (count: number, noun: string) => `${count} ${noun}${count === 1 ? ' couldn’t be read and was' : 's couldn’t be read and were'} skipped.`;
const skippedText = (count: number) => (count ? countText(count, 'row') : null);

// ---- Errors: every technical failure keeps the draft and gives a plain reason (FOOD-7) ----

export const offlineText = 'You’re offline. It sends by itself when you’re back online with Motive open.';
const failureReasons: Partial<Record<ProxyErrorCode, string>> = {
  offline: offlineText,
  timeout: 'It took too long. It will try again by itself.',
  capReached: 'This month’s recognition limit is reached. Your meal stays saved.',
  disabled: 'Recognition is switched off on Motive’s server. Your meal stays saved.',
  unauthorized: 'This iPhone isn’t enrolled with Motive’s server. Your meal stays saved.',
  clockSkew: 'This iPhone’s clock looks wrong. Check Date & Time in iOS Settings.',
  notConfigured: 'This build has no recognition server set. Your meal stays saved.',
  payloadTooLarge: 'This photo is too large to send. Your meal stays saved.',
};
export const failureText = (code: ProxyErrorCode | null) => (code && failureReasons[code]) ?? 'Recognition didn’t work this time. It will try again by itself.';

export function itemRunErrorText(error: ItemRunError | null): string | null {
  switch (error) {
    case null: case 'cancelled': return null;
    case 'nothingRecognized': return 'Couldn’t recognize that. Try other words.';
    case 'stale': return 'This changed while it was being recognized. Try again.';
    case 'notSaved': return 'Not saved. Nothing was changed. Try again.';
    case 'offline': return 'You’re offline. This needs a connection.';
    case 'timeout': return 'It took too long. Try again.';
    case 'consentRequired': return 'Turn on food recognition to use this.';
    default: return failureReasons[error] ?? 'That didn’t work this time. Try again.';
  }
}

export function foodErrorText(error: unknown): string | null {
  if (!error) return null;
  const code = typeof error === 'object' && 'code' in error ? (error as { code: unknown }).code : undefined;
  switch (code) {
    case 'cameraDenied': return 'Motive can’t use the camera. Allow it in iOS Settings, or choose a photo from your library.';
    case 'cameraUnavailable': return 'The camera isn’t available. Choose a photo from your library, or describe the meal.';
    case 'photoFailed': return 'Couldn’t save that photo. Try again, or describe the meal.';
    case 'recordWritesBlocked': return 'Saving is paused while your data is erased.';
    case 'lastItem': return 'An entry needs at least one item. Delete the entry instead.';
    case 'invalidTime': return 'Enter a time like 13:05 that isn’t in the future.';
    case 'noItems': return 'Add an item before you confirm.';
    case 'notFound': return 'That meal no longer exists.';
    case 'dialFailed': case 'regionNotSet': return 'Couldn’t start the call. Dial the number in the Phone app.';
    case 'readFailed': case 'invalidRows': return 'Couldn’t read your food log. Your record hasn’t been changed.';
    default: return 'Not saved. Nothing was changed. Try again.';
  }
}

// ---- Drafts ----

export function draftProgress(draft: FoodDraft, online: boolean): FoodProgressViewModel | null {
  const offline: FoodProgressViewModel = { kind: 'failed', title: 'Couldn’t process yet', detail: offlineText, action: 'retry' };
  switch (draft.state) {
    case 'reviewReady': case 'discardPending': return null;
    case 'captured': return { kind: 'waiting', title: 'Saved, not sent yet', detail: 'Your meal is safe on this iPhone.', action: 'retry' };
    case 'awaitingConsent': return {
      kind: 'consent', title: 'Waiting for food recognition',
      detail: 'Your meal is saved as a draft. Turn on recognition to turn it into an entry.', action: 'enableRecognition',
    };
    case 'queued': case 'inFlight': return online || draft.state === 'inFlight'
      ? { kind: 'processing', title: 'Recognizing your meal…', detail: 'You can leave. It keeps going while Motive is open.', action: null } : offline;
    case 'couldntProcess': return online ? { ...offline, detail: failureText(draft.errorCode) } : offline;
    case 'nothingRecognized': return { kind: 'nothingRecognized', title: 'Couldn’t recognize this', detail: 'Describe it in a sentence, or discard it.', action: 'describe' };
  }
}

const mealTitle = (meal: Pick<FoodEntry, 'captureType' | 'text' | 'describedText'>) => meal.describedText ?? meal.text ?? 'Photo meal';

export function draftRow(draft: FoodDraft, online: boolean, today: string, cardFor: CardFor): FoodDraftRowViewModel {
  const progress = draftProgress(draft, online);
  const time = formatTime(draft.mealTime);
  return {
    id: draft.id, title: mealTitle(draft),
    timeText: draft.day === today ? time : `${dayTitle(draft.day, today)} · ${time}`,
    statusText: progress?.title ?? 'Ready to review', detail: progress?.detail ?? null,
    action: progress?.action === 'retry' || progress?.action === 'enableRecognition' ? progress.action : null,
    safetyCard: cardOf(draft, cardFor),
  };
}

// ---- Items ----

const perHundred = (grounding: Extract<ItemGrounding, { kind: 'direct' }>['source']) =>
  `${formatNutrient(grounding.per100g.kcal, 'kcal')} · ${formatNutrient(grounding.per100g.proteinG, 'g')} protein per 100 g`;

function amountText(item: FoodItem): string | null {
  // The portion line already is the weighed amount.
  if (item.exactAmount !== null) return null;
  if (item.portion.unit === 'ml' && item.portion.amount !== null) return `${Math.round(item.portion.amount * item.multiplier).toLocaleString()} ml`;
  const grams = acceptedGrams(item);
  return grams === null ? null : `${Math.round(grams).toLocaleString()} g`;
}

const idle: ItemRunState = { busy: false, error: null };
export function itemView(item: FoodItem, options: { removable: boolean; run?: ItemRunState }): FoodItemViewModel {
  const nutrients = itemNutrients(item);
  const run = options.run ?? idle;
  const [kcalText, proteinText] = [formatNutrient(nutrients.kcal, 'kcal'), formatNutrient(nutrients.proteinG, 'g')];
  const portionText = portionLabel(item);
  const spoken = (value: number | null, unit: string) => (value === null ? `${unit} unknown` : `${Math.round(value)} ${unit}`);
  return {
    id: item.id, name: item.name, preparation: item.preparation, portionText, amountText: amountText(item),
    kcalText, proteinText, carbsText: formatNutrient(nutrients.carbsG, 'g'), fatText: formatNutrient(nutrients.fatG, 'g'),
    accessibilityLabel: [item.name, item.preparation, portionText, spoken(nutrients.kcal, 'kcal'), spoken(nutrients.proteinG, 'grams of protein')].filter(Boolean).join(', '),
    checkReasons: effectiveCheckReasons(item).map((reason) => checkReasonText[reason]),
    assumptions: item.assumptions,
    recipeLines: item.grounding.kind === 'recipe'
      ? item.grounding.ingredients.map(({ name, grams, source }) => `${name} · ${Math.round(grams).toLocaleString()} g${source ? '' : ' · nutrients unknown'}`) : null,
    multiplier: item.exactAmount === null ? item.multiplier : null,
    exactUnit: item.portion.unit, exactAvailable: supportsExactAmount(item), exactText: item.exactAmount === null ? '' : String(item.exactAmount),
    alternatives: item.alternatives.map((alternative, index) => ({ index, name: alternative.name, detail: perHundred(alternative.source) })),
    removable: options.removable, busy: run.busy, errorText: itemRunErrorText(run.error),
  };
}

export function mealTimeView(meal: Pick<FoodDraft, 'mealTime' | 'day' | 'mealSlot'>, now: number): MealTimeViewModel {
  const date = new Date(meal.mealTime);
  // The day key is a 04:00-bounded day; the picker shows the calendar date, so an after-midnight meal says where it counts.
  const calendarDay = dayKey(new Date(meal.mealTime).setHours(12, 0, 0, 0));
  return {
    slot: meal.mealSlot, slotOptions: mealSlots.map((value) => ({ value, label: mealSlotLabels[value] })),
    dateText: formatDate(date), timeText: formatTime(meal.mealTime),
    countsOnText: calendarDay === meal.day ? null : `Counts on ${formatDay(meal.day)}`,
    canGoLater: shiftCalendarDay(meal.mealTime, 1) <= now,
  };
}

/** An item that can't be read is an unknown, so it never silently lowers a total. */
const readableTotals = (meals: readonly { items: readonly FoodItem[]; skippedCount: number }[]): NutrientTotals =>
  sumNutrients(meals.flatMap(({ items, skippedCount }) => [...items.map(itemNutrients), ...Array.from({ length: skippedCount }, () => unknownNutrients)]));
const totalsView = (totals: NutrientTotals) => ({
  kcalText: formatTotal(totals.kcal, 'kcal'), proteinText: formatTotal(totals.proteinG, 'g'),
  carbsText: formatTotal(totals.carbsG, 'g'), fatText: formatTotal(totals.fatG, 'g'), unknownText: unknownItemsText(totals),
});

export const addRunKey = (owner: FoodOwner) => `add:${owner.id}`;
export function reviewContent(data: ReviewData, context: {
  online: boolean; consent: boolean; now: number; runs: ReadonlyMap<string, ItemRunState>; cardFor: CardFor;
}): FoodReviewContent {
  const { online, runs, cardFor } = context;
  const meal: FoodDraft | FoodEntry = data.kind === 'draft' ? data.draft : data.entry;
  const owner: FoodOwner = { kind: data.kind, id: meal.id };
  const progress = data.kind === 'draft' ? draftProgress(data.draft, online) : null;
  const fragments = data.kind === 'draft' ? data.fragments : [];
  const adding = runs.get(addRunKey(owner)) ?? idle;
  const storedItems = data.items.length + data.skippedCount;
  return {
    owner, title: data.kind === 'entry' ? 'Edit entry' : progress ? 'Your meal' : 'Review your meal',
    captureType: meal.captureType, originalText: meal.text, describedText: meal.describedText,
    photoUri: data.kind === 'draft' ? data.photoUri : null, progress,
    canEditText: progress !== null && progress.kind !== 'nothingRecognized',
    items: data.items.map((item) => itemView(item, { removable: data.kind === 'draft' || storedItems > 1, run: runs.get(item.id) })),
    fragments: fragments.map(({ id, text }) => {
      const run = runs.get(id) ?? idle;
      return { id, text, busy: run.busy, errorText: itemRunErrorText(run.error) };
    }),
    totals: totalsView(readableTotals([data])),
    meal: mealTimeView(meal, context.now),
    sentenceBlockedText: !context.consent ? 'Needs food recognition turned on.' : !online ? 'Needs a connection. Portions and alternatives work offline.' : null,
    adding: { busy: adding.busy, errorText: itemRunErrorText(adding.error) },
    safetyCard: cardOf(meal, cardFor),
    confirm: data.kind === 'draft' && progress === null ? confirmState({ itemCount: data.items.length, fragmentCount: fragments.length }) : null,
    skippedText: skippedText(data.skippedCount),
  };
}

// ---- Day totals: the protein floor is the harder constraint; kcal is a target to land near (REQUIREMENT §11) ----

const progressOf = (known: number, goal: number) => Math.min(1, Math.max(0, known / goal));
const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

export function intakeView(totals: NutrientTotals, entryCount: number, targets: Targets | null): IntakeViewModel {
  const logged = entryCount > 0;
  const show = (total: PartialTotal, unit: 'kcal' | 'g') => (logged ? formatTotal(total, unit) : '—');
  const kcalLeft = targets && remainingKcal(targets.kcalTarget, totals);
  const proteinLeft = targets && targets.proteinFloorG - totals.proteinG.known;
  // A partial total is a lower bound, so what's left is "up to" and what's over is "at least".
  const kcalStatus = !logged || kcalLeft === null ? null : Math.round(kcalLeft) >= 0
    ? `${totals.kcal.unknownCount ? 'up to ' : ''}${formatNutrient(kcalLeft, 'kcal')} left`
    : `${totals.kcal.unknownCount ? 'at least ' : ''}${formatNutrient(-kcalLeft, 'kcal')} over`;
  const proteinStatus = !logged || proteinLeft === null ? null : Math.ceil(proteinLeft) > 0
    ? `${totals.proteinG.unknownCount ? 'up to ' : ''}${Math.ceil(proteinLeft).toLocaleString()} g to go` : 'floor reached';
  return {
    proteinText: show(totals.proteinG, 'g'),
    proteinDetail: join(targets && `of ${targets.proteinFloorG.toLocaleString()} g floor`, proteinStatus),
    proteinProgress: targets ? progressOf(totals.proteinG.known, targets.proteinFloorG) : 0,
    kcalText: show(totals.kcal, 'kcal'),
    kcalDetail: join(targets && `of ${targets.kcalTarget.toLocaleString()} kcal`, kcalStatus),
    kcalProgress: targets ? progressOf(totals.kcal.known, targets.kcalTarget) : 0,
    carbsText: show(totals.carbsG, 'g'), fatText: show(totals.fatG, 'g'), unknownText: logged ? unknownItemsText(totals) : null,
  };
}

function entryRow({ entry, items, skippedCount }: EntryWithItems, cardFor: CardFor): FoodEntryRowViewModel {
  const { kcalText, proteinText } = totalsView(readableTotals([{ items, skippedCount }]));
  const names = items.map((item) => item.name).join(', ');
  const title = items.length ? names : mealTitle(entry);
  const timeText = formatTime(entry.mealTime);
  return {
    id: entry.id, title, timeText, itemsText: plural(items.length, 'item'),
    kcalText: items.length ? kcalText : '—', proteinText: items.length ? proteinText : '—',
    accessibilityLabel: `${title}, ${timeText}, ${items.length ? `${kcalText.replace('≥', 'at least').replace('—', 'kcal unknown')}, protein ${proteinText.replace('≥', 'at least').replace('—', 'unknown')}` : 'nutrients unknown'}`,
    safetyCard: cardOf(entry, cardFor),
  };
}

export function fuelDayContent(data: FuelDayData, context: { today: string; online: boolean; cardFor: CardFor }): FuelDayContent {
  const { today, online, cardFor } = context;
  const pending = data.intake.pendingDraftCount;
  return {
    day: data.day, title: dayTitle(data.day, today), isToday: data.day === today,
    previousDay: shiftDay(data.day, -1), nextDay: data.day < today ? shiftDay(data.day, 1) : null,
    intake: intakeView(data.intake.totals, data.intake.entryCount, data.targets),
    pendingText: pending ? `${plural(pending, 'meal')} to review. ${pending === 1 ? 'It isn’t' : 'They aren’t'} counted yet.` : null,
    drafts: data.drafts.map((draft) => draftRow(draft, online, today, cardFor)),
    sections: mealSlots.flatMap((slot) => {
      const entries = data.entries.filter(({ entry }) => entry.mealSlot === slot);
      if (!entries.length) return [];
      return [{
        slot, title: mealSlotLabels[slot], kcalText: formatTotal(readableTotals(entries).kcal, 'kcal'),
        entries: entries.map((entry) => entryRow(entry, cardFor)),
      }];
    }),
    skippedText: skippedText(data.skippedCount),
  };
}

export function todayIntakeContent(data: TodayIntakeData): TodayIntakeContent {
  const { today, yesterday, pendingCount } = data;
  const yesterdayPending = yesterday.pendingDraftCount ? `${plural(yesterday.pendingDraftCount, 'meal')} to review` : null;
  return {
    empty: today.entryCount === 0 && today.pendingDraftCount === 0,
    intake: intakeView(today.totals, today.entryCount, data.targets),
    reviewText: pendingCount ? `${plural(pendingCount, 'meal')} to review` : null,
    todayPendingText: today.pendingDraftCount ? 'Today is pending review, so these totals aren’t complete.' : null,
    yesterdayText: yesterday.entryCount
      ? `Yesterday: ${join(formatTotal(yesterday.totals.kcal, 'kcal'), `${formatTotal(yesterday.totals.proteinG, 'g')} protein`, yesterdayPending)}`
      : yesterdayPending ? `Yesterday: ${yesterdayPending}` : 'No food was logged yesterday.',
    yesterdayDay: yesterday.day,
  };
}
