// apps/mobile/src/services/nutrition.service.ts
// CP-N2.1 — Diário: o dia (GET /nutrition/day), o período
// (GET /nutrition/history), editar (PATCH /food-logs/:id) e apagar
// (DELETE /food-logs/:id) registros de comida.
//
// Tipos vêm do shared (os mesmos schemas do contrato da API e da validação do
// cache restaurado). Nenhum dado de registro vai para log ou PostHog: o erro
// carrega só o código da API e a chave de tradução.

import axios from 'axios';
import type {
  CreateFoodLogInput,
  FoodLogResponse,
  LocalDate,
  NutritionDayResponse,
  NutritionHistoryResponse,
  UpdateFoodLogInput,
} from '@blendi/shared';

import { api } from '../config/api';
import type { TranslationKey } from '../locales/i18n';
import { getAxiosErrorTranslationKey } from '../utils/error.utils';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

interface ApiErrorResponse {
  success: false;
  code?: string;
  message?: string;
}

export class NutritionServiceError extends Error {
  constructor(
    message: string,
    public readonly translationKey: TranslationKey,
    public readonly apiCode?: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'NutritionServiceError';
  }

  /** Sem resposta do servidor (offline, timeout). */
  get isNetwork(): boolean {
    return this.status === undefined;
  }

  /** O registro já não existe no servidor (apagado em outro aparelho, por ex.). */
  get isNotFound(): boolean {
    return this.status === 404;
  }
}

export function toNutritionServiceError(error: unknown): NutritionServiceError {
  if (error instanceof NutritionServiceError) return error;
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    const typed = error;
    return new NutritionServiceError(
      // Mensagem técnica (inglês, da API ou do axios): nunca dados do registro.
      typed.response?.data?.message ?? typed.message,
      getAxiosErrorTranslationKey(typed),
      typed.response?.data?.code,
      typed.response?.status,
    );
  }
  return new NutritionServiceError('Unexpected nutrition service error.', 'errors.network_internal_server_error');
}

/** GET /nutrition/day?date= — tudo do dia (registros, somas, metas, água, suplementos). */
export async function getNutritionDay(localDate: LocalDate): Promise<NutritionDayResponse> {
  try {
    const response = await api.get<ApiEnvelope<NutritionDayResponse>>('/nutrition/day', {
      params: { date: localDate },
    });
    return response.data.data;
  } catch (error) {
    throw toNutritionServiceError(error);
  }
}

/** GET /nutrition/history?from=&to= — um resumo por dia do período. */
export async function getNutritionHistory(from: LocalDate, to: LocalDate): Promise<NutritionHistoryResponse> {
  try {
    const response = await api.get<ApiEnvelope<NutritionHistoryResponse>>('/nutrition/history', {
      params: { from, to },
    });
    return response.data.data;
  } catch (error) {
    throw toNutritionServiceError(error);
  }
}

/**
 * CP-N2.2 — POST /food-logs (registro manual). O mesmo `clientRequestId` num
 * reenvio devolve o registro JÁ gravado (200), com o conteúdo de quando foi
 * gravado — quem mudou o formulário entre as tentativas confere a resposta.
 */
export async function createFoodLog(input: CreateFoodLogInput): Promise<FoodLogResponse> {
  try {
    const response = await api.post<ApiEnvelope<{ foodLog: FoodLogResponse }>>('/food-logs', input);
    return response.data.data.foodLog;
  } catch (error) {
    throw toNutritionServiceError(error);
  }
}

/**
 * PATCH /food-logs/:id. Manual: itens, refeição e dia (dentro da janela).
 * Blend: só refeição e porção (o resto → 409 foodLog/not-editable).
 */
export async function updateFoodLog(id: string, input: UpdateFoodLogInput): Promise<FoodLogResponse> {
  try {
    const response = await api.patch<ApiEnvelope<{ foodLog: FoodLogResponse }>>(
      `/food-logs/${encodeURIComponent(id)}`,
      input,
    );
    return response.data.data.foodLog;
  } catch (error) {
    throw toNutritionServiceError(error);
  }
}

/**
 * DELETE /food-logs/:id (manual ou blend — o blend leva junto o BlendLog).
 * 404 conta como apagado: o registro já não existe (o objetivo foi atingido).
 */
export async function deleteFoodLog(id: string): Promise<void> {
  try {
    await api.delete(`/food-logs/${encodeURIComponent(id)}`);
  } catch (error) {
    const serviceError = toNutritionServiceError(error);
    if (serviceError.isNotFound) return;
    throw serviceError;
  }
}
