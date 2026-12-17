// apps/mobile/src/features/diet/model/validationMessages.ts
// CP-N3.2 (risco E1) — Mensagens de validação dos schemas do shared e dos
// `errors[]` do 400 da API → texto na tela.
//
// A mensagem é uma chave i18n ('errors.validation.required') OU um JSON de
// faixa ({"key":"errors.validation.number_range","min":0,"max":5000} —
// rangeErrorMessage do shared), porque o i18n precisa dos dois limites na
// mesma frase. Os limites são formatados no idioma ("0,1", não "0.1").

import type { TFunction } from 'i18next';

import type { TranslationKey } from '../../../locales/i18n';

export interface ValidationMessageParts {
  key: string;
  min?: number;
  max?: number;
}

const FALLBACK_KEY = 'errors.validation.invalid_option';

/** Separa a chave e os limites. Texto que não é chave nem JSON → chave genérica. */
export function parseValidationMessage(message: string): ValidationMessageParts {
  const trimmed = message.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { key?: unknown; min?: unknown; max?: unknown };
      if (typeof parsed.key === 'string') {
        return {
          key: parsed.key,
          ...(typeof parsed.min === 'number' && { min: parsed.min }),
          ...(typeof parsed.max === 'number' && { max: parsed.max }),
        };
      }
    } catch {
      // Cai na chave genérica abaixo.
    }
    return { key: FALLBACK_KEY };
  }
  return { key: /^[a-z][\w.-]*$/i.test(trimmed) && trimmed.includes('.') ? trimmed : FALLBACK_KEY };
}

/**
 * Texto traduzido. `formatNumber` = formatDecimal do useFormatNumbers (vírgula
 * no pt-BR). Parâmetros extras (ex.: { max } do too_long) entram em `params`.
 */
export function translateValidationMessage(
  message: string,
  t: TFunction<'translation'>,
  formatNumber: (value: number) => string,
  params: Record<string, string | number> = {},
): string {
  const parts = parseValidationMessage(message);
  return String(
    t(parts.key as TranslationKey, {
      ...params,
      ...(parts.min !== undefined && { min: formatNumber(parts.min) }),
      ...(parts.max !== undefined && { max: formatNumber(parts.max) }),
    }),
  );
}
