// packages/shared/src/schemas/hydration.ts
// CP-N1.3 — Registro de água (POST /hydration-logs) pronto para o diário.
//
// • amountMl: a mesma faixa de antes (inteiro de 1 a HYDRATION_LOG_AMOUNT_MAX_ML);
//   ausente ou null = o copo da ação rápida (QUICK_WATER_GLASS_ML). Qualquer
//   valor inválido dá a mesma chave de sempre (errors.validation.integer).
// • clientRequestId (UUID, minúsculo na saída) e localDate: opcionais. O
//   build antigo manda só amountMl e continua funcionando (sem proteção
//   contra duplicar; dia = hoje no fuso da conta).

import { z } from 'zod';

import { localDateSchema } from '../dates';
import { QUICK_WATER_GLASS_ML } from '../planLimits';
import { clientRequestIdSchema, hydrationLogEntrySchema, loggedAtSchema } from './nutrition';

/**
 * 5 litros num registro: cobre o registro manual de um dia inteiro de uma
 * vez e fecha a validação sem teto que existia antes (valor que já estava em
 * hydration.controller.ts, movido para cá sem mudar).
 */
export const HYDRATION_LOG_AMOUNT_MIN_ML = 1;
export const HYDRATION_LOG_AMOUNT_MAX_ML = 5000;

const AMOUNT_MESSAGE = 'errors.validation.integer';

const amountMlSchema = z.preprocess(
  value => (value === null ? undefined : value),
  z
    .number({ invalid_type_error: AMOUNT_MESSAGE })
    .int(AMOUNT_MESSAGE)
    .min(HYDRATION_LOG_AMOUNT_MIN_ML, AMOUNT_MESSAGE)
    .max(HYDRATION_LOG_AMOUNT_MAX_ML, AMOUNT_MESSAGE)
    .default(QUICK_WATER_GLASS_ML)
);

export const createHydrationLogSchema = z.object({
  amountMl: amountMlSchema,
  clientRequestId: clientRequestIdSchema.optional(),
  localDate: localDateSchema.optional(),
  /** CP-N4.5 — hora do toque (resolveLoggedAt no servidor). */
  loggedAt: loggedAtSchema,
});
export type CreateHydrationLogInput = z.input<typeof createHydrationLogSchema>;
export type CreateHydrationLogData = z.output<typeof createHydrationLogSchema>;

// ─── CP-N2.1 — Respostas das rotas de água (API → app e cache do aparelho) ──

/** POST /hydration-logs (201 gravado e 200 reenvio). totalMl/goalMl são de HOJE na conta, não do dia do registro. */
export const createHydrationLogResponseSchema = z.object({
  log: hydrationLogEntrySchema,
  totalMl: z.number(),
  goalMl: z.number(),
  xpAwarded: z.number(),
  leveledUp: z.boolean(),
  newLevel: z.number().int().nullable(),
});
export type CreateHydrationLogResponse = z.infer<typeof createHydrationLogResponseSchema>;

/** GET /hydration-logs/today (registros mais novos primeiro). */
export const hydrationTodaySchema = z.object({
  totalMl: z.number(),
  goalMl: z.number(),
  logs: z.array(hydrationLogEntrySchema),
});
export type HydrationTodayData = z.infer<typeof hydrationTodaySchema>;

/** GET /hydration-logs/history (paginado; dias pelo localDate gravado). */
export const hydrationHistorySchema = z.object({
  logs: z.array(hydrationLogEntrySchema),
  summary: z.object({
    totalMl: z.number(),
    averageDailyMl: z.number(),
  }),
  dailyBreakdown: z.array(z.object({ date: z.string(), totalMl: z.number() })),
  dailyHydrationTarget: z.number(),
  total: z.number().int(),
  page: z.number().int(),
  totalPages: z.number().int(),
});
export type HydrationHistoryData = z.infer<typeof hydrationHistorySchema>;
