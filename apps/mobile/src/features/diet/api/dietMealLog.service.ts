// apps/mobile/src/features/diet/api/dietMealLog.service.ts
// CP-N3.3 — Marcar refeição da dieta e registrar Meus alimentos / refeição
// salva (rotas do CP-N3.3; contratos em packages/shared/src/schemas/dietMarking.ts):
//   GET  /diet-plan/day?date=          a dieta do dia (card "Hoje" e Diário).
//                                      404 dietPlan/not-found = sem dieta NESSE dia → null;
//                                      resposta conferida pelo schema (fora dele → erro genérico)
//   POST /diet-plan/meals/:mealId/log  marca (201 created / 200 replaced|unchanged)
//   POST /food-logs  { userFoodId, … } registra um alimento de Meus alimentos
//   POST /saved-meals/:id/log          registra uma refeição salva
//
// Erros: DietServiceError (preserva código, status, data e errors[] — a fila
// e as telas leem daí). `signal`: a fila cancela o envio em andamento no
// logout. Nenhum dado do registro vai em mensagem de erro (só o código).

import {
  DIET_PLAN_ERROR_CODES,
  dietDayResponseSchema,
  type DietDayResponse,
  type DietMealLogResponse,
  type FoodLogResponse,
  type LocalDate,
  type LogSavedMealInput,
  type MarkDietMealInput,
  type UserFoodLogInput,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { DietServiceError, toDietServiceError } from './dietServiceError';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

export interface DietRequestOptions {
  signal?: AbortSignal;
}

function requestConfig(options: DietRequestOptions): { signal: AbortSignal } | undefined {
  return options.signal ? { signal: options.signal } : undefined;
}

/** O 404 de "sem dieta neste dia" (só ele vira `null` — C4 do CP-N3.2). */
function isNoDietForDay(error: DietServiceError): boolean {
  return error.status === 404 && error.hasCode(DIET_PLAN_ERROR_CODES.notFound);
}

/** GET /diet-plan/day — a dieta do dia resolvida; null = sem dieta valendo nesse dia. */
export async function getDietDay(date: LocalDate, options: DietRequestOptions = {}): Promise<DietDayResponse | null> {
  let body: unknown;
  try {
    const response = await api.get<unknown>('/diet-plan/day', {
      params: { date },
      ...requestConfig(options),
    });
    body = response.data;
  } catch (error) {
    const typed = toDietServiceError(error);
    if (isNoDietForDay(typed)) return null;
    throw typed;
  }
  // Conferida pelo schema do shared (vai para o aparelho — M8). Nunca a
  // mensagem do Zod (pode citar valores): só o erro genérico.
  const envelope = body as { data?: unknown } | null;
  const parsed = dietDayResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) throw toDietServiceError(null);
  return parsed.data.day;
}

/** POST /diet-plan/meals/:mealId/log — marca (ou substitui a marcação do dia — decisão 1). */
export async function postDietMealLog(
  mealId: string,
  body: MarkDietMealInput,
  options: DietRequestOptions = {},
): Promise<DietMealLogResponse> {
  try {
    const response = await api.post<ApiEnvelope<DietMealLogResponse>>(
      `/diet-plan/meals/${encodeURIComponent(mealId)}/log`,
      body,
      requestConfig(options),
    );
    return response.data.data;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** POST /food-logs na forma "Meus alimentos" (o servidor calcula os valores). */
export async function postUserFoodLog(body: UserFoodLogInput, options: DietRequestOptions = {}): Promise<FoodLogResponse> {
  try {
    const response = await api.post<ApiEnvelope<{ foodLog: FoodLogResponse }>>('/food-logs', body, requestConfig(options));
    return response.data.data.foodLog;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** POST /saved-meals/:id/log — a refeição salva inteira × porção. */
export async function postSavedMealLog(
  savedMealId: string,
  body: LogSavedMealInput,
  options: DietRequestOptions = {},
): Promise<FoodLogResponse> {
  try {
    const response = await api.post<ApiEnvelope<{ foodLog: FoodLogResponse }>>(
      `/saved-meals/${encodeURIComponent(savedMealId)}/log`,
      body,
      requestConfig(options),
    );
    return response.data.data.foodLog;
  } catch (error) {
    throw toDietServiceError(error);
  }
}
