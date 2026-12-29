// apps/mobile/src/services/hydration.service.ts
// Serviço de hidratação — registra consumo de água no backend.
//
// Mantido separado do auth.service.ts para seguir o mesmo padrão de um
// arquivo por domínio adotado no resto da camada de serviços.

import axios, { type AxiosError } from 'axios';
import {
  calculateLevel,
  QUICK_WATER_GLASS_ML,
  type CreateHydrationLogResponse,
  type HydrationHistoryData,
  type HydrationLogEntry,
} from '@blendi/shared';

import { api } from '../config/api';
import { getApiErrorTranslationKey, readRetryAfterMs } from '../utils/error.utils';
import {
  createHydrationSubmissionIds,
  type HydrationSubmissionIds,
} from '../utils/hydrationSubmission.utils';
import { handleMissionResponse, handleXPResponse } from '../utils/xp.utils';

 void calculateLevel;

interface ApiErrorResponse {
  success: false;
  code?: string;
  message?: string;
}

// ─── Tipos de resposta ────────────────────────────────────────────────────────

// CP-N2.1: formatos do shared (contrato da API e validação do cache).
export type { HydrationLogEntry };

export type LogWaterResponse = {
  success: true;
  data: CreateHydrationLogResponse & { missionsUpdated?: string[] };
};

export type { HydrationHistoryData };
export type HydrationHistoryDailyBreakdownItem = HydrationHistoryData['dailyBreakdown'][number];

interface HydrationHistoryResponse {
  success: true;
  data: HydrationHistoryData;
}

const HYDRATION_ERROR_TRANSLATION_KEYS = {
  'auth/unauthorized': 'errors.auth_unauthorized',
  'resource/not-found': 'errors.resource_not_found',
  'validation/invalid-input': 'errors.validation_invalid_input',
} as const;

export class HydrationServiceError extends Error {
  constructor(
    message: string,
    public readonly translationKey: string,
    public readonly apiCode?: string,
    /** CP-N2.3 — status HTTP; ausente = sem resposta (sem rede ou timeout). */
    public readonly status?: number,
    /** CP-N2.3 — espera pedida num 429 (Retry-After), em ms. */
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'HydrationServiceError';
  }
}

function mapHydrationErrorTranslationKey(error: AxiosError<ApiErrorResponse>): string {
  if (error.code === 'ECONNABORTED') {
    return 'errors.network.timeout';
  }

  if (!error.response) {
    return 'errors.network.offline';
  }

  const normalizedCode = error.response.data?.code?.trim().toLowerCase();

  if (!normalizedCode) {
    return 'errors.network_internal_server_error';
  }

  return HYDRATION_ERROR_TRANSLATION_KEYS[
    normalizedCode as keyof typeof HYDRATION_ERROR_TRANSLATION_KEYS
  ] ?? getApiErrorTranslationKey(normalizedCode);
}

function toHydrationServiceError(error: unknown): HydrationServiceError {
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    const apiCode = error.response?.data?.code;

    return new HydrationServiceError(
      error.response?.data?.message ?? error.message,
      mapHydrationErrorTranslationKey(error),
      apiCode,
      error.response?.status,
      readRetryAfterMs(error),
    );
  }

  return new HydrationServiceError(
    'Unexpected hydration service error.',
    'errors.network_internal_server_error',
  );
}

// ─── Funções do serviço ───────────────────────────────────────────────────────

/**
 * Registra um consumo de água no backend.
 *
 * CP-N1.3: cada chamada (um toque) manda um clientRequestId novo e o dia
 * local do aparelho. Um reenvio da MESMA ação passa os mesmos `ids` (o
 * interceptor de 401 já reenvia o mesmo corpo): o servidor responde 200 com
 * o registro já gravado, sem duplicar.
 *
 * @param amountMl - Volume em mililitros (padrão: o copo da ação rápida, QUICK_WATER_GLASS_ML)
 * @param ids - Id do envio e dia; padrão: novos, gerados agora
 */
export async function logWater(
  amountMl: number = QUICK_WATER_GLASS_ML,
  // CP-N4.5: loggedAt = hora do toque (o servidor só aceita no dia do registro).
  ids: HydrationSubmissionIds & { loggedAt?: string } = createHydrationSubmissionIds(),
  // CP-N2.3: a fila cancela o envio em andamento no logout.
  request: { signal?: AbortSignal } = {}
): Promise<LogWaterResponse> {
  // CP-N2.1: o Diário passa ids com o dia navegado (copo num dia passado).
  // A resposta traz o total de HOJE (não do dia do registro): quem registra
  // em outro dia invalida o dia e não usa totalMl da resposta.
  try {
    const response = await api.post<LogWaterResponse>(
      '/hydration-logs',
      {
        amountMl,
        clientRequestId: ids.clientRequestId,
        localDate: ids.localDate,
        ...(ids.loggedAt !== undefined ? { loggedAt: ids.loggedAt } : {}),
      },
      request.signal ? { signal: request.signal } : undefined
    );
    handleXPResponse(response.data.data);
    handleMissionResponse(response.data.data);
    return response.data;
  } catch (error) {
    throw toHydrationServiceError(error);
  }
}

export async function getHydrationHistory(
  from: string,
  to: string,
  page: number = 1,
  limit: number = 30
): Promise<HydrationHistoryData> {
  try {
    const response = await api.get<HydrationHistoryResponse>('/hydration-logs/history', {
      params: {
        from,
        to,
        page,
        limit,
      },
    });

    return response.data.data;
  } catch (error) {
    throw toHydrationServiceError(error);
  }
}

/**
 * CP-N2.1 — DELETE /hydration-logs/:id (só o dono; 404 conta como apagado:
 * o registro já não existe).
 */
export async function deleteHydrationLog(id: string): Promise<void> {
  try {
    await api.delete(`/hydration-logs/${encodeURIComponent(id)}`);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return;
    throw toHydrationServiceError(error);
  }
}
