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
import { clientRequestIdSchema } from './nutrition';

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
});
export type CreateHydrationLogInput = z.input<typeof createHydrationLogSchema>;
export type CreateHydrationLogData = z.output<typeof createHydrationLogSchema>;
