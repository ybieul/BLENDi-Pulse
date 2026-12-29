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

/**
 * CP-R1 (ajuste 10) — De onde a pessoa copiou (meal_logged {source:'copy'}):
 * o "Copiar de outro dia" do painel "+" ou o "Copiar" do Diário.
 */
export const MEAL_COPY_ENTRIES = ['register', 'diary'] as const;
export type MealCopyEntry = (typeof MEAL_COPY_ENTRIES)[number];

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

// ─── CP-N1.1 — registro de refeições (FoodLog) e meta do dia ─────────────────

/** Momento do dia de um registro (lanche da manhã, ceia...). */
export const MEAL_SLOTS = [
  'breakfast',
  'morning_snack',
  'lunch',
  'afternoon_snack',
  'dinner',
  'supper',
  'other',
] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

/** Situação de um registro: comido, pulado (dieta) ou fora do plano. */
export const FOOD_LOG_STATUSES = ['eaten', 'skipped', 'deviated'] as const;
export type FoodLogStatus = (typeof FOOD_LOG_STATUSES)[number];

/** Unidades de quantidade de um item. */
export const FOOD_UNITS = ['g', 'ml', 'oz', 'fl_oz', 'cup', 'tbsp', 'tsp', 'unit', 'slice', 'serving'] as const;
export type FoodUnit = (typeof FOOD_UNITS)[number];

/**
 * De onde veio a meta gravada de um dia (DailyTarget). 'user_profile' = modo
 * "O BLENDi calcula"; CP-N3.4: 'diet_plan' (seguir a minha dieta) e 'manual'
 * (definir manualmente). Lista só cresce (aditivo).
 */
export const DAILY_TARGET_SOURCES = ['user_profile', 'diet_plan', 'manual'] as const;
export type DailyTargetSource = (typeof DAILY_TARGET_SOURCES)[number];

// ─── CP-N1.2 — blend no diário ───────────────────────────────────────────────

/**
 * Quanto do blend a pessoa bebeu (a tela "Quanto você bebeu?" é do bloco 2;
 * até lá o app manda sempre 1). O BlendLog guarda a receita cheia; o FoodLog,
 * a parte bebida (valores × fração).
 */
export const BLEND_PORTION_FRACTIONS = [0.25, 0.5, 0.75, 1] as const;
export type BlendPortionFraction = (typeof BLEND_PORTION_FRACTIONS)[number];

export function isBlendPortionFraction(value: unknown): value is BlendPortionFraction {
  return (BLEND_PORTION_FRACTIONS as readonly unknown[]).includes(value);
}

/**
 * Refeição de um registro pela hora local (0–23) em que foi feito (decisão do
 * Gabriel, 08/12 — usada pelo blend):
 * 05–09 café da manhã · 10–11 lanche da manhã · 12–14 almoço ·
 * 15–17 lanche da tarde · 18–20 jantar · 21–04 ceia.
 * Hora fora de 0–23 (ou não inteira) lança RangeError.
 */
export function mealSlotForLocalHour(hour: number): MealSlot {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`mealSlotForLocalHour: expected an integer hour 0-23, got ${String(hour)}`);
  }
  if (hour >= 5 && hour <= 9) return 'breakfast';
  if (hour >= 10 && hour <= 11) return 'morning_snack';
  if (hour >= 12 && hour <= 14) return 'lunch';
  if (hour >= 15 && hour <= 17) return 'afternoon_snack';
  if (hour >= 18 && hour <= 20) return 'dinner';
  return 'supper';
}
