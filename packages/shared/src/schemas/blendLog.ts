import { z } from 'zod';

import { BLENDI_MODELS } from '../blenderLimits';
import { localDateSchema } from '../dates';
import { rangeErrorMessage } from '../utils/validationRange.utils';
import { NUTRIENT_LIMITS, blendPortionFractionSchema, clientRequestIdSchema, mealSlotSchema } from './nutrition';

const blendiModelValues = BLENDI_MODELS;

export const createBlendLogSchema = z.object({
  recipeName: z
    .string({ required_error: 'errors.validation.required' })
    .trim()
    .min(1, 'errors.validation.required')
    .max(100, 'errors.validation.too_long')
    .optional(),

  protein: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.number_range',
    })
    .min(0, 'errors.validation.number_range')
    // CP-N1.2: mesmo teto do item do FoodLog (o blend vira um item do diário).
    .max(NUTRIENT_LIMITS.itemMacroGramsMax, 'errors.validation.number_range')
    .default(0),

  carbs: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.number_range',
    })
    .min(0, 'errors.validation.number_range')
    // CP-N1.2: mesmo teto do item do FoodLog (o blend vira um item do diário).
    .max(NUTRIENT_LIMITS.itemMacroGramsMax, 'errors.validation.number_range')
    .default(0),

  fat: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.number_range',
    })
    .min(0, 'errors.validation.number_range')
    // CP-N1.2: mesmo teto do item do FoodLog (o blend vira um item do diário).
    .max(NUTRIENT_LIMITS.itemMacroGramsMax, 'errors.validation.number_range')
    .default(0),

  calories: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.number_range',
    })
    .int('errors.validation.integer')
    .min(0, 'errors.validation.number_range')
    .max(NUTRIENT_LIMITS.itemCaloriesMax, 'errors.validation.number_range')
    .default(0),

  blendiModel: z.enum(blendiModelValues, {
    required_error: 'errors.validation.required',
    message: 'errors.validation.invalid_option',
  }),

  durationSeconds: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: rangeErrorMessage(5, 300),
    })
    .int('errors.validation.integer')
    .min(5, rangeErrorMessage(5, 300))
    .max(300, rangeErrorMessage(5, 300)),

  fromFavoriteId: z.string().trim().min(1, 'errors.validation.required').optional(),

  rating: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: rangeErrorMessage(1, 5),
    })
    .int('errors.validation.integer')
    .min(1, rangeErrorMessage(1, 5))
    .max(5, rangeErrorMessage(1, 5))
    .optional(),

  // ─── CP-N1.2 — blend no diário. OPCIONAIS: builds antigos não mandam. ─────
  /**
   * Id do envio (UUID, gerado pelo app ao concluir o blend). Reenvio com o
   * mesmo id não cria outro blend nem repete XP/streak/missões. Ausente: o
   * servidor gera um (sem proteção contra duplicar).
   */
  clientRequestId: clientRequestIdSchema.optional(),
  /** Dia do blend no fuso do aparelho, no momento em que terminou. Ausente: hoje no fuso da conta. */
  localDate: localDateSchema.optional(),
  /**
   * CP-N1.2a — Refeição pela hora local do aparelho em que o blend TERMINOU
   * (mealSlotForLocalHour), calculada pelo app junto com clientRequestId e
   * localDate. Vale em qualquer localDate (inclusive o blend que passou pela
   * fila). Ausente (build antigo): o servidor usa a hora do envio e 'other'
   * quando localDate ≠ hoje.
   */
  mealSlot: mealSlotSchema.optional(),
  /**
   * CP-N1.4b — Hora em que o blend TERMINOU (ISO 8601 com fuso), gerada pelo
   * app junto com clientRequestId, localDate e mealSlot. O servidor só a usa
   * para a elegibilidade do streak/XP, e só se estiver nas últimas 36 h
   * (resolveBlendEligibilityInstant); fora disso, a hora do envio. Ausente
   * (build antigo): a hora do envio.
   */
  completedAt: z
    .string({ invalid_type_error: 'errors.validation.invalid_option' })
    .datetime({ offset: true, message: 'errors.validation.invalid_option' })
    .optional(),
  /** Parte bebida (BLEND_PORTION_FRACTIONS). Ausente: 1 (o servidor aplica). */
  portionFraction: blendPortionFractionSchema.optional(),
});

export type CreateBlendLogInput = z.infer<typeof createBlendLogSchema>;

// ─── CP-N2.1 — Respostas das rotas de blend (API → app e cache do aparelho) ──
// Formatos que já existiam (antes só travados pelas chaves nos testes da
// API). Campos opcionais aqui são os que a API omite quando não há valor.

const isoDateTimeSchema = z.string().datetime({ offset: true });

/** Um blend como as rotas devolvem (macros CHEIOS da receita, não a parte bebida). */
export const blendLogEntrySchema = z.object({
  id: z.string(),
  recipeName: z.string().nullable().optional(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  calories: z.number(),
  blendiModel: z.enum(blendiModelValues),
  durationSeconds: z.number(),
  rating: z.number().nullable().optional(),
  createdAt: isoDateTimeSchema,
});
export type BlendLogEntry = z.infer<typeof blendLogEntrySchema>;

/** POST /blend-logs (201 gravado e 200 reenvio: mesmo formato). */
export const createBlendLogResponseSchema = z.object({
  log: blendLogEntrySchema,
  currentStreak: z.number().int(),
  longestStreak: z.number().int(),
  blendCount: z.number().int(),
  xpAwarded: z.number(),
  leveledUp: z.boolean(),
  newLevel: z.number().int().nullable(),
  totalBlends: z.number().int(),
});
export type CreateBlendLogResponse = z.infer<typeof createBlendLogResponseSchema>;

/** GET /blend-logs/today (blends de hoje no fuso da conta, pelo dia gravado). */
export const blendLogsTodaySchema = z.object({
  totalProtein: z.number(),
  totalCarbs: z.number(),
  totalCalories: z.number(),
  blendCount: z.number().int(),
  logs: z.array(blendLogEntrySchema),
});
export type BlendLogsTodayResponse = z.infer<typeof blendLogsTodaySchema>;

export const blendHistoryDailyBreakdownItemSchema = z.object({
  date: z.string(),
  count: z.number().int(),
  protein: z.number(),
  carbs: z.number(),
  calories: z.number(),
});

/** GET /blend-logs/history (paginado; resumo e dias pelo dia gravado). */
export const blendHistorySchema = z.object({
  logs: z.array(blendLogEntrySchema),
  summary: z.object({
    totalProtein: z.number(),
    totalCarbs: z.number(),
    totalFat: z.number(),
    totalCalories: z.number(),
    blendCount: z.number().int(),
    averageDailyProtein: z.number(),
    averageDailyCalories: z.number(),
  }),
  dailyBreakdown: z.array(blendHistoryDailyBreakdownItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  totalPages: z.number().int(),
});
export type BlendHistoryResponse = z.infer<typeof blendHistorySchema>;