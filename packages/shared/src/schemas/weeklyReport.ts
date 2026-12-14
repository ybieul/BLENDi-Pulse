import { z } from 'zod';

export interface WeeklyReportBestDay {
  date: string;
  proteinAmount: number;
}

export interface WeeklyReportHighlightRecipe {
  name: string;
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
  rating?: number;
}

export interface WeeklyReportNutrition {
  blendCount: number;
  avgProteinPerDay: number;
  proteinGoalHitDays: number;
  calorieGoalHitDays: number;
  bestDay: WeeklyReportBestDay;
  highlightRecipe?: WeeklyReportHighlightRecipe;
  // CP-N1.4c — pelo diário (FoodLog), médias por DIA REGISTRADO (dia com pelo
  // menos um registro de comida que soma). Opcionais: relatório anterior ao
  // CP-N1.4c não tem.
  loggedDays?: number;
  avgCalories?: number;
  avgCarbs?: number;
  avgFat?: number;
}

export interface WeeklyReportHydration {
  totalMl: number;
  avgDailyMl: number;
  goalHitDays: number;
  dailyBreakdown: number[];
}

export interface WeeklyReportSupplements {
  adherenceRate: number;
  perfectDays: number;
  bySupplementName: Record<string, number>;
  topSupplement: string;
  bottomSupplement: string;
}

export interface WeeklyReportGamification {
  xpEarned: number;
  currentLevel: number;
  missionsCompleted: number;
  blendDaysInWeek: number;
  currentStreak: number;
  streakBrokenOnDate?: string;
  levelUpOccurred: boolean;
  /** CP-N1.4c — dias da semana com registro elegível (ActivityDay). Opcional: relatório antigo não tem. */
  activeDaysInWeek?: number;
}

export interface WeeklyReportData {
  nutrition: WeeklyReportNutrition;
  hydration: WeeklyReportHydration;
  supplements: WeeklyReportSupplements;
  gamification: WeeklyReportGamification;
}

export interface WeeklyReportComparison {
  avgProteinPerDayDeltaPercent: number;
  avgDailyMlDeltaPercent: number;
  adherenceRateDeltaPercent: number;
}

export interface WeeklyReportSummary {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  isProAtGeneration: boolean;
  data: WeeklyReportData;
  previousWeekComparison?: WeeklyReportComparison;
  createdAt: string;
}

// ─── CP-N2.1 — Resposta das rotas /weekly-reports (Zod) ─────────────────────
// As interfaces acima são o documento GUARDADO; a API responde com um recorte
// (serializeWeeklyReport, apps/api/src/controllers/weeklyReport.controller.ts)
// sem calorieGoalHitDays, bySupplementName, blendDaysInWeek, isProAtGeneration
// e com só avgProteinPerDayDeltaPercent na comparação. O app tipa por aqui.


const localDateTextSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTimeSchema = z.string().datetime({ offset: true });

export const weeklyReportResponseSchema = z.object({
  id: z.string(),
  weekStartDate: localDateTextSchema,
  weekEndDate: localDateTextSchema,
  data: z.object({
    nutrition: z.object({
      blendCount: z.number().int(),
      avgProteinPerDay: z.number(),
      proteinGoalHitDays: z.number().int(),
      bestDay: z.object({ date: z.string(), proteinAmount: z.number() }),
      highlightRecipe: z
        .object({
          name: z.string(),
          protein: z.number(),
          carbs: z.number(),
          fat: z.number(),
          calories: z.number(),
          rating: z.number().nullable().optional(),
        })
        .nullable()
        .optional(),
      loggedDays: z.number().int().optional(),
      avgCalories: z.number().optional(),
      avgCarbs: z.number().optional(),
      avgFat: z.number().optional(),
    }),
    hydration: z.object({
      totalMl: z.number(),
      avgDailyMl: z.number(),
      goalHitDays: z.number().int(),
      dailyBreakdown: z.array(z.number()),
    }),
    supplements: z.object({
      adherenceRate: z.number(),
      perfectDays: z.number().int(),
      topSupplement: z.string(),
      bottomSupplement: z.string(),
    }),
    gamification: z.object({
      xpEarned: z.number(),
      currentLevel: z.number().int(),
      missionsCompleted: z.number().int(),
      currentStreak: z.number().int(),
      streakBrokenOnDate: z.string().nullable().optional(),
      levelUpOccurred: z.boolean(),
      activeDaysInWeek: z.number().int().optional(),
    }),
  }),
  previousWeekComparison: z.object({ avgProteinPerDayDeltaPercent: z.number() }).optional(),
  createdAt: isoDateTimeSchema,
});
export type WeeklyReportResponse = z.infer<typeof weeklyReportResponseSchema>;

/** GET /weekly-reports/latest: o último relatório, ou a próxima data de geração. */
export const latestWeeklyReportSchema = z.discriminatedUnion('hasReport', [
  z.object({ hasReport: z.literal(false), nextReportDate: isoDateTimeSchema }),
  weeklyReportResponseSchema.extend({ hasReport: z.literal(true) }),
]);
export type LatestWeeklyReportResponse = z.infer<typeof latestWeeklyReportSchema>;
