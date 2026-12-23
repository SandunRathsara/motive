import type { MealSlot } from '@/lib/contracts/day-intake';
import type { EscalationAction, EscalationCardViewModel } from '@/features/safety';
import type { CaptureType, FoodOwner } from './food.schemas';

/** Every number is already formatted; unknown is "—" and a partial total starts with "≥" (FOOD-4). */
export type Loadable<Content> = { status: 'loading' } | { status: 'error'; retry: () => void } | ({ status: 'ready' } & Content);

export interface FoodItemViewModel {
  id: string;
  name: string;
  preparation: string | null;
  /** "1½ × 1 bowl", or "180 g" for an exact amount. */
  portionText: string;
  /** "525 g"; null when the amount is unknown or already the portion text. */
  amountText: string | null;
  kcalText: string;
  proteinText: string;
  carbsText: string;
  fatText: string;
  /** One spoken sentence for VoiceOver: name, portion, kcal, protein. */
  accessibilityLabel: string;
  /** Plain reasons behind the Check badge; empty means no badge (FOOD-6). */
  checkReasons: string[];
  assumptions: string[];
  /** The typical recipe of a Recipe Estimate, one line per ingredient; null for a direct match. */
  recipeLines: string[] | null;
  /** Null while an exact amount is in use. */
  multiplier: number | null;
  exactUnit: 'g' | 'ml';
  /** False when a weighed amount could not be turned into nutrients. */
  exactAvailable: boolean;
  exactText: string;
  /** `index` identifies the alternative in `swapItem`. */
  alternatives: { index: number; name: string; detail: string }[];
  /** False for the last item of a confirmed entry; delete the entry instead. */
  removable: boolean;
  /** A clarification of this item is running. */
  busy: boolean;
  errorText: string | null;
}

export type FoodProgressKind = 'processing' | 'waiting' | 'consent' | 'failed' | 'nothingRecognized';
export interface FoodProgressViewModel {
  kind: FoodProgressKind;
  title: string;
  detail: string;
  /** Retry is always offered for a technical failure; consent replaces it with Enable recognition (FOOD-2). */
  action: 'retry' | 'enableRecognition' | 'describe' | null;
}

export interface FoodTotalsViewModel {
  kcalText: string;
  proteinText: string;
  carbsText: string;
  fatText: string;
  /** "1 item unknown"; null when every value is known. */
  unknownText: string | null;
}

export interface MealTimeViewModel {
  slot: MealSlot;
  slotOptions: { value: MealSlot; label: string }[];
  /** Local calendar date of the meal, "Tue 8 Dec". */
  dateText: string;
  /** 24-hour "13:05". */
  timeText: string;
  /** "Counts on Mon 7 Dec" when the 04:00 boundary moves it to another day; null otherwise. */
  countsOnText: string | null;
  canGoLater: boolean;
}

export interface FoodReviewContent {
  owner: FoodOwner;
  title: string;
  captureType: CaptureType;
  originalText: string | null;
  describedText: string | null;
  /** Present for a photo draft only; a confirmed entry has no photo (FOOD-9). */
  photoUri: string | null;
  /** What the draft is waiting for; null once its items can be reviewed. */
  progress: FoodProgressViewModel | null;
  /** The sentence or caption can still be edited, which re-queues recognition. */
  canEditText: boolean;
  items: FoodItemViewModel[];
  fragments: { id: string; text: string; busy: boolean; errorText: string | null }[];
  totals: FoodTotalsViewModel;
  meal: MealTimeViewModel;
  /** Why clarify and add-by-sentence are unavailable (offline, no consent); null when they work. */
  sentenceBlockedText: string | null;
  adding: { busy: boolean; errorText: string | null };
  safetyCard: EscalationCardViewModel | null;
  /** Null for a confirmed entry and for a draft that isn't ready for review. */
  confirm: { label: string; enabled: boolean; hint: string | null } | null;
  /** Rows that couldn't be read (DATA-6). */
  skippedText: string | null;
}
/** `missing`: the meal was deleted or discarded, so trying again can't help. */
export type FoodReviewViewModel = Loadable<FoodReviewContent> | { status: 'missing' };

/** Booleans resolve true only after the commit; a false result has set `errorText`. */
export interface FoodReviewActions {
  setMultiplier(itemId: string, multiplier: number): void;
  /** Null clears the exact amount and returns to the multiplier. */
  setExactAmount(itemId: string, amount: number | null): void;
  /** `name` is the alternative as shown, so a second tap can't swap it back. */
  swapItem(itemId: string, alternativeIndex: number, name: string): void;
  clarifyItem(itemId: string, text: string): Promise<boolean>;
  removeItem(itemId: string): void;
  addItem(text: string): Promise<boolean>;
  clarifyFragment(fragmentId: string, text: string): Promise<boolean>;
  dropFragment(fragmentId: string): void;
  setSlot(slot: MealSlot): void;
  shiftDay(days: 1 | -1): void;
  /** False when the text isn't a valid 24-hour time or lies in the future. */
  setTime(text: string): Promise<boolean>;
  editText(text: string): Promise<boolean>;
  describe(text: string): Promise<boolean>;
  retry(): void;
  safetyAction(action: EscalationAction): void;
}

export interface FoodCaptureViewModel {
  /** `caption` follows a saved photo: the draft is already in the record. */
  step: 'choose' | 'describe' | 'caption';
  busy: boolean;
  errorText: string | null;
  photoUri: string | null;
}
export interface FoodCaptureActions {
  takePhoto(): void;
  choosePhoto(): void;
  startDescribe(): void;
  backToChoose(): void;
  /** Sentence for `describe`, optional caption for `caption`. */
  submit(text: string): void;
  discard(): void;
}

export interface FoodDraftRowViewModel {
  id: string;
  title: string;
  timeText: string;
  statusText: string;
  detail: string | null;
  /** The row's one inline action besides opening it; drafts ready for review have none. */
  action: 'retry' | 'enableRecognition' | null;
  safetyCard: EscalationCardViewModel | null;
}
export interface FoodEntryRowViewModel {
  id: string;
  title: string;
  timeText: string;
  itemsText: string;
  kcalText: string;
  proteinText: string;
  accessibilityLabel: string;
  safetyCard: EscalationCardViewModel | null;
}

/** Intake against the plan. The protein floor reads first; kcal is a target to land near (REQUIREMENT §11). */
export interface IntakeViewModel {
  proteinText: string;
  /** "of 144 g floor · 58 g to go". */
  proteinDetail: string;
  proteinProgress: number;
  kcalText: string;
  /** "of 2,250 kcal · 1,010 kcal left", or "120 kcal over". Never a warning. */
  kcalDetail: string;
  kcalProgress: number;
  carbsText: string;
  fatText: string;
  unknownText: string | null;
}

export interface FuelDayContent {
  day: string;
  /** "Today", "Yesterday" or "Tue 8 Dec". */
  title: string;
  isToday: boolean;
  previousDay: string;
  nextDay: string | null;
  intake: IntakeViewModel;
  /** "1 meal to review. It isn't counted yet."; null when nothing is pending for the day. */
  pendingText: string | null;
  drafts: FoodDraftRowViewModel[];
  sections: { slot: MealSlot; title: string; kcalText: string; entries: FoodEntryRowViewModel[] }[];
  skippedText: string | null;
}
export type FuelDayViewModel = Loadable<FuelDayContent>;

export interface TodayIntakeContent {
  /** An empty new day shows yesterday instead of a row of zeros (TODAY-6). */
  empty: boolean;
  intake: IntakeViewModel;
  /** "2 meals to review"; null when no draft is pending on any day. */
  reviewText: string | null;
  /** The pending-review flag for today itself. */
  todayPendingText: string | null;
  /** "Yesterday: 2,140 kcal · 132 g protein"; used only when `empty`. */
  yesterdayText: string;
  /** The day key `yesterdayText` opens in Fuel (TODAY-4). */
  yesterdayDay: string;
}
export type TodayIntakeViewModel = Loadable<TodayIntakeContent>;
export interface FoodUndoViewModel { label: string; accessibilityLabel: string; deadlineMs: number }
