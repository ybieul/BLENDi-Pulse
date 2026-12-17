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

import { DIET_ITEM_PROBLEM_CODES } from './dietConstants';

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
  /**
   * CP-N3.3 — marcação de uma refeição que não existe na versão da dieta do
   * dia (localDate). 404. Recusa definitiva na fila do app.
   */
  mealNotFound: 'dietPlan/meal-not-found',
  /** CP-N3.3 — optionId que não existe na refeição (na versão do dia). 404. */
  optionNotFound: 'dietPlan/option-not-found',
  /** CP-N3.3 — marcar como comida uma opção sem itens nem totais. 400. */
  optionEmpty: 'dietPlan/option-empty',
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

// ─── CP-N3.3 ──────────────────────────────────────────────────────────────────

/**
 * Valores de `data.feature` no 403 'plan/pro-required' de RECURSO Pro (não de
 * cota): marcar a opção B/C no grátis manda { feature: 'diet_option' }, sem
 * `limit` — readDietQuotaErrorData devolve null e o app abre o paywall com
 * trigger pro_feature (B6 do CP-N3.2).
 */
export const DIET_PRO_FEATURE_KEYS = {
  dietOption: 'diet_option',
} as const;

export const DIET_PRO_FEATURES = [DIET_PRO_FEATURE_KEYS.dietOption] as const;
export type DietProFeature = (typeof DIET_PRO_FEATURES)[number];

/** `data` do 403 de recurso Pro da dieta. Não strict: campo novo não derruba o paywall. */
export const dietProFeatureErrorDataSchema = z.object({ feature: z.enum(DIET_PRO_FEATURES) });
export type DietProFeatureErrorData = z.infer<typeof dietProFeatureErrorDataSchema>;

/** Lê o `data` do 403 de recurso Pro da dieta; null se não for esse formato (nunca lança). */
export function readDietProFeatureErrorData(data: unknown): DietProFeatureErrorData | null {
  const parsed = dietProFeatureErrorDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * CP-N3.3 (Tarefa 0) — `data` do 404 'dietPlan/not-found' quando a conta JÁ
 * TEVE dieta: a revision atual (a da última versão, qualquer status). Conta
 * que nunca teve dieta: sem `data`. O app usa como baseRevision do próximo
 * PUT (D11) em vez de cair em "Salvar a sua por cima?" sem histórico.
 */
export const dietPlanNotFoundDataSchema = z.object({ revision: z.number().int().min(0) });
export type DietPlanNotFoundData = z.infer<typeof dietPlanNotFoundDataSchema>;

/** Revision do `data` do 404 da dieta; null sem ela (conta sem histórico ou API antiga). */
export function readDietPlanNotFoundRevision(data: unknown): number | null {
  const parsed = dietPlanNotFoundDataSchema.safeParse(data);
  return parsed.success ? parsed.data.revision : null;
}

/**
 * CP-N3.3 (Tarefa 0) — Um campo do 400 de item que não dá conta (PUT
 * /diet-plan, /saved-meals, marcação "comi"/"comi diferente", registro de
 * alimento e de refeição salva): caminho + chave de i18n e, AGORA, o código
 * do motivo (needs_density, needs_unit_weight, serving_not_found,
 * food_missing…). Nunca leva dado do alimento. `reason` é opcional: os erros
 * de schema (Zod) não têm.
 */
export const dietFieldIssueSchema = z.object({
  field: z.string(),
  message: z.string(),
  reason: z.enum(DIET_ITEM_PROBLEM_CODES).optional(),
});
export type DietFieldIssue = z.infer<typeof dietFieldIssueSchema>;

/** Lê o `errors` de um 400; descarta o que não tiver o formato (nunca lança). */
export function readDietFieldIssues(errors: unknown): DietFieldIssue[] {
  if (!Array.isArray(errors)) return [];
  return errors.flatMap(item => {
    const parsed = dietFieldIssueSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
