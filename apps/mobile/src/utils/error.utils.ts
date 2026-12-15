import type { AxiosError } from 'axios';

import type { TranslationKey } from '../locales/i18n';

const DEFAULT_API_ERROR_TRANSLATION_KEY = 'errors.network_internal_server_error';

interface ApiErrorCodeResponse {
  code?: string | null;
}

export function getApiErrorTranslationKey(code?: string | null): TranslationKey {
  const normalizedCode = code?.trim().toLowerCase();

  if (!normalizedCode) {
    return DEFAULT_API_ERROR_TRANSLATION_KEY;
  }

  // O código de erro vem do backend e não é enumerável em tempo de
  // compilação, então a chave montada aqui não é estaticamente
  // verificável. É seguro mesmo assim: o i18next nunca lança erro por
  // chave ausente — no pior caso, uma chave sem tradução correspondente
  // aparece literalmente na tela em vez de quebrar o app. Este é o único
  // cast deste arquivo.
  return `errors.${normalizedCode.replace(/[/-]/g, '_')}` as TranslationKey;
}

export function getAxiosErrorTranslationKey<T extends ApiErrorCodeResponse>(
  error: AxiosError<T>
): TranslationKey {
  if (error.code === 'ECONNABORTED') {
    return 'errors.network.timeout';
  }

  if (!error.response) {
    return 'errors.network.offline';
  }

  return getApiErrorTranslationKey(error.response.data?.code);
}
// ─── CP-N2.3 — Ritmo do envio da fila: Retry-After do 429 ───────────────────

/** Teto da espera por um 429 dentro de UM envio da fila (mais que isso: para e tenta depois). */
export const RETRY_AFTER_MAX_MS = 60_000;

/**
 * Espera pedida pelo servidor num 429 (cabeçalho Retry-After, em segundos ou
 * data HTTP), em ms. Ausente/ilegível → undefined (quem chama usa backoff).
 */
export function readRetryAfterMs(error: unknown, now: number = Date.now()): number | undefined {
  const headers = (error as { response?: { headers?: Record<string, unknown> } } | null)?.response?.headers;
  if (!headers || typeof headers !== 'object') return undefined;
  const raw: unknown = headers['retry-after'] ?? headers['Retry-After'];
  const value: unknown = Array.isArray(raw) ? (raw as unknown[])[0] : raw;
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}
