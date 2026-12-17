// apps/mobile/src/features/diet/api/dietServiceError.ts
// CP-N3.2 — Erro dos serviços da dieta (/user-foods, /saved-meals, /diet-plan).
//
// Diferente do NutritionServiceError (que só guarda código e status), este
// PRESERVA o que as telas da dieta precisam do corpo de erro da API:
//   • `data` — ex.: 403 plan/pro-required com { limit: 'user_foods', max }
//     (lido por readDietQuotaErrorData do shared → `quota`);
//   • `errors[]` — 400 validation/invalid-input com { field, message } por
//     campo (a mensagem é chave i18n ou JSON de faixa; ver
//     model/validationMessages.ts). CP-N3.3: item sem conta traz também
//     `reason` (DIET_ITEM_PROBLEM_CODES — readDietFieldIssues do shared); o
//     app mostra diet.unresolved.<reason> no item.
// Nenhum dado da dieta vai na mensagem (risco I1): só a mensagem técnica da
// API/axios, o código e a chave de tradução.

import axios from 'axios';
import {
  PLAN_PRO_REQUIRED_CODE,
  readDietFieldIssues,
  readDietQuotaErrorData,
  type DietItemProblemCode,
  type DietQuotaErrorData,
} from '@blendi/shared';

import type { TranslationKey } from '../../../locales/i18n';
import { getAxiosErrorTranslationKey } from '../../../utils/error.utils';

/** Um erro de campo do 400 (o `field` usa o caminho do schema: 'meals.0.name'). */
export interface DietFieldError {
  field: string;
  message: string;
  /** CP-N3.3 — motivo do item sem conta (ausente nos erros de schema). */
  reason?: DietItemProblemCode;
}

interface DietApiErrorBody {
  success?: false;
  code?: string;
  message?: string;
  errors?: unknown;
  data?: unknown;
}

function readFieldErrors(value: unknown): DietFieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const record = entry as { field?: unknown; message?: unknown } | null;
    if (!record || typeof record.field !== 'string' || typeof record.message !== 'string') return [];
    // Motivo desconhecido (API mais nova) não derruba o erro: só fica sem `reason`.
    const reason = readDietFieldIssues([entry])[0]?.reason;
    return [{ field: record.field, message: record.message, ...(reason !== undefined && { reason }) }];
  });
}

/** Compara códigos da API sem diferenciar caixa (a API usa camelCase: dietPlan/…). */
export function sameApiCode(a: string | undefined | null, b: string): boolean {
  return typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

export class DietServiceError extends Error {
  constructor(
    message: string,
    public readonly translationKey: TranslationKey,
    public readonly apiCode?: string,
    public readonly status?: number,
    /** `data` do corpo de erro, como veio (ex.: { limit, max }). */
    public readonly data?: unknown,
    /** `errors[]` do corpo de erro (400 por campo). */
    public readonly errors: ReadonlyArray<DietFieldError> = [],
    /** A requisição passou do tempo (ECONNABORTED/ETIMEDOUT): pode ter chegado ao servidor. */
    public readonly timedOut = false,
    /** Erro que não veio do transporte (não é do axios): nunca é "sem internet". */
    public readonly unexpected = false,
  ) {
    super(message);
    this.name = 'DietServiceError';
  }

  /**
   * Sem resposta do servidor (sem internet OU tempo esgotado): o pedido pode
   * ter chegado (C1). Erro inesperado (não axios) não conta.
   */
  get noResponse(): boolean {
    return this.status === undefined && !this.unexpected;
  }

  /** Sem internet (sem resposta e SEM ser tempo esgotado — B5: timeout tem texto próprio). */
  get isNetwork(): boolean {
    return this.noResponse && !this.timedOut;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** 403 plan/pro-required (cota do grátis ou recurso Pro). */
  get isProRequired(): boolean {
    return sameApiCode(this.apiCode, PLAN_PRO_REQUIRED_CODE);
  }

  /** { limit: 'user_foods' | 'saved_meals', max } do 403 de cota; null se não for. */
  get quota(): DietQuotaErrorData | null {
    return readDietQuotaErrorData(this.data);
  }

  hasCode(code: string): boolean {
    return sameApiCode(this.apiCode, code);
  }
}

export function isDietServiceError(error: unknown): error is DietServiceError {
  return error instanceof DietServiceError;
}

export function toDietServiceError(error: unknown): DietServiceError {
  if (error instanceof DietServiceError) return error;
  if (axios.isAxiosError<DietApiErrorBody>(error)) {
    const body = error.response?.data;
    return new DietServiceError(
      // Mensagem técnica (inglês, da API ou do axios): nunca dados da dieta.
      body?.message ?? error.message,
      getAxiosErrorTranslationKey(error),
      body?.code,
      error.response?.status,
      body?.data,
      readFieldErrors(body?.errors),
      error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT',
    );
  }
  return new DietServiceError(
    'Unexpected diet service error.',
    'errors.network_internal_server_error',
    undefined,
    undefined,
    undefined,
    [],
    false,
    true,
  );
}
