// packages/shared/src/schemas/dietMarking.ts
// CP-N3.3 — Formatos de marcar refeição da dieta, do dia da dieta (card
// "Hoje" e Diário) e de registrar Meus alimentos e refeição salva: entrada
// (app → API) e resposta (API → app).
//
// • POST /diet-plan/meals/:mealId/log — markDietMealSchema → dietMealLogResponseSchema.
// • GET /diet-plan/day?date= — dietDayQuerySchema → dietDayResponseSchema.
// • POST /food-logs com userFoodId — userFoodLogSchema → foodLogResponseSchema
//   (a API escolhe o schema pela presença de `userFoodId`: isUserFoodLogBody).
// • POST /saved-meals/:id/log — logSavedMealSchema → foodLogResponseSchema.
// Valores (itens e totais) SEMPRE calculados pelo servidor. Limites vêm de
// diet/dietConstants.ts; mensagens são chaves de i18n existentes.

import { z } from 'zod';

import { FOOD_UNITS } from '../calorieCounter';
import { localDateSchema } from '../dates';
import {
  DIET_DEVIATION_ITEMS_MAX,
  DIET_ITEM_QUANTITY_MAX,
  DIET_LIST_MIN_LENGTH,
  DIET_MARK_STATUSES,
  DIET_OPTION_LABELS,
  DIET_OPTION_TOTAL_SOURCES,
  DIET_PLAN_STATUSES,
} from '../diet/dietConstants';
import { isDietPortionFraction } from '../diet/dietMarking';
import { savedMealItemSchema } from './diet';
import {
  boundedNumber,
  clientRequestIdSchema,
  foodLogSchema,
  loggedAtSchema,
  mealSlotSchema,
  nutrientTotalsSchema,
  objectIdSchema,
  reservedIdSchema,
} from './nutrition';

const INVALID = 'errors.validation.invalid_option';
const REQUIRED = 'errors.validation.required';
const TOO_LONG = 'errors.validation.too_long';

const isoDateTimeSchema = z.string().datetime({ offset: true });

function addIssue(ctx: z.RefinementCtx, path: Array<string | number>, message = INVALID): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

/** Porção da marcação e do registro de refeição salva (DIET_PORTION_FRACTIONS). */
export const dietPortionFractionSchema = z
  .number({ invalid_type_error: INVALID })
  .refine(isDietPortionFraction, { message: INVALID });

/** Id da refeição na rota (/diet-plan/meals/:mealId/log): o formato dos ids da dieta. */
export const dietMealIdParamSchema = reservedIdSchema;

/**
 * Instante do toque (ISO 8601 com fuso), gerado pelo app junto com o
 * clientRequestId. OPCIONAL no contrato (aditivo), mas o app SEMPRE manda:
 * sem ele o servidor usa a hora do envio e a ordem da fila fica só por conta
 * dos ids já vistos (os últimos DIET_MARK_REQUEST_IDS_MAX). Também decide a
 * refeição do Diário de uma refeição sem horário (resolveDietMealSlot).
 */
const clientMarkedAtSchema = z
  .string({ invalid_type_error: INVALID })
  .datetime({ offset: true, message: INVALID });

/**
 * POST /diet-plan/meals/:mealId/log — marcar a refeição (decisões 1–3).
 * • status 'eaten' (padrão): optionId opcional (sem ele, a opção do toque —
 *   resolveTapOption); portionFraction opcional (inteira).
 * • 'skipped' ("Pulei"): sem optionId, portionFraction e items.
 * • 'deviated' ("Comi algo diferente"): items OBRIGATÓRIO (alimento +
 *   quantidade + unidade, ou "só total"; pode misturar — G4); optionId
 *   opcional = a opção de base (gravada; sem regra de plano); sem
 *   portionFraction.
 * clientRequestId: um por TOQUE. clientMarkedAt: o instante do toque (ordem
 * das marcações que chegam fora de ordem pela fila; o app SEMPRE manda;
 * ausente = hora do envio).
 */
export const markDietMealSchema = z
  .object({
    localDate: localDateSchema,
    status: z.enum(DIET_MARK_STATUSES, { message: INVALID }).default('eaten'),
    optionId: reservedIdSchema.optional(),
    portionFraction: dietPortionFractionSchema.optional(),
    items: z
      .array(savedMealItemSchema, { invalid_type_error: INVALID })
      .min(DIET_LIST_MIN_LENGTH, REQUIRED)
      .max(DIET_DEVIATION_ITEMS_MAX, TOO_LONG)
      .optional(),
    clientRequestId: clientRequestIdSchema,
    clientMarkedAt: clientMarkedAtSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'deviated' && value.items === undefined) addIssue(ctx, ['items'], REQUIRED);
    if (value.status !== 'deviated' && value.items !== undefined) addIssue(ctx, ['items']);
    if (value.status !== 'eaten' && value.portionFraction !== undefined) addIssue(ctx, ['portionFraction']);
    if (value.status === 'skipped' && value.optionId !== undefined) addIssue(ctx, ['optionId']);
  });
export type MarkDietMealInput = z.input<typeof markDietMealSchema>;
export type MarkDietMealData = z.output<typeof markDietMealSchema>;

/**
 * Resultado da marcação:
 * • 'created' (201) — primeira marcação da refeição no dia;
 * • 'replaced' (200) — substituiu a marcação do dia (decisão 1); `previous`
 *   é o registro ANTES da troca (para o Desfazer voltar ao estado anterior — G3);
 * • 'unchanged' (200) — reenvio de um id já visto, ou marcação mais antiga
 *   (clientMarkedAt) que a gravada: nada aplicado, `foodLog` é o estado atual.
 */
export const DIET_MARK_OUTCOMES = ['created', 'replaced', 'unchanged'] as const;
export type DietMarkOutcome = (typeof DIET_MARK_OUTCOMES)[number];

export const dietMealLogResponseSchema = z.object({
  foodLog: foodLogSchema,
  outcome: z.enum(DIET_MARK_OUTCOMES),
  previous: foodLogSchema.nullable(),
});
export type DietMealLogResponse = z.infer<typeof dietMealLogResponseSchema>;

/** Resposta de POST /food-logs (manual e alimento) e de POST /saved-meals/:id/log. */
export const foodLogResponseSchema = z.object({ foodLog: foodLogSchema });
export type FoodLogEnvelope = z.infer<typeof foodLogResponseSchema>;

/**
 * POST /food-logs na forma "Meus alimentos" (Tarefa 2): o servidor calcula os
 * valores pelo alimento (computeItemNutrients). Alimento arquivado PODE ser
 * registrado (é da pessoa; arquivar só tira das listas). servingId só com
 * unit 'serving' (e obrigatório nela).
 */
export const userFoodLogSchema = z
  .object({
    userFoodId: objectIdSchema,
    quantity: boundedNumber(0, DIET_ITEM_QUANTITY_MAX, { exclusiveMin: true }),
    unit: z.enum(FOOD_UNITS, { message: INVALID }),
    servingId: reservedIdSchema.optional(),
    mealSlot: mealSlotSchema,
    localDate: localDateSchema,
    clientRequestId: clientRequestIdSchema,
    /** CP-N4.5 — hora do toque (resolveLoggedAt no servidor). */
    loggedAt: loggedAtSchema,
  })
  .superRefine((value, ctx) => {
    if (value.unit === 'serving' && value.servingId === undefined) addIssue(ctx, ['servingId'], REQUIRED);
    if (value.unit !== 'serving' && value.servingId !== undefined) addIssue(ctx, ['servingId']);
  });
export type UserFoodLogInput = z.input<typeof userFoodLogSchema>;
export type UserFoodLogData = z.output<typeof userFoodLogSchema>;

/** O corpo do POST /food-logs é da forma "Meus alimentos"? (tem a chave userFoodId no topo). */
export function isUserFoodLogBody(body: unknown): boolean {
  return typeof body === 'object' && body !== null && !Array.isArray(body) && 'userFoodId' in body;
}

/**
 * POST /saved-meals/:id/log — registra a refeição salva inteira (snapshot de
 * todos os itens) × porção (ausente = inteira).
 */
export const logSavedMealSchema = z.object({
  localDate: localDateSchema,
  mealSlot: mealSlotSchema,
  clientRequestId: clientRequestIdSchema,
  portionFraction: dietPortionFractionSchema.optional(),
  /** CP-N4.5 — hora do toque (resolveLoggedAt no servidor). */
  loggedAt: loggedAtSchema,
});
export type LogSavedMealInput = z.input<typeof logSavedMealSchema>;
export type LogSavedMealData = z.output<typeof logSavedMealSchema>;

// ─── GET /diet-plan/day ───────────────────────────────────────────────────────

/** GET /diet-plan/day?date=YYYY-MM-DD (sem date = hoje no fuso da conta). */
export const dietDayQuerySchema = z.object({ date: localDateSchema.optional() });
export type DietDayQuery = z.output<typeof dietDayQuerySchema>;

/** A marcação do dia de uma refeição (o FoodLog source 'diet_plan'). */
export const dietDayMarkSchema = z.object({
  foodLogId: z.string(),
  status: z.enum(DIET_MARK_STATUSES),
  /** null em "Pulei" e em "comi diferente" sem opção de base. */
  optionId: z.string().nullable(),
  /** null fora de "comi". */
  portionFraction: z.number().nullable(),
  totals: nutrientTotalsSchema,
  mealSlot: mealSlotSchema,
  clientRequestId: z.string(),
  updatedAt: isoDateTimeSchema,
});
export type DietDayMark = z.infer<typeof dietDayMarkSchema>;

export const dietDayOptionSchema = z.object({
  id: z.string(),
  label: z.enum(DIET_OPTION_LABELS),
  /** Total da opção inteira (null em opção vazia). */
  totals: nutrientTotalsSchema.nullable(),
  totalsSource: z.enum(DIET_OPTION_TOTAL_SOURCES),
  /** false = cadeado (grátis e não é a de menor rótulo — G2). */
  markable: z.boolean(),
});

export const dietDayMealSchema = z.object({
  id: z.string(),
  name: z.string(),
  time: z.string().nullable(),
  /** Refeição do Diário onde a marcação entra (resolveDietMealSlot). */
  mealSlot: mealSlotSchema,
  /** A refeição vale no tipo de dia da data (false = só aparece porque foi marcada). */
  inDayType: z.boolean(),
  referenceOptionId: z.string(),
  /** Opção do último "comi" desta refeição até a data (ainda existente na versão); null se nenhuma. */
  lastEatenOptionId: z.string().nullable(),
  /** A opção que o TOQUE marca (resolveTapOption com o plano da conta). */
  tapOptionId: z.string(),
  options: z.array(dietDayOptionSchema),
  mark: dietDayMarkSchema.nullable(),
});
export type DietDayMeal = z.infer<typeof dietDayMealSchema>;

export const dietDaySchema = z.object({
  localDate: localDateSchema,
  /** A versão da dieta que vale na data. */
  dietPlan: z.object({
    id: z.string(),
    version: z.number().int().min(1),
    revision: z.number().int().min(0),
    activeFrom: localDateSchema,
    activeTo: localDateSchema.nullable(),
    status: z.enum(DIET_PLAN_STATUSES),
  }),
  /** Tipo de dia da data (resolveDayType). */
  dayTypeId: z.string(),
  /** Plano da conta usado em tapOptionId/markable. */
  isPro: z.boolean(),
  /** As refeições do tipo de dia por horário (sem horário no fim), mais as marcadas de outro tipo. */
  meals: z.array(dietDayMealSchema),
  /** Marcações do dia cuja refeição não existe na versão (continuam no Diário e apagáveis). */
  unmatchedMarks: z.array(dietDayMarkSchema.extend({ mealId: z.string() })),
});
export type DietDayResponse = z.infer<typeof dietDaySchema>;

export const dietDayResponseSchema = z.object({ day: dietDaySchema });
