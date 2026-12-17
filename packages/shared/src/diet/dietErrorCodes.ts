// packages/shared/src/diet/dietErrorCodes.ts
// CP-N3.2 (risco d do CP-N3.1) — Códigos de erro de /user-foods,
// /saved-meals e /diet-plan e os valores de `data.limit` do 403 do grátis.
// Antes viviam só nos services da API; agora a API importa daqui (os
// VALORES não mudaram) e o app compara com as mesmas constantes, como já é
// com PLAN_PRO_REQUIRED_CODE (schemas/foodLogCopy.ts).
//
// Chave de i18n no app: getApiErrorTranslationKey baixa a caixa e troca "/" e
// "-" por "_" ('dietPlan/revision-conflict' → errors.dietplan_revision_conflict).

import { z } from 'zod';

/** /user-foods. */
export const USER_FOOD_ERROR_CODES = {
  invalidId: 'userFood/invalid-id',
  notFound: 'userFood/not-found',
  /** Teto total da conta (todos os planos, arquivados inclusive): 409 com data { max }. */
  totalLimit: 'userFood/total-limit',
  /** E11000 sem alimento com o clientRequestId (não deveria acontecer). */
  conflict: 'userFood/conflict',
} as const;
export type UserFoodErrorCode = (typeof USER_FOOD_ERROR_CODES)[keyof typeof USER_FOOD_ERROR_CODES];

/** /saved-meals. */
export const SAVED_MEAL_ERROR_CODES = {
  invalidId: 'savedMeal/invalid-id',
  notFound: 'savedMeal/not-found',
  /** Teto total da conta (todos os planos): 409 com data { max }. */
  totalLimit: 'savedMeal/total-limit',
  conflict: 'savedMeal/conflict',
} as const;
export type SavedMealErrorCode = (typeof SAVED_MEAL_ERROR_CODES)[keyof typeof SAVED_MEAL_ERROR_CODES];

/** /diet-plan. */
export const DIET_PLAN_ERROR_CODES = {
  /** GET sem dieta (estado vazio "Cadastre sua dieta"). */
  notFound: 'dietPlan/not-found',
  /** PUT com baseRevision diferente da atual (outro aparelho salvou/desativou). */
  revisionConflict: 'dietPlan/revision-conflict',
  /** Dois PUT/DELETE gravando ao mesmo tempo (E11000). */
  conflict: 'dietPlan/conflict',
  /** GET ?date= além de hoje + FUTURE_DATE_SLACK_DAYS. */
  dateOutOfWindow: 'dietPlan/date-out-of-window',
} as const;
export type DietPlanErrorCode = (typeof DIET_PLAN_ERROR_CODES)[keyof typeof DIET_PLAN_ERROR_CODES];

/**
 * Valores de `data.limit` no 403 'plan/pro-required' de criação no grátis
 * (o app abre o paywall com trigger quota_exhausted e mostra a cota certa).
 */
export const DIET_QUOTA_LIMIT_KEYS = {
  userFoods: 'user_foods',
  savedMeals: 'saved_meals',
} as const;

/** Lista fechada dos valores de `data.limit`. */
export const DIET_QUOTA_LIMITS = [DIET_QUOTA_LIMIT_KEYS.userFoods, DIET_QUOTA_LIMIT_KEYS.savedMeals] as const;
export type DietQuotaLimit = (typeof DIET_QUOTA_LIMITS)[number];

/**
 * `data` do 403 de cota do grátis: { limit: 'user_foods' | 'saved_meals', max }.
 * Objeto não strict (campo a mais é ignorado): um campo novo da API não
 * derruba o paywall.
 */
export const dietQuotaErrorDataSchema = z.object({
  limit: z.enum(DIET_QUOTA_LIMITS),
  max: z.number().int().min(0),
});
export type DietQuotaErrorData = z.infer<typeof dietQuotaErrorDataSchema>;

/** Lê o `data` do 403 de cota; null se não for o formato esperado (nunca lança). */
export function readDietQuotaErrorData(data: unknown): DietQuotaErrorData | null {
  const parsed = dietQuotaErrorDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
