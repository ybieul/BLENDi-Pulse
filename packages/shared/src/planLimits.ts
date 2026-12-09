// CP-C2a — Limites do plano e quantidades fixas do produto: FONTE ÚNICA.
//
// API, app e textos do tutorial leem daqui. Mudar um valor aqui muda a
// política comercial (controllers do Pulse AI e do Pantry Scanner fazem o
// controle atômico com estes números) e o que o app mostra. O teste
// planLimits.test.ts quebra se alguém voltar a escrever um destes números
// numa cópia local.

/** Plano grátis: mensagens do Pulse AI por dia. */
export const FREE_PULSE_AI_MESSAGES_PER_DAY = 3;

/** Plano grátis: prévias bloqueadas do Pulse AI por dia, depois das mensagens. */
export const FREE_PULSE_AI_PREVIEWS_PER_DAY = 1;

/** Plano grátis: scans do Pantry Scanner por ciclo mensal. */
export const FREE_PANTRY_SCANS_PER_MONTH = 3;

/** Plano grátis: prévias bloqueadas do Pantry Scanner por ciclo, depois dos scans. */
export const FREE_PANTRY_PREVIEWS_PER_CYCLE = 1;

/** Missões diárias sorteadas por dia (todos os planos). */
export const DAILY_MISSIONS_PER_DAY = 3;

/** CP-D2: receitas do dia na Home (todos os planos), para deslizar. */
export const DAILY_RECIPE_OPTIONS_PER_DAY = 3;

/** Copo de água da ação rápida (Home e Track) e padrão do POST /hydration-logs. */
export const QUICK_WATER_GLASS_ML = 250;

// ─── CP-N0.3 — Contador de calorias (plano mestre, seções 6.2 e 6.4) ────────
// Declarados agora, ainda SEM uso em lógica: cada bloco do contador passa a
// ler daqui quando for implementado (e acrescenta o guarda por nome no
// planLimits.test.ts). Os tetos de IA do Pro entram no CP-N0.4.

/** Plano grátis: opções por refeição na dieta (6.2). */
export const FREE_DIET_OPTIONS_PER_MEAL = 1;

/** Plano grátis: alimentos próprios cadastrados (6.2). */
export const FREE_USER_FOODS = 50;

/** Plano grátis: lembretes de refeição ativos (6.2). */
export const FREE_MEAL_REMINDERS = 2;

/** Plano grátis: refeições salvas (6.2). */
export const FREE_SAVED_MEALS = 5;

/** Plano grátis: dias de histórico do contador visíveis (6.2). */
export const FREE_HISTORY_DAYS = 30;

/** Plano grátis: buscas de alimento com IA por dia (6.2). */
export const FREE_FOOD_AI_PER_DAY = 5;

/** Plano grátis: registros por texto com IA por dia (6.2). */
export const FREE_TEXT_AI_PER_DAY = 5;

/** Plano grátis: registros por foto com IA por semana (6.2). */
export const FREE_PHOTO_AI_PER_WEEK = 3;

/** Plano grátis: importações de dieta na vida da conta (6.2). */
export const FREE_DIET_IMPORTS_TOTAL = 1;

/** Plano grátis: shakes de "fechar o dia" por semana (6.2). */
export const FREE_CLOSE_DAY_SHAKES_PER_WEEK = 1;

/** Plano grátis: congelamentos de streak por semana (6.4). */
export const FREE_STREAK_FREEZES_PER_WEEK = 1;

/** Plano Pro: congelamentos de streak por semana (6.4). */
export const PRO_STREAK_FREEZES_PER_WEEK = 2;

// Regras de data (todos os planos) — usadas pelo módulo dates/ do shared.

/** Registro retroativo: até quantos dias antes de hoje (6.4; dates/isWithinBackdateWindow). */
export const BACKDATE_MAX_DAYS = 30;

/**
 * Folga para o futuro: o app calcula o dia no fuso do aparelho e o servidor
 * confere no fuso da conta; 1 dia cobre a defasagem entre os dois (viagem,
 * sincronização do fuso atrasada) (6.4; dates/isWithinBackdateWindow).
 */
export const FUTURE_DATE_SLACK_DAYS = 1;

/**
 * Streak — tolerância (decisão do Gabriel, 04/12; implementada no CP-N1.4):
 * Um registro do dia anterior feito até as 12:00 (hora local da conta) do
 * dia seguinte ainda conta para o streak. Depois disso, o registro entra no
 * diário, no histórico e no relatório, mas não mexe em streak, XP nem missão.
 * (Hora local: dates/localHour.)
 */
export const STREAK_GRACE_HOUR = 12;

/**
 * CP-N1.4b — Hora em que o blend terminou (completedAt, mandada pelo app):
 * o servidor só a usa para a elegibilidade do streak/XP se ela estiver entre
 * agora − BLEND_COMPLETED_AT_MAX_AGE_HOURS e agora +
 * BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES (relógio do aparelho adiantado). Fora
 * disso, vale a hora do envio. Só no POST /blend-logs (blend e fila offline),
 * nunca em registro manual.
 */
export const BLEND_COMPLETED_AT_MAX_AGE_HOURS = 36;
export const BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES = 5;

export const PLAN_LIMITS = {
  freePulseAiMessagesPerDay: FREE_PULSE_AI_MESSAGES_PER_DAY,
  freePulseAiPreviewsPerDay: FREE_PULSE_AI_PREVIEWS_PER_DAY,
  freePantryScansPerMonth: FREE_PANTRY_SCANS_PER_MONTH,
  freePantryPreviewsPerCycle: FREE_PANTRY_PREVIEWS_PER_CYCLE,
  dailyMissionsPerDay: DAILY_MISSIONS_PER_DAY,
  dailyRecipeOptionsPerDay: DAILY_RECIPE_OPTIONS_PER_DAY,
  quickWaterGlassMl: QUICK_WATER_GLASS_ML,
  // CP-N0.3 — contador de calorias
  freeDietOptionsPerMeal: FREE_DIET_OPTIONS_PER_MEAL,
  freeUserFoods: FREE_USER_FOODS,
  freeMealReminders: FREE_MEAL_REMINDERS,
  freeSavedMeals: FREE_SAVED_MEALS,
  freeHistoryDays: FREE_HISTORY_DAYS,
  freeFoodAiPerDay: FREE_FOOD_AI_PER_DAY,
  freeTextAiPerDay: FREE_TEXT_AI_PER_DAY,
  freePhotoAiPerWeek: FREE_PHOTO_AI_PER_WEEK,
  freeDietImportsTotal: FREE_DIET_IMPORTS_TOTAL,
  freeCloseDayShakesPerWeek: FREE_CLOSE_DAY_SHAKES_PER_WEEK,
  freeStreakFreezesPerWeek: FREE_STREAK_FREEZES_PER_WEEK,
  proStreakFreezesPerWeek: PRO_STREAK_FREEZES_PER_WEEK,
} as const;

/**
 * CP-N0.3 — Regras de data, separadas de PLAN_LIMITS: valem para todos os
 * planos e não são cota comercial (mudar uma delas muda o que conta como
 * "hoje"/"ontem", não o que o usuário paga).
 */
export const DATE_RULES = {
  backdateMaxDays: BACKDATE_MAX_DAYS,
  futureDateSlackDays: FUTURE_DATE_SLACK_DAYS,
  streakGraceHour: STREAK_GRACE_HOUR,
  blendCompletedAtMaxAgeHours: BLEND_COMPLETED_AT_MAX_AGE_HOURS,
  blendCompletedAtMaxFutureMinutes: BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES,
} as const;
