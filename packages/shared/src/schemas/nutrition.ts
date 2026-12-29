// packages/shared/src/schemas/nutrition.ts
// CP-N1.1 — Formatos do contador de calorias: registro de refeição
// (FoodLog), meta do dia (DailyTarget) e as respostas de /nutrition.
//
// Regras que valem para API e app:
// • Números com 1 casa decimal no banco (roundNutrient); arredondar para
//   inteiro é só na tela.
// • Os totais de um registro são SEMPRE a soma dos itens, calculada pelo
//   servidor — o app nunca manda totais, source nem status (o Zod descarta
//   campos desconhecidos).
// • Sem texto livre além do nome do item (nada de observação/nota).
// • Mensagens de erro são CHAVES de i18n, como nos outros schemas.

import { z } from 'zod';

import {
  DAILY_TARGET_SOURCES,
  FOOD_LOG_SOURCES,
  FOOD_LOG_STATUSES,
  FOOD_UNITS,
  MEAL_SLOTS,
  isBlendPortionFraction,
} from '../calorieCounter';
import { HOURS_PER_DAY, localDateSchema } from '../dates';
import { COMPLETENESS_LEVELS, SUPPLEMENT_DAY_STATES, type CompletenessLevel } from '../progress/progressConstants';
import { DAYS_PER_WEEK } from '../targets/targetConstants';
import { sanitizeSingleLineText } from '../utils/textMatching';
import { rangeErrorMessage } from '../utils/validationRange.utils';
import { USER_GOAL_VALUES } from './user';

// ─── Limites ──────────────────────────────────────────────────────────────────

export const NUTRIENT_LIMITS = {
  /** kcal de UM item. */
  itemCaloriesMax: 5000,
  /** g de proteína, carboidrato ou gordura de UM item. */
  itemMacroGramsMax: 500,
  /** Itens de um registro. */
  itemsPerLogMax: 50,
  itemNameMinLength: 1,
  itemNameMaxLength: 80,
  /** Quantidade informada (> 0). */
  quantityMax: 10_000,
  /** Gramas/ml resolvidos de um item (> 0): 10 000 xícaras não cabem, 100 kg sim. */
  resolvedAmountMax: 100_000,
  /** Tamanho dos ids reservados da dieta (dietMealId, dietOptionId). */
  reservedIdMaxLength: 64,
  /**
   * CP-N1.2 — Registros (FoodLog) num mesmo dia, blends e manuais juntos.
   * Fica aqui, e não em DATE_RULES, porque é limite de VOLUME do diário (como
   * itemsPerLogMax), não regra de calendário: DATE_RULES muda o que conta
   * como "hoje"/"ontem"; este só segura uma conta de gravar sem fim (e o
   * /nutrition/day de devolver milhares de registros).
   */
  logsPerDayMax: 100,
} as const;

/** CP-N1.2 — Teto de registros por dia (atalho de NUTRIENT_LIMITS.logsPerDayMax). */
export const DAILY_FOOD_LOG_MAX = NUTRIENT_LIMITS.logsPerDayMax;

/**
 * Tolerância entre as kcal informadas e as derivadas dos macros (4/4/9), em %
 * da maior das duas. Mesma da checagem das receitas da IA
 * (apps/api/src/utils/macroValidation.utils.ts reexporta daqui).
 */
export const MACRO_CALORIE_TOLERANCE_PERCENT = 15;

/**
 * Diferença absoluta (kcal) abaixo da qual nunca há aviso: em itens pequenos
 * (café, chá, tempero) o arredondamento a 1 casa já passa dos 15%.
 */
export const MACRO_CALORIE_MISMATCH_MIN_KCAL = 10;

// ─── Funções puras ────────────────────────────────────────────────────────────

/**
 * Algarismos significativos que tiram o "lixo" binário de uma conta antes de
 * arredondar (14.499999999999998 → 14.5). Regra única: roundNutrient e o
 * arredondamento de quantidades da dieta (diet/dietMarking) usam a mesma.
 */
export const FLOAT_NOISE_SIGNIFICANT_DIGITS = 12;

/** `value` sem o "lixo" de ponto flutuante (FLOAT_NOISE_SIGNIFICANT_DIGITS). */
export function stripFloatNoise(value: number): number {
  return Number(value.toPrecision(FLOAT_NOISE_SIGNIFICANT_DIGITS));
}

/**
 * 1 casa decimal, metade para longe do zero, sem o erro de ponto flutuante
 * (1.45 → 1.5, 0.1 + 0.2 → 0.3) e sem -0. Valor não finito lança RangeError.
 */
export function roundNutrient(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`roundNutrient: expected a finite number, got ${String(value)}`);
  }
  // Sem o "lixo" binário (14.499999999999998 → 14.5) antes do round.
  const scaled = stripFloatNoise(Math.abs(value) * 10);
  const rounded = (Math.sign(value) * Math.round(scaled)) / 10;
  return rounded === 0 ? 0 : rounded;
}

export interface NutrientTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Soma dos itens, cada total com roundNutrient (a regra dos totais do FoodLog). */
export function sumNutrients(items: ReadonlyArray<NutrientTotals>): NutrientTotals {
  const sum = items.reduce(
    (acc, item) => ({
      calories: acc.calories + item.calories,
      protein: acc.protein + item.protein,
      carbs: acc.carbs + item.carbs,
      fat: acc.fat + item.fat,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );
  return {
    calories: roundNutrient(sum.calories),
    protein: roundNutrient(sum.protein),
    carbs: roundNutrient(sum.carbs),
    fat: roundNutrient(sum.fat),
  };
}

/**
 * true quando as kcal informadas fogem das derivadas dos macros (4/4/9) além
 * de MACRO_CALORIE_TOLERANCE_PERCENT e de MACRO_CALORIE_MISMATCH_MIN_KCAL.
 * Só aviso: nunca bloqueia. Álcool e fibra não entram (sem campo no item).
 * CP-N2.2: só calorias, com os três macros em zero, não avisa — a pessoa não
 * informou macros, então não há com o que comparar.
 */
export function hasMacroCalorieMismatch(values: NutrientTotals): boolean {
  if (values.protein <= 0 && values.carbs <= 0 && values.fat <= 0) return false;
  const derived = values.protein * 4 + values.carbs * 4 + values.fat * 9;
  const reference = Math.max(values.calories, derived);
  if (reference <= 0) return false;
  const difference = Math.abs(values.calories - derived);
  if (difference <= MACRO_CALORIE_MISMATCH_MIN_KCAL) return false;
  return (difference / reference) * 100 > MACRO_CALORIE_TOLERANCE_PERCENT;
}

// ─── Entrada (app → API) ──────────────────────────────────────────────────────

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const RESERVED_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * Número finito em [min, max] (ou (min, max] com exclusiveMin), mensagem
 * number_range com os dois limites. CP-N3.1: exportado (schemas da dieta).
 */
export function boundedNumber(min: number, max: number, { exclusiveMin = false } = {}) {
  const message = rangeErrorMessage(min, max);
  const base = z.number({ required_error: 'errors.validation.required', invalid_type_error: message }).finite(message);
  return (exclusiveMin ? base.gt(min, message) : base.min(min, message)).max(max, message);
}

const caloriesSchema = boundedNumber(0, NUTRIENT_LIMITS.itemCaloriesMax);
const macroGramsSchema = boundedNumber(0, NUTRIENT_LIMITS.itemMacroGramsMax);

/** CP-N3.1: exportado — ids estáveis da dieta (refeição, opção, item, tipo de dia, porção). */
export const reservedIdSchema = z
  .string({ invalid_type_error: 'errors.validation.invalid_option' })
  .trim()
  .min(1, 'errors.validation.required')
  .max(NUTRIENT_LIMITS.reservedIdMaxLength, 'errors.validation.too_long')
  .regex(RESERVED_ID_PATTERN, 'errors.validation.invalid_option');

/** CP-N3.1 — Id do Mongo (24 hex) mandado pelo app (userFoodId, por ex.). */
export const objectIdSchema = z
  .string({ required_error: 'errors.validation.required', invalid_type_error: 'errors.validation.invalid_option' })
  .regex(OBJECT_ID_PATTERN, 'errors.validation.invalid_option');

/** Item de um registro: o nome e a CÓPIA dos valores no momento do registro. */
export const foodLogItemSchema = z.object({
  // Caracteres de controle/marcação viram espaço antes de medir (mesmo
  // saneamento do texto de uma linha do resto do app).
  name: z
    .string({ required_error: 'errors.validation.required', invalid_type_error: 'errors.validation.required' })
    .transform(sanitizeSingleLineText)
    .pipe(
      z
        .string()
        .min(NUTRIENT_LIMITS.itemNameMinLength, 'errors.validation.required')
        .max(NUTRIENT_LIMITS.itemNameMaxLength, 'errors.validation.too_long')
    ),
  quantity: boundedNumber(0, NUTRIENT_LIMITS.quantityMax, { exclusiveMin: true }).optional(),
  unit: z.enum(FOOD_UNITS, { message: 'errors.validation.invalid_option' }).optional(),
  resolvedGrams: boundedNumber(0, NUTRIENT_LIMITS.resolvedAmountMax, { exclusiveMin: true }).optional(),
  resolvedMl: boundedNumber(0, NUTRIENT_LIMITS.resolvedAmountMax, { exclusiveMin: true }).optional(),
  calories: caloriesSchema,
  protein: macroGramsSchema,
  carbs: macroGramsSchema,
  fat: macroGramsSchema,
  // Reservados (alimento salvo e dieta): só o formato, nenhuma lógica no N1.1.
  userFoodId: z.string().regex(OBJECT_ID_PATTERN, 'errors.validation.invalid_option').optional(),
  dietMealId: reservedIdSchema.optional(),
  dietOptionId: reservedIdSchema.optional(),
});
export type FoodLogItemInput = z.infer<typeof foodLogItemSchema>;

const foodLogItemsSchema = z
  .array(foodLogItemSchema, { required_error: 'errors.validation.required' })
  .min(1, 'errors.validation.required')
  .max(NUTRIENT_LIMITS.itemsPerLogMax, 'errors.validation.too_long');

/**
 * Id gerado pelo app para cada registro (UUID). Reenvio com o mesmo id não
 * duplica. Minúsculo na saída: o iOS gera UUID em maiúsculas.
 */
export const clientRequestIdSchema = z
  .string({ required_error: 'errors.validation.required' })
  .trim()
  .uuid('errors.validation.invalid_option')
  .transform(value => value.toLowerCase());

export const mealSlotSchema = z.enum(MEAL_SLOTS, { message: 'errors.validation.invalid_option' });

/**
 * CP-N4.5 — Hora do toque (ISO 8601), mandada pelo app no registro feito sem
 * internet (e no online: é a mesma hora). Opcional e TOLERANTE: um valor
 * ilegível vira ausente, sem 400 (a regra do dia e da folga é do servidor —
 * resolveLoggedAt). Build antigo, sem o campo: nada muda.
 */
export const loggedAtSchema = z.string().datetime({ offset: true }).optional().catch(undefined);

/**
 * CP-N2.1 — Parte bebida de um blend (BLEND_PORTION_FRACTIONS). A MESMA
 * validação no POST /blend-logs e no PATCH /food-logs/:id de um blend.
 */
export const blendPortionFractionSchema = z
  .number({ invalid_type_error: 'errors.validation.invalid_option' })
  .refine(isBlendPortionFraction, { message: 'errors.validation.invalid_option' });

/** POST /food-logs. source/status/totais não existem aqui (o servidor decide). */
export const createFoodLogSchema = z.object({
  localDate: localDateSchema,
  mealSlot: mealSlotSchema,
  clientRequestId: clientRequestIdSchema,
  items: foodLogItemsSchema,
  loggedAt: loggedAtSchema,
});
export type CreateFoodLogInput = z.infer<typeof createFoodLogSchema>;

/**
 * PATCH /food-logs/:id. items substitui a lista inteira. Pelo menos um campo.
 *
 * CP-N2.1 — Quem pode mudar o quê (o servidor decide pela origem do registro,
 * não pelo schema):
 * • manual: localDate, mealSlot e items. portionFraction → 409
 *   'foodLog/not-editable' (porção é só de blend).
 * • blend: SÓ mealSlot e portionFraction. Os macros são refeitos pelo
 *   servidor (macros cheios do BlendLog × fração); localDate ou items → 409.
 */
export const updateFoodLogSchema = z
  .object({
    localDate: localDateSchema.optional(),
    mealSlot: mealSlotSchema.optional(),
    items: foodLogItemsSchema.optional(),
    portionFraction: blendPortionFractionSchema.optional(),
  })
  .refine(
    value =>
      value.localDate !== undefined ||
      value.mealSlot !== undefined ||
      value.items !== undefined ||
      value.portionFraction !== undefined,
    { message: 'errors.validation.required' }
  );
export type UpdateFoodLogInput = z.infer<typeof updateFoodLogSchema>;

/** CP-N2.1 — Campos que o PATCH aceita num registro de blend (o resto é 409). */
export const BLEND_FOOD_LOG_EDITABLE_FIELDS = ['mealSlot', 'portionFraction'] as const;

// ─── Respostas (API → app e cache do aparelho) ────────────────────────────────

export const nutrientTotalsSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});

const isoDateTimeSchema = z.string().datetime({ offset: true });

export const foodLogItemResponseSchema = foodLogItemSchema.extend({
  id: z.string(),
  name: z.string(),
  /**
   * CP-N3.3 — porção do alimento (unit 'serving') de um item gravado pelo
   * servidor (marcação da dieta, alimento, refeição salva). Só na resposta:
   * o registro manual não manda. Permite refazer o item ("Desfazer" de uma
   * marcação "comi diferente").
   */
  servingId: z.string().optional(),
});

export const foodLogSchema = z.object({
  id: z.string(),
  localDate: localDateSchema,
  mealSlot: mealSlotSchema,
  source: z.enum(FOOD_LOG_SOURCES),
  status: z.enum(FOOD_LOG_STATUSES),
  items: z.array(foodLogItemResponseSchema),
  totals: nutrientTotalsSchema,
  clientRequestId: z.string(),
  /** Reservado para o CP-N1.2 (blend no FoodLog). */
  blendLogId: z.string().nullable(),
  /** Aviso: kcal × macros de algum item fora da tolerância. Nunca bloqueia. */
  macroMismatch: z.boolean(),
  /**
   * CP-N2.3 — registro de origem de uma cópia (source 'copy'). Opcional:
   * ausente nas respostas de antes e nos registros que não são cópia.
   */
  copiedFromId: z.string().nullable().optional(),
  /**
   * CP-N3.3 — marcação da dieta (source 'diet_plan') e cópias vinculadas:
   * versão da dieta usada (id, número e revision no momento da marcação), a
   * refeição, a opção marcada (ausente em "pulei" e em "comi diferente" sem
   * opção de base) e a porção (só "comi"). Todos opcionais: ausentes nos
   * outros registros e nas respostas de antes (o cache do app continua
   * válido). Gravados só pelo servidor.
   */
  dietPlanId: z.string().nullable().optional(),
  dietPlanVersion: z.number().int().nullable().optional(),
  dietPlanRevision: z.number().int().nullable().optional(),
  dietMealId: z.string().nullable().optional(),
  dietOptionId: z.string().nullable().optional(),
  portionFraction: z.number().nullable().optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  /**
   * CP-N4.5 — a hora que VALE para o registro (effectiveLoggedAt: hora do
   * toque, da marcação ou do fim do blend; senão createdAt). O Diário ordena
   * por ela. Opcional: respostas de antes não têm (o app cai no createdAt).
   */
  loggedAt: isoDateTimeSchema.optional(),
});
export type FoodLogResponse = z.infer<typeof foodLogSchema>;

/**
 * De onde veio a meta do dia: 'day' = gravada para o próprio dia; 'previous'
 * = a última gravada antes dele; 'current' = nenhuma gravada antes, meta
 * atual do perfil.
 */
export const TARGET_RESOLUTIONS = ['day', 'previous', 'current'] as const;
export type TargetResolution = (typeof TARGET_RESOLUTIONS)[number];

export const nutritionTargetsSchema = z.object({
  localDate: localDateSchema,
  calories: z.number(),
  protein: z.number(),
  /**
   * CP-N1.3 — sempre preenchido: conta sem meta de carboidrato recebe o que
   * sobra das calorias (resolveDailyTargets). Antes era null.
   */
  carbs: z.number(),
  fat: z.number(),
  hydrationMl: z.number(),
  /** goal que valia no dia (regra de "meta batida"); null em meta antiga sem o campo. */
  goal: z.enum(USER_GOAL_VALUES).nullable(),
  source: z.enum(DAILY_TARGET_SOURCES),
  resolution: z.enum(TARGET_RESOLUTIONS),
  /**
   * CP-N3.4 — opcionais (cache antigo e respostas de antes não têm): tipo de
   * dia da dieta usado (modo dieta), piso de calorias que valia no dia
   * (gravado no DailyTarget; dia antigo sem ele usa o piso atual) e os
   * avisos do dia (códigos de TARGET_WARNING_CODES; texto livre para um
   * código novo não derrubar o cache).
   */
  dayTypeId: z.string().nullish(),
  calorieFloor: z.number().optional(),
  warnings: z.array(z.string()).optional(),
});
export type NutritionTargets = z.infer<typeof nutritionTargetsSchema>;

export const calorieGoalRangeSchema = z.object({
  min: z.number(),
  max: z.number().optional(),
});

export const calorieGoalStatusSchema = z.object({
  hit: z.boolean(),
  range: calorieGoalRangeSchema,
});

export const nutritionRemainingSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});

/** CP-N2.1 — Um registro de água do dia (o mesmo formato do POST e do /today). */
export const hydrationLogEntrySchema = z.object({
  id: z.string(),
  amountMl: z.number().int(),
  createdAt: isoDateTimeSchema,
  /**
   * CP-N2.3 — id do envio (minúsculo), para o Diário não mostrar duas vezes
   * um copo da fila offline que já chegou. Opcional: registro de build antigo
   * (sem id) e respostas de antes não têm.
   */
  clientRequestId: z.string().optional(),
  /** CP-N4.5 — a hora que vale (toque, se aceito; senão createdAt). Opcional: respostas de antes não têm. */
  loggedAt: isoDateTimeSchema.optional(),
});
export type HydrationLogEntry = z.infer<typeof hydrationLogEntrySchema>;

/** CP-N1.3 — Água do dia (soma dos registros pelo localDate gravado). */
export const nutritionDayHydrationSchema = z.object({
  totalMl: z.number().int(),
  /** Meta de água do dia (a mesma meta do dia de targets.hydrationMl). */
  targetMl: z.number(),
  /** meta − total; negativo = passou. */
  remainingMl: z.number(),
  goalHit: z.boolean(),
  /**
   * CP-N2.1 — Os registros do dia (pelo localDate gravado), do mais antigo
   * para o mais novo. Opcional: a API anterior ao CP-N2.1 não manda (o app
   * mostra só o total).
   */
  entries: z.array(hydrationLogEntrySchema).optional(),
});

/** CP-N1.3 — Suplementos do dia (pelo logDate dos registros). */
export const nutritionDaySupplementsSchema = z.object({
  /** Soma das doses marcadas no dia. */
  taken: z.number().int(),
  /** Soma das doses por dia do stack ATIVO hoje (o stack não guarda histórico). */
  planned: z.number().int(),
});

export const nutritionDaySchema = z.object({
  localDate: localDateSchema,
  logs: z.array(foodLogSchema),
  totals: nutrientTotalsSchema,
  targets: nutritionTargetsSchema,
  /** meta − total (negativo = passou). */
  remaining: nutritionRemainingSchema,
  calorieGoal: calorieGoalStatusSchema,
  hydration: nutritionDayHydrationSchema,
  supplements: nutritionDaySupplementsSchema,
});
export type NutritionDayResponse = z.infer<typeof nutritionDaySchema>;

export const nutritionHistoryDaySchema = z.object({
  localDate: localDateSchema,
  logCount: z.number().int(),
  totals: nutrientTotalsSchema,
  targets: nutritionTargetsSchema,
  calorieGoal: z.object({ hit: z.boolean() }),
  /** CP-N1.3 — água somada do dia (0 sem registro). */
  hydrationTotalMl: z.number().int(),
  /** CP-N1.3 — doses de suplemento marcadas no dia. */
  supplementsTaken: z.number().int(),
  /**
   * CP-N4.1 — nível do dia na Constância (completenessLevel, calculado SÓ no
   * servidor, que tem o piso e o objetivo do dia). Opcional: ausente na API
   * anterior e em cache antigo.
   */
  completenessLevel: z
    .number()
    .int()
    .refine((value): value is CompletenessLevel => (COMPLETENESS_LEVELS as readonly number[]).includes(value))
    .optional(),
  /**
   * CP-N4.2 — só nos dias com dieta valendo: refeições planejadas (versão +
   * tipo de dia) e seguidas (comi + em parte). Opcional: API anterior e dia
   * sem dieta não mandam.
   */
  dietAdherence: z.object({ planned: z.number().int(), followed: z.number().int() }).optional(),
});

/** CP-N4.1 — Ritmo das refeições (buildMealRhythm). Segunda = linha 0. */
export const mealRhythmSchema = z.object({
  cells: z.array(z.array(z.number().int().min(0)).length(HOURS_PER_DAY)).length(DAYS_PER_WEEK),
  peakHour: z.number().int().nullable(),
  firstMealAvgMinutes: z.number().int().nullable(),
  lastMealAvgMinutes: z.number().int().nullable(),
  sampleSize: z.number().int(),
});

/** CP-N4.2 — Aderência à dieta do período (dietAdherenceSummary, sem a lista por dia). */
export const dietAdherenceSummarySchema = z.object({
  daysWithDiet: z.number().int(),
  planned: z.number().int(),
  followed: z.number().int(),
  eaten: z.number().int(),
  partial: z.number().int(),
  deviated: z.number().int(),
  skipped: z.number().int(),
  unmarked: z.number().int(),
  /** 0–100; null sem refeição planejada. */
  followedPercent: z.number().nullable(),
  partialByFraction: z.array(z.object({ fraction: z.number(), count: z.number().int() })),
  byMeal: z.array(
    z.object({
      mealId: z.string(),
      name: z.string(),
      planned: z.number().int(),
      followed: z.number().int(),
      percent: z.number().nullable(),
    })
  ),
  orphanMarks: z.number().int(),
  offDayTypeMarks: z.number().int(),
});
export type DietAdherenceSummaryResponse = z.infer<typeof dietAdherenceSummarySchema>;

/**
 * CP-N4.2 — Um suplemento no período (supplementDaySeries). Estado novo de
 * uma API mais nova vira 'notInStack' em vez de derrubar o cache inteiro.
 */
export const supplementSeriesSchema = z.object({
  supplementId: z.string(),
  name: z.string(),
  since: localDateSchema.nullable(),
  days: z.array(z.enum(SUPPLEMENT_DAY_STATES).catch('notInStack')),
  taken: z.number().int(),
  partial: z.number().int(),
  eligible: z.number().int(),
  currentStreak: z.number().int(),
});
export type SupplementSeriesResponse = z.infer<typeof supplementSeriesSchema>;

export const nutritionHistorySchema = z.object({
  from: localDateSchema,
  to: localDateSchema,
  days: z.array(nutritionHistoryDaySchema),
  summary: z.object({
    /** Dias com pelo menos um registro. */
    loggedDays: z.number().int(),
    goalHitDays: z.number().int(),
    /** Soma do período (= soma dos dias). */
    totals: nutrientTotalsSchema,
    /** Média por dia REGISTRADO; null sem nenhum dia registrado. */
    averages: nutrientTotalsSchema.nullable(),
    /** CP-N1.3 — água no período; média só dos dias com água registrada. */
    hydration: z.object({
      loggedDays: z.number().int(),
      totalMl: z.number().int(),
      averageDailyMl: z.number().nullable(),
    }),
    /** CP-N4.1 — opcional: a API anterior não manda. */
    mealRhythm: mealRhythmSchema.optional(),
    /** CP-N4.2 — opcionais (API anterior não manda). */
    dietAdherence: dietAdherenceSummarySchema.optional(),
    /** % das kcal do período que veio de blends; null sem blend. */
    blendCaloriesShare: z.number().nullable().optional(),
    supplements: z
      .object({
        /** Suplementos ATIVOS no stack agora (0 = convite para montar). */
        stackSize: z.number().int(),
        items: z.array(supplementSeriesSchema),
      })
      .optional(),
  }),
  /**
   * CP-N4.1 — limite do grátis: os dias ANTES desta data foram pedidos e não
   * vieram (`from` passa a ser o primeiro dia entregue; pedido inteiro fora do
   * limite → `days` vazio). Ausente = nada foi cortado.
   */
  lockedBefore: localDateSchema.optional(),
});
export type NutritionHistoryDay = z.infer<typeof nutritionHistoryDaySchema>;
export type NutritionHistoryResponse = z.infer<typeof nutritionHistorySchema>;
