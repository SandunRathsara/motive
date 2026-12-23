import type { DayIntake } from '@/lib/contracts/day-intake';
import { getNutritionCoachingContext } from './nutrition.coaching';
import type { NutritionContext, NutritionDay } from './services/nutrition-context';
import { nutritionReads } from './services/nutrition-reads';

const day = (date: string, status: NutritionDay['status'], kcal: number, protein: { known: number; unknownCount: number }): NutritionDay => ({
  day: date, status, reasons: status === 'logged' ? [] : [status], kcal, mark: null, targetKcal: 2250, proteinFloorG: 144, intake: { totals: { proteinG: protein } } as DayIntake,
});
const days = [
  day('2026-11-18', 'logged', 2300, { known: 150, unknownCount: 1 }), day('2026-11-19', 'logged', 2100, { known: 90, unknownCount: 1 }),
  day('2026-11-20', 'noEntries', 0, { known: 0, unknownCount: 0 }), day('2026-11-21', 'notFullyLogged', 400, { known: 20, unknownCount: 0 }),
  day('2026-11-22', 'logged', 1200, { known: 70, unknownCount: 0 }),
];
const evidence = { loggedDays: 11, weighIns: 5, firstWeekWeighIns: 2, lastWeekWeighIns: 2 };

test('unknown days stay unknown, today is open, and an insufficient estimate is never a number', async () => {
  const context = { today: '2026-11-22', estimate: { status: 'insufficient', ...evidence }, reviews: [], readDays: async () => days } as unknown as NutritionContext;
  jest.spyOn(nutritionReads, 'withContext').mockImplementation(async (work) => work(context));
  expect(await getNutritionCoachingContext({ from: '2026-11-18', to: '2026-11-22' })).toEqual({
    loggedDays: [
      { day: '2026-11-18', logged: true }, { day: '2026-11-19', logged: true }, { day: '2026-11-20', logged: null },
      { day: '2026-11-21', logged: false }, { day: '2026-11-22', logged: null },
    ],
    expenditureKcal: null, insufficient: '11 of 14 Logged Days, 5 of 8 weigh-ins',
    adherence: 'Average 2,200 kcal logged against an average target of 2,250 kcal, over 2 Logged Days. Protein floor reached on 1, unknown on 1',
    lastReview: null,
  });
  jest.restoreAllMocks();
});
