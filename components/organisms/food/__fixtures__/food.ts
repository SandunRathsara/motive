import type { FoodDraftRowViewModel, FoodEntryRowViewModel, FoodItemViewModel, FoodProgressViewModel, FoodReviewActions, FoodReviewContent, IntakeViewModel } from '@/features/food/food.types';
import type { EscalationCardViewModel } from '@/features/safety';

/** Test builders for the food view models. Values mirror what the food hooks produce. */

export const item = (overrides: Partial<FoodItemViewModel> = {}): FoodItemViewModel => ({
  id: 'rice', name: 'Rice', preparation: 'boiled', portionText: '1 bowl', amountText: '350 g',
  kcalText: '455 kcal', proteinText: '9 g', carbsText: '99 g', fatText: '1 g',
  accessibilityLabel: 'Rice, boiled, 1 bowl, 455 kcal, 9 grams of protein',
  checkReasons: [], assumptions: [], recipeLines: null, multiplier: 1, exactUnit: 'g', exactAvailable: true, exactText: '',
  alternatives: [{ index: 0, name: 'Brown rice', detail: '123 kcal · 3 g protein per 100 g' }],
  removable: true, busy: false, errorText: null, ...overrides,
});

export const reviewActions = (): jest.Mocked<FoodReviewActions> => ({
  setMultiplier: jest.fn(), setExactAmount: jest.fn(), swapItem: jest.fn(), clarifyItem: jest.fn().mockResolvedValue(true),
  removeItem: jest.fn(), addItem: jest.fn().mockResolvedValue(true), clarifyFragment: jest.fn().mockResolvedValue(true), dropFragment: jest.fn(),
  setSlot: jest.fn(), shiftDay: jest.fn(), setTime: jest.fn().mockResolvedValue(true), editText: jest.fn().mockResolvedValue(true),
  describe: jest.fn().mockResolvedValue(true), retry: jest.fn(), safetyAction: jest.fn(),
});

export const progress = (overrides: Partial<FoodProgressViewModel> = {}): FoodProgressViewModel => ({
  kind: 'processing', title: 'Recognizing your meal…', detail: 'You can leave. It keeps going while Motive is open.', action: null, ...overrides,
});

export const review = (overrides: Partial<FoodReviewContent> = {}): FoodReviewContent => ({
  owner: { kind: 'draft', id: 'draft-1' }, title: 'Review your meal', captureType: 'sentence', originalText: 'a bowl of rice', describedText: null,
  photoUri: null, progress: null, canEditText: false, items: [item()], fragments: [],
  totals: { kcalText: '455 kcal', proteinText: '9 g', carbsText: '99 g', fatText: '1 g', unknownText: null },
  meal: {
    slot: 'lunch', dateText: 'Tue 8 Dec', timeText: '13:05', countsOnText: null, canGoLater: false,
    slotOptions: [{ value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }, { value: 'snack', label: 'Snack' }],
  },
  sentenceBlockedText: null, adding: { busy: false, errorText: null }, safetyCard: null,
  confirm: { label: 'Confirm', enabled: true, hint: null }, skippedText: null, ...overrides,
});

export const intake = (overrides: Partial<IntakeViewModel> = {}): IntakeViewModel => ({
  proteinText: '86 g', proteinDetail: 'of 144 g floor · 58 g to go', proteinProgress: 0.6,
  kcalText: '1,240 kcal', kcalDetail: 'of 2,250 kcal · 1,010 kcal left', kcalProgress: 0.55,
  carbsText: '120 g', fatText: '40 g', unknownText: null, ...overrides,
});

export const draftRow = (overrides: Partial<FoodDraftRowViewModel> = {}): FoodDraftRowViewModel => ({
  id: 'draft-1', title: 'Photo meal', timeText: '13:05', statusText: 'Ready to review', detail: null, action: null, safetyCard: null, ...overrides,
});

export const entryRow = (overrides: Partial<FoodEntryRowViewModel> = {}): FoodEntryRowViewModel => ({
  id: 'entry-1', title: 'Rice, Chicken', timeText: '08:10', itemsText: '2 items', kcalText: '620 kcal', proteinText: '41 g',
  accessibilityLabel: 'Rice, Chicken, 08:10, 620 kcal, protein 41 g', safetyCard: null, ...overrides,
});

export const safetyCard = (overrides: Partial<EscalationCardViewModel> = {}): EscalationCardViewModel => ({
  sign: 'chestPain', tier: 'urgent', text: 'Get help now.',
  actions: [{ id: 'callEmergency', label: 'Call emergency services' }, { id: 'notWhatIMeant', label: 'That’s not what I meant' }], ...overrides,
});
