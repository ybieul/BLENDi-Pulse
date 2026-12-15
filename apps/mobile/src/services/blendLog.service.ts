import axios, { type AxiosError } from 'axios';
import {
  calculateLevel,
  type BlendHistoryResponse,
  type BlendLogEntry as SharedBlendLogEntry,
  type CreateBlendLogInput,
  type CreateBlendLogResponse,
} from '@blendi/shared';

import { api } from '../config/api';
import { trackEvent } from './analytics.service';
import { getApiErrorTranslationKey, readRetryAfterMs } from '../utils/error.utils';
import { createBlendSubmissionIds, markBlendRefused } from '../utils/pendingBlends.utils';
import { handleMissionResponse, handleXPResponse } from '../utils/xp.utils';
import type { TranslationKey } from '../locales/i18n';

 void calculateLevel;

interface ApiErrorResponse {
  success: false;
  code?: string;
  message?: string;
}

interface ApiEnvelope<T> {
  success: true;
  data: T;
}
type CreateBlendLogApiResponse = ApiEnvelope<CreateBlendLogResult>;
type GetBlendHistoryResponse = ApiEnvelope<BlendHistoryData>;

// CP-N2.1: formatos vêm do shared (os mesmos que a API testa no contrato e que
// validam o cache restaurado). Os nomes antigos ficam como apelidos.
export type BlendLogEntry = SharedBlendLogEntry;
export type CreateBlendLogResult = CreateBlendLogResponse;
export type BlendHistoryData = BlendHistoryResponse;
export type BlendHistoryDailyBreakdownItem = BlendHistoryData['dailyBreakdown'][number];
export type BlendHistorySummary = BlendHistoryData['summary'];

const BLEND_LOG_ERROR_TRANSLATION_KEYS = {
  'validation/invalid-input': 'errors.validation_invalid_input',
  'auth/unauthorized': 'errors.auth_unauthorized',
  'resource/not-found': 'errors.resource_not_found',
} as const;

export class BlendLogServiceError extends Error {
  constructor(
    message: string,
    public readonly translationKey: TranslationKey,
    public readonly apiCode?: string,
    /** CP-N1.2 — status HTTP; ausente = não houve resposta (sem rede ou timeout). */
    public readonly httpStatus?: number,
    /** CP-N2.3 — espera pedida num 429 (Retry-After), em ms. */
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'BlendLogServiceError';
  }
}

/**
 * CP-N1.2 — Códigos com que o servidor recusa o blend DE VEZ: reenviar não
 * adianta (dia com 100 registros, dia fora da janela de 30 dias, corpo
 * inválido). A fila tira o item e avisa; a tela não põe na fila.
 */
const PERMANENT_BLEND_LOG_ERROR_CODES: ReadonlySet<string> = new Set([
  'foodlog/daily-limit',
  'foodlog/date-out-of-window',
  'validation/invalid-input',
  // CP-N2.3: o id já é de outro tipo de registro — reenviar nunca vai passar.
  'foodlog/client-request-id-conflict',
]);

export function isPermanentBlendLogError(error: unknown): error is BlendLogServiceError {
  return (
    error instanceof BlendLogServiceError &&
    typeof error.apiCode === 'string' &&
    PERMANENT_BLEND_LOG_ERROR_CODES.has(error.apiCode.trim().toLowerCase())
  );
}

/** CP-N1.2 — Sem resposta do servidor (sem rede, timeout): tentar de novo depois, sem gastar tentativa. */
export function isNetworkBlendLogError(error: unknown): boolean {
  return error instanceof BlendLogServiceError && error.httpStatus === undefined;
}

function mapBlendLogErrorTranslationKey(error: AxiosError<ApiErrorResponse>): TranslationKey {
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

  return BLEND_LOG_ERROR_TRANSLATION_KEYS[
    normalizedCode as keyof typeof BLEND_LOG_ERROR_TRANSLATION_KEYS
  ] ?? getApiErrorTranslationKey(normalizedCode);
}

function toBlendLogServiceError(error: unknown): BlendLogServiceError {
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    const apiCode = error.response?.data?.code;

    return new BlendLogServiceError(
      error.response?.data?.message ?? error.message,
      mapBlendLogErrorTranslationKey(error),
      apiCode,
      error.response?.status,
      readRetryAfterMs(error),
    );
  }

  return new BlendLogServiceError(
    'Unexpected blend log service error.',
    'errors.network_internal_server_error',
  );
}

/**
 * POST /blend-logs. CP-N1.2: sempre com clientRequestId, localDate,
 * mealSlot (CP-N1.2a) e portionFraction (1 até a tela "Quanto você bebeu?"
 * do bloco 2). Quem chama passa o id, o dia e a refeição gerados no FIM do
 * blend (createBlendSubmissionIds), e o mesmo trio em todo reenvio. 201 = gravado agora; 200 = já estava gravado
 * (resposta perdida e reenviada) — os dois são sucesso, mesmo formato.
 */
export async function createBlendLog(
  input: CreateBlendLogInput,
  // CP-N2.3: a fila cancela o envio em andamento no logout.
  request: { signal?: AbortSignal } = {},
): Promise<CreateBlendLogResult> {
  const fallback = input.clientRequestId && input.localDate && input.mealSlot ? null : createBlendSubmissionIds();
  const body: CreateBlendLogInput = {
    ...input,
    clientRequestId: input.clientRequestId ?? fallback?.clientRequestId,
    localDate: input.localDate ?? fallback?.localDate,
    mealSlot: input.mealSlot ?? fallback?.mealSlot,
    portionFraction: input.portionFraction ?? 1,
  };
  try {
    const response = await api.post<CreateBlendLogApiResponse>(
      '/blend-logs',
      body,
      request.signal ? { signal: request.signal } : undefined,
    );
    const result = response.data.data;
    handleXPResponse(result);
    handleMissionResponse(result);
    // CP-N2.3 (achado #12): só no 201 (gravado AGORA). O 200 é o reenvio do
    // mesmo blend (a fila ou o "tentar de novo" mandando de novo) e contaria
    // o blend duas vezes no PostHog; enfileirar também não conta.
    if (response.status === 201) {
      trackEvent('blend_completed', {
        blendiModel: result.log.blendiModel,
        durationSeconds: result.log.durationSeconds,
      });
    }
    return result;
  } catch (error) {
    const serviceError = toBlendLogServiceError(error);
    // CP-N2.2: o "+ Registrar" deixa de tratar este blend como pendente.
    if (isPermanentBlendLogError(serviceError)) markBlendRefused(body.completedAt);
    throw serviceError;
  }
}

export async function getBlendHistory(
  from: string,
  to: string,
  page: number = 1,
  limit: number = 30
): Promise<BlendHistoryData> {
  try {
    const response = await api.get<GetBlendHistoryResponse>('/blend-logs/history', {
      params: {
        from,
        to,
        page,
        limit,
      },
    });

    return response.data.data;
  } catch (error) {
    throw toBlendLogServiceError(error);
  }
}