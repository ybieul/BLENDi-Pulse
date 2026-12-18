// packages/shared/src/targets/targetConstants.ts
// CP-N3.4 — Metas: modos, piso de calorias, regra de menor, consentimento de
// dados de saúde e onboarding no servidor. FONTE ÚNICA dos números e listas
// (decisão 11: nada hardcoded). API e app leem daqui; o teste-guarda
// (targetConstants.guard.test.ts) fixa os valores e procura cópias.
//
// Decisões do Gabriel e do Jon (17/12):
// 1. Menor de 18 (birthDate REAL): sem meta de déficit nos modos "O BLENDi
//    calcula" e "Definir manualmente" (e na dieta de autoria própria); com a
//    dieta da nutricionista, só aviso. Sem data real = adulto.
// 2. Piso: 1.200 (feminino), 1.500 (masculino e não informado). Só avisa;
//    fora da nutricionista, a pessoa confirma ao salvar abaixo do piso.
// 3. Consumo do dia abaixo do piso: sem XP/missão/comemoração de calorias.
// 4. "O BLENDi calcula": perda de no máximo 1% do peso por semana.

// ─── Modos e bases ───────────────────────────────────────────────────────────

/** De onde vem a meta: o BLENDi calcula, seguir a minha dieta, definir manualmente. */
export const TARGET_MODES = ['app', 'diet', 'manual'] as const;
export type TargetMode = (typeof TARGET_MODES)[number];
/** Conta sem o campo = 'app' (o comportamento de antes do CP-N3.4). */
export const DEFAULT_TARGET_MODE: TargetMode = 'app';

/** No modo dieta: totais declarados (da nutricionista) ou a soma calculada das refeições. */
export const DIET_TARGETS_BASIS = ['declared', 'calculated'] as const;
export type DietTargetsBasis = (typeof DIET_TARGETS_BASIS)[number];
export const DEFAULT_DIET_TARGETS_BASIS: DietTargetsBasis = 'declared';

/** "Você segue um plano alimentar?" (onboarding). */
export const PLAN_FOLLOWING_ANSWERS = ['nutritionist', 'self', 'none'] as const;
export type PlanFollowingAnswer = (typeof PLAN_FOLLOWING_ANSWERS)[number];

// ─── Piso de calorias (decisão 2) ────────────────────────────────────────────

export const CALORIE_FLOOR_FEMALE_KCAL = 1_200;
export const CALORIE_FLOOR_MALE_KCAL = 1_500;
/** Sexo não informado (conta sem corpo real) ou qualquer outro valor. */
export const CALORIE_FLOOR_UNSPECIFIED_KCAL = 1_500;

// ─── Perda de peso (decisão 4) ───────────────────────────────────────────────

/** "O BLENDi calcula" nunca passa de 1% do peso por semana; nos outros modos, só aviso. */
export const MAX_WEEKLY_WEIGHT_LOSS_PERCENT = 1;
/** Aproximação de mercado: 1 kg de peso corporal ≈ 7.700 kcal (a mesma do prazo do peso-alvo). */
export const KCAL_PER_KG_BODY_WEIGHT_CHANGE = 7_700;
export const DAYS_PER_WEEK = 7;
export const PERCENT_BASE = 100;

// ─── Menor de idade (decisão 1) ──────────────────────────────────────────────

export const ADULT_AGE_YEARS = 18;
/**
 * Folga para chamar uma meta de "déficit" (menor de idade): abaixo de
 * manutenção × (1 − 5%). Sem ela, um arredondamento de 20 kcal abaixo da
 * manutenção bloquearia a pessoa.
 */
export const MINOR_DEFICIT_TOLERANCE_PERCENT = 5;

// ─── Metas manuais ───────────────────────────────────────────────────────────
// kcal por grama: KCAL_PER_GRAM_PROTEIN/CARBS/FAT de diet/dietConstants (fonte
// única). Aviso de mismatch: hasMacroCalorieMismatch de schemas/nutrition (a
// mesma tolerância do FoodLog e do D12).

// ─── Metas padrão de conta (criação e recusa do consentimento) ───────────────

/** Metas genéricas: conta nova sem corpo (Google/Apple/e-mail) e quem recusa o consentimento. */
export const ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET = 2_000;
export const ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET = 150;
/** Idade do placeholder de birthDate na criação da conta (nunca vale como data real). */
export const ACCOUNT_PLACEHOLDER_AGE_YEARS = 30;

// ─── Consentimento de dados de saúde (decisão 8) ─────────────────────────────

/** Suba quando o texto do consentimento mudar: quem aceitou a versão anterior vê a tela de novo. */
export const HEALTH_DATA_CONSENT_VERSION = 1;
export const HEALTH_DATA_CONSENT_STATUSES = ['granted', 'declined'] as const;
export type HealthDataConsentStatus = (typeof HEALTH_DATA_CONSENT_STATUSES)[number];

// ─── Onboarding no servidor (decisão 10) ─────────────────────────────────────

/**
 * completed = onboardingCompletedAt gravado; pending = conta criada pelo
 * servidor já com o campo null (ainda não concluiu); unknown = conta antiga
 * sem o campo (o app NUNCA manda para o onboarding por isso: usa a marca do
 * aparelho e, se ela diz "concluído", grava no servidor).
 */
export const ONBOARDING_STATUSES = ['completed', 'pending', 'unknown'] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

// ─── Avisos e erros ──────────────────────────────────────────────────────────

/** Avisos tipados da meta resolvida (resolveTargetsForDay). */
export const TARGET_WARNING_CODES = [
  'belowFloor',
  'minorDeficitBlocked',
  'minorDeficit',
  'dietIncomplete',
  'dietAboveCap',
  'dietMissing',
  'weeklyLossAboveLimit',
  'dietDeactivatedFallback',
  'manualMacrosMismatch',
] as const;
export type TargetWarningCode = (typeof TARGET_WARNING_CODES)[number];

/** Aviso que a pessoa vê UMA vez (guardado no User até o app confirmar). */
export const TARGET_NOTICE_CODES = ['dietDeactivatedFallback'] as const;
export type TargetNoticeCode = (typeof TARGET_NOTICE_CODES)[number];

export const TARGETS_ERROR_CODES = {
  /** 400: menor de idade com meta de déficit no modo app/manual/dieta própria. */
  minorDeficitBlocked: 'targets/minor-deficit-blocked',
  /** 409: meta abaixo do piso sem confirmação (data.floorKcal); reenvie com confirmFloor: true. */
  floorConfirmationRequired: 'targets/floor-confirmation-required',
  /** 409: modo dieta sem dieta ativa, dieta incompleta sem metas ou acima do teto. */
  dietUnavailable: 'targets/diet-unavailable',
  /** 403: quem recusou o consentimento de dados de saúde não personaliza metas nem corpo. */
  healthDataConsentDeclined: 'consent/health-data-declined',
  /** 400: versão do consentimento diferente da atual (app desatualizado). */
  consentVersionMismatch: 'consent/version-mismatch',
} as const;
export type TargetsErrorCode = (typeof TARGETS_ERROR_CODES)[keyof typeof TARGETS_ERROR_CODES];
