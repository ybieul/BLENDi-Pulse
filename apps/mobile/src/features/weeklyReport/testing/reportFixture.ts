// CP-N4.4 — Relatório de teste no formato da API (versão 3), Pro ou cortado
// do grátis (como o controller corta: sem mapa, melhor dia e suplementos, com
// água, suplementos e gamificação zerados e lockedSections).
import { DAYS_PER_WEEK, DEFAULT_DAILY_HYDRATION_TARGET_ML, addDays, type LocalDate, type WeeklyReportResponse } from '@blendi/shared';

/** Meta de água do dia (a padrão do shared) e o que foi bebido nos dias registrados. */
const WATER = DEFAULT_DAILY_HYDRATION_TARGET_ML;

export const WEEK = '2026-12-21' as LocalDate;
export const PREVIOUS_WEEK = '2026-12-14' as LocalDate;

type Day = NonNullable<WeeklyReportResponse['data']['days']>[number];

function day(index: number, logged: boolean): Day {
  return {
    localDate: addDays(WEEK, index),
    logged,
    calories: logged ? 2050 : 0,
    protein: logged ? 130 : 0,
    carbs: logged ? 220 : 0,
    fat: logged ? 70 : 0,
    targets: { calories: 2000, protein: 140, hydrationMl: WATER },
    calorieGoalHit: logged,
    hydrationMl: logged ? WATER : 0,
    completenessLevel: logged ? 3 : 0,
    diet: { planned: 3, followed: logged ? 3 : 0 },
  };
}

export function proReport(weekStart: LocalDate = WEEK, overrides: Partial<WeeklyReportResponse['data']> = {}): WeeklyReportResponse {
  const days = Array.from({ length: DAYS_PER_WEEK }, (_, index) => ({ ...day(index, index !== 6), localDate: addDays(weekStart, index) }));
  return {
    id: `report-${weekStart}`,
    createdAt: '2026-12-28T13:00:00.000Z',
    weekStartDate: weekStart,
    weekEndDate: addDays(weekStart, DAYS_PER_WEEK - 1),
    data: {
      nutrition: {
        blendCount: 4,
        avgProteinPerDay: 130,
        proteinGoalHitDays: 2,
        bestDay: { date: addDays(weekStart, 2), proteinAmount: 150 },
        loggedDays: 6,
        avgCalories: 2050,
      },
      hydration: { totalMl: WATER * 6, avgDailyMl: WATER, goalHitDays: 6, dailyBreakdown: [WATER, WATER, WATER, WATER, WATER, WATER, 0] },
      supplements: { adherenceRate: 0.75, perfectDays: 3, topSupplement: 'Creatina', bottomSupplement: 'Ômega 3' },
      gamification: { xpEarned: 340, currentLevel: 7, missionsCompleted: 9, currentStreak: 42, levelUpOccurred: false, activeDaysInWeek: 6 },
      days,
      cover: {
        headline: { key: 'steady', params: { days: 6, total: 7 } },
        loggedDays: 6,
        avgCalories: 2050,
        avgProtein: 130,
        dietFollowedPercent: 85.7,
        completeDays: 6,
        xpEarned: 340,
      },
      dietMap: {
        meals: [
          { id: 'breakfast', name: 'Café da manhã', time: '07:30' },
          { id: 'lunch', name: 'Almoço', time: '12:30' },
        ],
        cells: [
          [
            { status: 'eaten' },
            { status: 'partial', fraction: 0.5 },
            { status: 'deviated' },
            { status: 'skipped' },
            { status: 'unmarked' },
            { status: 'eaten' },
            { status: 'noDiet' },
          ],
          [
            { status: 'eaten' },
            { status: 'eaten' },
            { status: 'notPlanned' },
            { status: 'eaten' },
            { status: 'eaten' },
            { status: 'eaten' },
            { status: 'noDiet' },
          ],
        ],
        adherence: { planned: 12, followed: 9, eaten: 8, partial: 1, deviated: 1, skipped: 1, unmarked: 1, followedPercent: 75 },
      },
      bestDayByGoals: {
        localDate: addDays(weekStart, 2),
        goalsHit: 3,
        reason: { meals: { followed: 3, planned: 3 }, calorieInRange: true, proteinG: 150 },
      },
      supplementItems: {
        stackSize: 2,
        items: [
          { supplementId: 'creatine', name: 'Creatina', taken: 6, partial: 0, eligible: 7 },
          { supplementId: 'omega', name: 'Ômega 3', taken: 3, partial: 0, eligible: 4 },
        ],
      },
      blendCaloriesShare: 0.2,
      ...overrides,
    },
  };
}

/** O que a API manda ao grátis (o corte do controller). */
export function freeReport(weekStart: LocalDate = WEEK): WeeklyReportResponse {
  const full = proReport(weekStart);
  const data = { ...full.data };
  delete data.dietMap;
  delete data.bestDayByGoals;
  delete data.supplementItems;
  return {
    ...full,
    data: {
      ...data,
      days: (data.days ?? []).map(day => ({
        localDate: day.localDate,
        logged: day.logged,
        calories: day.calories,
        protein: day.protein,
        carbs: day.carbs,
        fat: day.fat,
        calorieGoalHit: day.calorieGoalHit,
        targets: { calories: day.targets.calories, protein: day.targets.protein },
      })),
      hydration: { totalMl: 0, avgDailyMl: 0, goalHitDays: 0, dailyBreakdown: [0, 0, 0, 0, 0, 0, 0] },
      supplements: { adherenceRate: 0, perfectDays: 0, topSupplement: '', bottomSupplement: '' },
      gamification: { xpEarned: 0, currentLevel: 1, missionsCompleted: 0, currentStreak: 0, levelUpOccurred: false },
    },
    lockedSections: ['dietMap', 'bestDay', 'water', 'supplements', 'gamification'],
  };
}
