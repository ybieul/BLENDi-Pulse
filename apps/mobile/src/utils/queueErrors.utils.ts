// CP-N2.3 — Como a fila (e quem decide "salvar agora ou pôr na fila") lê um
// erro de envio, igual para blend, registro rápido e água.
//
//   network     sem resposta (sem rede, timeout): espera a rede, não gasta tentativa;
//   rateLimited 429: espera o Retry-After (ou backoff), não gasta tentativa;
//   session     401 depois do interceptor (sessão pendente): espera a sessão
//               voltar, não gasta tentativa (antes gastava — achado da auditoria);
//   permanent   recusa definitiva (dia com 100, fora da janela, corpo inválido):
//               sai da fila com aviso, nunca reenvia;
//   server      5xx e outros: gasta UMA tentativa;
//   unknown     erro que não veio de um serviço (bug): na fila conta como
//               server; na hora de registrar NÃO vai para a fila (mostra o erro).

//
// Sem import dos serviços (lê os campos dos erros deles — BlendLogServiceError,
// NutritionServiceError, HydrationServiceError, SupplementStackServiceError): o Desfazer e as telas usam
// isto sem carregar o cliente da API.

import {
  DIET_PLAN_ERROR_CODES,
  PLAN_PRO_REQUIRED_CODE,
  SAVED_MEAL_ERROR_CODES,
  USER_FOOD_ERROR_CODES,
} from '@blendi/shared';

import type { TranslationKey } from '../locales/i18n';

/** Códigos com que o servidor recusa um registro DE VEZ (os mesmos para todos os tipos). */
export const PERMANENT_LOG_ERROR_CODES: ReadonlySet<string> = new Set(
  [
    'foodlog/daily-limit',
    'foodlog/date-out-of-window',
    'validation/invalid-input',
    // CP-N2.3: o id já é de outro tipo de registro — reenviar nunca vai passar.
    'foodlog/client-request-id-conflict',
    // CP-N3.3 (M3) — marcação da dieta, Meus alimentos e refeição salva:
    // a refeição/opção não existe na versão da dieta DO DIA, não há dieta
    // nesse dia, opção vazia, opção B/C no grátis, alimento ou refeição salva
    // que não existe (ou é de outra conta). Reenviar nunca vai passar.
    DIET_PLAN_ERROR_CODES.mealNotFound,
    DIET_PLAN_ERROR_CODES.optionNotFound,
    DIET_PLAN_ERROR_CODES.optionEmpty,
    DIET_PLAN_ERROR_CODES.notFound,
    DIET_PLAN_ERROR_CODES.dateOutOfWindow,
    PLAN_PRO_REQUIRED_CODE,
    USER_FOOD_ERROR_CODES.notFound,
    USER_FOOD_ERROR_CODES.invalidId,
    SAVED_MEAL_ERROR_CODES.notFound,
    SAVED_MEAL_ERROR_CODES.invalidId,
    // CP-N4.2 — check de suplemento: o suplemento saiu do stack (ou o registro
    // a desfazer não existe, no build sem id). Reenviar nunca vai passar.
    'supplement/not-found',
    'supplement-log/not-found',
  ].map(code => code.toLowerCase()),
);

export type QueueErrorKind =
  | { kind: 'network' }
  | { kind: 'rateLimited'; retryAfterMs?: number }
  | { kind: 'session' }
  | { kind: 'permanent'; translationKey: TranslationKey; apiCode: string }
  | { kind: 'server' }
  | { kind: 'unknown' };

interface ErrorFacts {
  status?: number;
  apiCode?: string;
  retryAfterMs?: number;
  translationKey: string;
}

interface ServiceErrorShape {
  translationKey?: unknown;
  /** CP-N3.3 (M15) — DietServiceError de um erro que não veio do transporte (bug). */
  unexpected?: unknown;
  httpStatus?: unknown;
  status?: unknown;
  apiCode?: unknown;
  retryAfterMs?: unknown;
}

/** Erro de um dos serviços (tem translationKey); outro erro qualquer → null. */
function factsOf(error: unknown): ErrorFacts | null {
  if (!(error instanceof Error)) return null;
  const shape = error as ServiceErrorShape;
  if (typeof shape.translationKey !== 'string') return null;
  // M15: erro inesperado sem status NÃO é "sem rede" (não vai para a fila).
  if (shape.unexpected === true) return null;
  const rawStatus = shape.httpStatus ?? shape.status;
  return {
    status: typeof rawStatus === 'number' ? rawStatus : undefined,
    apiCode: typeof shape.apiCode === 'string' ? shape.apiCode : undefined,
    retryAfterMs: typeof shape.retryAfterMs === 'number' ? shape.retryAfterMs : undefined,
    translationKey: shape.translationKey,
  };
}

export function classifyQueueError(error: unknown): QueueErrorKind {
  const facts = factsOf(error);
  if (!facts) return { kind: 'unknown' };
  if (facts.status === undefined) return { kind: 'network' };
  if (facts.status === 429) return { kind: 'rateLimited', retryAfterMs: facts.retryAfterMs };
  if (facts.status === 401) return { kind: 'session' };
  const code = facts.apiCode?.trim().toLowerCase();
  if (code && PERMANENT_LOG_ERROR_CODES.has(code)) {
    return { kind: 'permanent', translationKey: facts.translationKey as TranslationKey, apiCode: code };
  }
  return { kind: 'server' };
}

/** Na hora de registrar: este erro manda o registro para a fila (em vez de mostrar erro)? */
export function shouldQueueAfterError(error: unknown): boolean {
  const { kind } = classifyQueueError(error);
  return kind !== 'permanent' && kind !== 'unknown';
}
