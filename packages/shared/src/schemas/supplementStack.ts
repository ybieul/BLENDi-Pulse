import { z } from 'zod';

import { localDateSchema } from '../dates';
import { rangeErrorMessage } from '../utils/validationRange.utils';
import { clientRequestIdSchema } from './nutrition';

const supplementTimingValues = ['morning', 'preWorkout', 'postWorkout', 'evening', 'withMeal'] as const;
const MAX_SUPPLEMENT_STACK_ITEMS = 20;
const MAX_HISTORY_RANGE_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_DAILY_TARGET_COUNT = 20;

const isoDateStringSchema = z
  .string({
    required_error: 'errors.validation.required',
    invalid_type_error: 'errors.validation.required',
  })
  .min(1, 'errors.validation.required')
  .refine((value) => !Number.isNaN(Date.parse(value)), 'errors.validation.invalid_option');

export const supplementItemSchema = z.object({
  name: z
    .string({ required_error: 'errors.validation.required' })
    .trim()
    .min(1, 'errors.validation.required')
    .max(60, 'errors.validation.too_long'),

  dosage: z
    .string({ required_error: 'errors.validation.required' })
    .trim()
    .min(1, 'errors.validation.required')
    .max(30, 'errors.validation.too_long'),

  dailyTargetCount: z
    .number({
      invalid_type_error: rangeErrorMessage(1, MAX_DAILY_TARGET_COUNT),
    })
    .int('errors.validation.integer')
    .min(1, rangeErrorMessage(1, MAX_DAILY_TARGET_COUNT))
    .max(MAX_DAILY_TARGET_COUNT, rangeErrorMessage(1, MAX_DAILY_TARGET_COUNT))
    .optional()
    .default(1),

  timing: z.enum(supplementTimingValues, {
    required_error: 'errors.validation.required',
    message: 'errors.validation.invalid_option',
  }),

  isActive: z.boolean().optional().default(true),
});

// Teto checado antes dos itens (CP-1.1.1d) — ver updateItemsSchema em
// shoppingList.ts.
export const updateSupplementStackSchema = z
  .array(z.unknown(), { invalid_type_error: 'errors.validation.invalid_option' })
  .max(MAX_SUPPLEMENT_STACK_ITEMS, 'errors.validation.too_long')
  .pipe(z.array(supplementItemSchema));

export const historyQuerySchema = z
  .object({
    from: isoDateStringSchema,

    to: isoDateStringSchema,

    page: z
      .number({
        invalid_type_error: 'errors.validation.number_range',
      })
      .int('errors.validation.integer')
      .positive('errors.validation.number_range')
      .default(1),

    limit: z
      .number({
        invalid_type_error: rangeErrorMessage(1, 100),
      })
      .int('errors.validation.integer')
      .min(1, rangeErrorMessage(1, 100))
      .max(100, rangeErrorMessage(1, 100))
      .default(30),
  })
  .superRefine((value, ctx) => {
    const fromDate = new Date(value.from);
    const toDate = new Date(value.to);

    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      return;
    }

    if (fromDate >= toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'errors.validation.invalid_option',
      });
    }

    if (toDate.getTime() - fromDate.getTime() > MAX_HISTORY_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'errors.validation.invalid_option',
      });
    }
  });

export type SupplementItem = z.infer<typeof supplementItemSchema>;
export type UpdateSupplementStackInput = z.infer<typeof updateSupplementStackSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
// ─── CP-N2.1 — Resposta de GET /supplement-logs/history (API → app e cache) ──

/** Um suplemento num dia do histórico (o removido do stack vem do snapshot do registro). */
export const supplementHistoryItemSchema = z.object({
  supplementId: z.string(),
  name: z.string(),
  dosage: z.string(),
  timing: z.enum(supplementTimingValues),
  isActive: z.boolean(),
  order: z.number(),
  dailyTargetCount: z.number().int(),
});

export const supplementHistorySchema = z.object({
  history: z.array(
    z.object({
      date: z.string(),
      checkedSupplements: z.array(supplementHistoryItemSchema),
      missedSupplements: z.array(supplementHistoryItemSchema),
      /** 0–100 (percentual). */
      adherenceRate: z.number(),
    })
  ),
  summary: z.object({ averageAdherence: z.number() }),
});
export type SupplementHistoryResponse = z.infer<typeof supplementHistorySchema>;

// ─── CP-N4.2 — Check de suplemento pela fila offline ────────────────────────

/**
 * Corpo de POST e DELETE /supplement-stack/:id/check. Os dois campos são
 * opcionais: o build antigo não manda corpo (dia = hoje no fuso da conta,
 * sem proteção contra contar duas vezes). Com clientRequestId, o reenvio do
 * mesmo id não muda nada (idempotente); localDate passa pela janela do
 * diário (DATE_RULES), com o mesmo erro do FoodLog.
 */
export const supplementCheckSchema = z.object({
  localDate: localDateSchema.optional(),
  clientRequestId: clientRequestIdSchema.optional(),
});
export type SupplementCheckInput = z.infer<typeof supplementCheckSchema>;
