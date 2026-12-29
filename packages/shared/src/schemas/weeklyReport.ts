import { z } from 'zod';

import { DIET_MAP_CELL_STATUSES, type DietMapCellStatus } from '../weeklyReport/weeklyReportConstants';
import type { WeeklyCoverComparison } from '../weeklyReport/weeklyReportRules';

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

// ─── CP-N4.4 — Redesign (generatorVersion 3). Todos opcionais: relatório
// anterior não tem, e a tela some com a seção sem dado. ────────────────────

/** Um dia da semana, pelo diário (getHistory) e pela aderência da dieta. */
export interface WeeklyReportDay {
  localDate: string;
  /** Teve registro de comida que soma. */
  logged: boolean;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Metas DAQUELE dia. */
  targets: { calories: number; protein: number; hydrationMl: number };
  /** calorieGoalFor(...).hit (objetivo do dia e piso). */
  calorieGoalHit: boolean;
  hydrationMl: number;
  /** completenessLevel (0–4). */
  completenessLevel: number;
  /** Só nos dias com dieta valendo. */
  diet?: { planned: number; followed: number };
}

/** A capa: a frase (chave + parâmetros) e os 4 números. */
export interface WeeklyReportCover {
  headline: { key: string; params: Record<string, number> };
  /** CP-N4.4 — a frase do grátis (sem as regras de seção bloqueada). Não vai na resposta: a rota põe em `headline`. */
  freeHeadline?: { key: string; params: Record<string, number> };
  loggedDays: number;
  /** Média por dia registrado; null sem dia registrado. */
  avgCalories: number | null;
  avgProtein: number | null;
  /** % da dieta seguida (0–100); null sem refeição planejada. */
  dietFollowedPercent: number | null;
  /** Dias completos (nível 4): o número da capa quando não há dieta. */
  completeDays: number;
  xpEarned: number;
}

export interface WeeklyReportDietMapCell {
  status: DietMapCellStatus;
  fraction?: number;
}

/** Mapa da dieta (weeklyDietMap) + o resumo da semana (dietAdherenceSummary). */
export interface WeeklyReportDietMap {
  meals: Array<{ id: string; name: string; time: string | null }>;
  cells: WeeklyReportDietMapCell[][];
  adherence: {
    planned: number;
    followed: number;
    eaten: number;
    partial: number;
    deviated: number;
    skipped: number;
    unmarked: number;
    followedPercent: number | null;
  };
}

/** Melhor dia (weeklyBestDay): o dia e o motivo em itens. */
export interface WeeklyReportBestDayByGoals {
  localDate: string;
  goalsHit: number;
  reason: {
    meals?: { followed: number; planned: number };
    calorieInRange?: boolean;
    proteinG?: number;
    waterMl?: number;
  };
}

/** Suplementos por id, pelo histórico do stack (supplementDaySeries). */
export interface WeeklyReportSupplementItems {
  stackSize: number;
  items: Array<{ supplementId: string; name: string; taken: number; partial: number; eligible: number }>;
}

export interface WeeklyReportData {
  nutrition: WeeklyReportNutrition;
  hydration: WeeklyReportHydration;
  supplements: WeeklyReportSupplements;
  gamification: WeeklyReportGamification;
  // CP-N4.4
  days?: WeeklyReportDay[];
  cover?: WeeklyReportCover;
  /** null = nenhuma refeição planejada na semana. */
  dietMap?: WeeklyReportDietMap | null;
  /** null = nenhum dia com meta batida. */
  bestDayByGoals?: WeeklyReportBestDayByGoals | null;
  supplementItems?: WeeklyReportSupplementItems;
  /** % das kcal que vieram de blends; null sem blend. */
  blendCaloriesShare?: number | null;
}

export interface WeeklyReportComparison {
  avgProteinPerDayDeltaPercent: number;
  avgDailyMlDeltaPercent: number;
  adherenceRateDeltaPercent: number;
  /**
   * CP-N4.5 — os 4 números da capa contra a semana anterior (mesma versão do
   * gerador). Opcional: comparação gravada antes do CP-N4.5 não tem (a rota
   * completa na leitura).
   */
  cover?: WeeklyCoverComparison;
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
// e com só avgProteinPerDayDeltaPercent (CP-N4.5: e a da capa) na comparação. O app tipa por aqui.


const localDateTextSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTimeSchema = z.string().datetime({ offset: true });

// CP-N4.4 — Peças do redesign na resposta. Opcionais: relatório antigo não
// tem, e no grátis os dados das seções bloqueadas não vão (os de água e da
// dieta saem também de cada dia).
const weeklyReportDaySchema = z.object({
  localDate: localDateTextSchema,
  logged: z.boolean(),
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  targets: z.object({ calories: z.number(), protein: z.number(), hydrationMl: z.number().optional() }),
  calorieGoalHit: z.boolean(),
  hydrationMl: z.number().optional(),
  completenessLevel: z.number().int().optional(),
  diet: z.object({ planned: z.number().int(), followed: z.number().int() }).optional(),
});
export type WeeklyReportDayResponse = z.infer<typeof weeklyReportDaySchema>;

const weeklyReportCoverSchema = z.object({
  headline: z.object({ key: z.string(), params: z.record(z.number()) }),
  loggedDays: z.number().int(),
  avgCalories: z.number().nullable(),
  avgProtein: z.number().nullable(),
  dietFollowedPercent: z.number().nullable(),
  completeDays: z.number().int(),
  xpEarned: z.number(),
});
export type WeeklyReportCoverResponse = z.infer<typeof weeklyReportCoverSchema>;

const weeklyReportDietMapSchema = z.object({
  meals: z.array(z.object({ id: z.string(), name: z.string(), time: z.string().nullable() })),
  // Estado novo de uma API mais nova vira "sem dieta" (ponto apagado) em vez de derrubar o cache.
  cells: z.array(z.array(z.object({ status: z.enum(DIET_MAP_CELL_STATUSES).catch('noDiet'), fraction: z.number().optional() }))),
  adherence: z.object({
    planned: z.number().int(),
    followed: z.number().int(),
    eaten: z.number().int(),
    partial: z.number().int(),
    deviated: z.number().int(),
    skipped: z.number().int(),
    unmarked: z.number().int(),
    followedPercent: z.number().nullable(),
  }),
});
export type WeeklyReportDietMapResponse = z.infer<typeof weeklyReportDietMapSchema>;

const weeklyReportBestDaySchema = z.object({
  localDate: localDateTextSchema,
  goalsHit: z.number().int(),
  reason: z.object({
    meals: z.object({ followed: z.number().int(), planned: z.number().int() }).optional(),
    calorieInRange: z.boolean().optional(),
    proteinG: z.number().optional(),
    waterMl: z.number().optional(),
  }),
});
export type WeeklyReportBestDayResponse = z.infer<typeof weeklyReportBestDaySchema>;

const weeklyReportSupplementItemsSchema = z.object({
  stackSize: z.number().int(),
  items: z.array(
    z.object({
      supplementId: z.string(),
      name: z.string(),
      taken: z.number().int(),
      partial: z.number().int(),
      eligible: z.number().int(),
    })
  ),
});
export type WeeklyReportSupplementItemsResponse = z.infer<typeof weeklyReportSupplementItemsSchema>;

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
    // CP-N4.4
    days: z.array(weeklyReportDaySchema).optional(),
    cover: weeklyReportCoverSchema.optional(),
    dietMap: weeklyReportDietMapSchema.nullable().optional(),
    bestDayByGoals: weeklyReportBestDaySchema.nullable().optional(),
    supplementItems: weeklyReportSupplementItemsSchema.optional(),
    blendCaloriesShare: z.number().nullable().optional(),
  }),
  previousWeekComparison: z
    .object({
      avgProteinPerDayDeltaPercent: z.number(),
      // CP-N4.5 — os 4 números da capa (null = sem comparação para aquele número).
      cover: z
        .object({
          avgCaloriesDeltaPercent: z.number().nullable(),
          dietFollowedDeltaPoints: z.number().nullable(),
          avgProteinDeltaPercent: z.number().nullable(),
          xpEarnedDeltaPercent: z.number().nullable(),
        })
        .optional(),
    })
    .optional(),
  createdAt: isoDateTimeSchema,
  /**
   * CP-N4.4 — Seções que a conta não vê (grátis): os dados delas não vêm.
   * Texto (não enum): uma seção nova de uma API mais nova não derruba o app.
   * Ausente = nada bloqueado (Pro, ou API anterior).
   */
  lockedSections: z.array(z.string()).optional(),
});
export type WeeklyReportResponse = z.infer<typeof weeklyReportResponseSchema>;

/** GET /weekly-reports/dates: as semanas que a conta pode abrir, da mais antiga para a mais nova. */
export const weeklyReportDatesSchema = z.object({ dates: z.array(localDateTextSchema) });
export type WeeklyReportDatesResponse = z.infer<typeof weeklyReportDatesSchema>;

/** GET /weekly-reports/latest: o último relatório, ou a próxima data de geração. */
export const latestWeeklyReportSchema = z.discriminatedUnion('hasReport', [
  z.object({ hasReport: z.literal(false), nextReportDate: isoDateTimeSchema }),
  weeklyReportResponseSchema.extend({ hasReport: z.literal(true) }),
]);
export type LatestWeeklyReportResponse = z.infer<typeof latestWeeklyReportSchema>;
