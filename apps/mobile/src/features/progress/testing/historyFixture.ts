// Histórico de exemplo para os testes do Progresso (não é código do app).
import {
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  buildMealRhythm,
  localDateRange,
  nutritionHistorySchema,
  type LocalDate,
  type NutritionHistoryDay,
  type NutritionHistoryResponse,
} from '@blendi/shared';

export function historyDay(localDate: LocalDate, overrides: Partial<NutritionHistoryDay> = {}): NutritionHistoryDay {
  return {
    localDate,
    logCount: 3,
    totals: { calories: 2000, protein: 120, carbs: 200, fat: 60 },
    targets: {
      localDate, calories: 2000, protein: 150, carbs: 200, fat: 60, hydrationMl: DEFAULT_DAILY_HYDRATION_TARGET_ML,
      goal: 'Muscle', source: 'user_profile', resolution: 'day',
    },
    calorieGoal: { hit: true },
    hydrationTotalMl: 1000,
    supplementsTaken: 0,
    completenessLevel: 3,
    ...overrides,
  };
}

export function historyOf(
  from: LocalDate,
  to: LocalDate,
  day: (date: LocalDate) => Partial<NutritionHistoryDay> = () => ({}),
  extra: Partial<Omit<NutritionHistoryResponse, 'summary'>> & { summary?: Partial<NutritionHistoryResponse['summary']> } = {},
): NutritionHistoryResponse {
  const { summary: summaryExtra, ...rest } = extra;
  const days = localDateRange(from, to).map(date => historyDay(date, day(date)));
  const logged = days.filter(item => item.logCount > 0);
  const entries = logged.map(item => ({
    localDate: item.localDate,
    status: 'eaten',
    createdAt: new Date(`${item.localDate}T12:00:00.000Z`),
  }));
  return nutritionHistorySchema.parse({
    from,
    to,
    days,
    summary: {
      loggedDays: logged.length,
      goalHitDays: days.filter(item => item.calorieGoal.hit).length,
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      averages: null,
      hydration: { loggedDays: 0, totalMl: 0, averageDailyMl: null },
      mealRhythm: buildMealRhythm(entries, 'UTC', to),
      ...summaryExtra,
    },
    ...rest,
  });
}
