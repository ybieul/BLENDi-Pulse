// packages/shared/src/calorieCounter.ts
// CP-N0.4a — Listas FECHADAS do domínio do contador de calorias (plano
// mestre), fonte única para os blocos seguintes (modelos, telas, eventos).
// Hoje só o catálogo de eventos (analytics/events.ts) as usa; nenhum modelo
// nem lógica ainda. Valor novo: acrescente aqui — o evento e quem mais usar
// a lista acompanham.

/** Formatos da dieta: só metas, totais por refeição, alimentos — e a mistura. */
export const DIET_FORMATS = ['goals_only', 'meal_totals', 'foods', 'mixed'] as const;
export type DietFormat = (typeof DIET_FORMATS)[number];

/** Origem da dieta: montada na mão ou importada. */
export const DIET_SOURCES = ['manual', 'import'] as const;
export type DietSource = (typeof DIET_SOURCES)[number];

/** Opção marcada numa refeição da dieta (A, B, C) ou outra coisa. */
export const MEAL_OPTIONS = ['a', 'b', 'c', 'other'] as const;
export type MealOption = (typeof MEAL_OPTIONS)[number];

/** Origens de um registro de alimento (FoodLog). */
export const FOOD_LOG_SOURCES = [
  'diet_plan',
  'manual',
  'user_food',
  'photo_ai',
  'text_ai',
  'blend',
  'saved_meal',
  'copy',
] as const;
export type FoodLogSource = (typeof FOOD_LOG_SOURCES)[number];

/** O que abriu o paywall. */
export const PAYWALL_TRIGGERS = [
  'onboarding_info',
  'first_value',
  'quota_exhausted',
  'pro_feature',
  'history_locked',
  'settings',
  'trial_reminder',
] as const;
export type PaywallTrigger = (typeof PAYWALL_TRIGGERS)[number];

/** Tipos de card de compartilhamento. */
export const SHARE_CARD_TYPES = [
  'streak',
  'achievement',
  'level',
  'recipe',
  'week',
  'day_complete',
  'protein_goal',
] as const;
export type ShareCardType = (typeof SHARE_CARD_TYPES)[number];
