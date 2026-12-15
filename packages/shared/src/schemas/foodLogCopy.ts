// packages/shared/src/schemas/foodLogCopy.ts
// CP-N2.3 — Copiar registros de um dia para outro (POST /food-logs/copy, só
// Pro). "Igual a ontem?", "Copiar para hoje", "Copiar dia para…".
//
// • Sem logIds e sem mealSlot: o dia inteiro. Com mealSlot: só os registros
//   daquela refeição ("copiar refeição"). Com logIds: só esses registros.
//   logIds e mealSlot juntos → 400 (pedido ambíguo).
// • mealSlot é FILTRO, não destino: a cópia fica sempre na mesma refeição do
//   registro de origem (decisão do CP-N2.3 — "copiar para outra refeição"
//   não existe na tela; se um dia existir, entra como campo próprio,
//   targetMealSlot, sem mudar o sentido deste).
// • fromDate ≠ toDate. A janela de datas (hoje − 30 … hoje + 1, fuso da
//   conta) é conferida no servidor, como nas outras rotas.
// • clientRequestId: um por AÇÃO (toque). O mesmo id devolve o mesmo
//   resultado sem copiar de novo.

import { z } from 'zod';

import { localDateSchema } from '../dates';
import { NUTRIENT_LIMITS, clientRequestIdSchema, foodLogSchema, mealSlotSchema } from './nutrition';

/** Código do 403 de recurso só do Pro (o mesmo do requirePro da API). */
export const PLAN_PRO_REQUIRED_CODE = 'plan/pro-required';

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

export const copyFoodLogsSchema = z
  .object({
    fromDate: localDateSchema,
    toDate: localDateSchema,
    logIds: z
      .array(z.string().regex(OBJECT_ID_PATTERN, 'errors.validation.invalid_option'))
      .min(1, 'errors.validation.required')
      .max(NUTRIENT_LIMITS.logsPerDayMax, 'errors.validation.too_long')
      .optional(),
    mealSlot: mealSlotSchema.optional(),
    clientRequestId: clientRequestIdSchema,
  })
  .strict()
  .refine(value => value.fromDate !== value.toDate, {
    message: 'errors.validation.invalid_option',
    path: ['toDate'],
  })
  .refine(value => !(value.logIds !== undefined && value.mealSlot !== undefined), {
    message: 'errors.validation.invalid_option',
    path: ['logIds'],
  });
export type CopyFoodLogsInput = z.input<typeof copyFoodLogsSchema>;
export type CopyFoodLogsData = z.output<typeof copyFoodLogsSchema>;

/** Resposta (201 copiado agora; 200 reenvio do mesmo clientRequestId). */
export const copyFoodLogsResponseSchema = z.object({
  foodLogs: z.array(foodLogSchema),
  count: z.number().int().min(0),
});
export type CopyFoodLogsResponse = z.infer<typeof copyFoodLogsResponseSchema>;
