// CP-R3 — Tradução das mensagens de validação e de erro das telas de entrada
// (login, cadastro, código, esqueci e nova senha). Antes cada tela tinha uma
// cópia idêntica desta função; a lógica é a mesma:
// • mensagem serializada `{"key": "...", ...vars}` → t(key, vars);
// • issue do zod com mínimo/máximo → t(mensagem, { min } / { max });
// • qualquer outra coisa é tratada como chave literal.
import { useCallback } from 'react';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { TranslationKey } from '../../locales/i18n';

export type ValidationIssue = { message: string; code?: string; minimum?: number | bigint; maximum?: number | bigint };

export function useAuthMessage() {
  const { t } = useAppTranslation();
  return useCallback(
    (input: string | ValidationIssue): string => {
      const raw = typeof input === 'string' ? input : input.message;

      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && 'key' in parsed) {
          const { key, ...vars } = parsed as { key: TranslationKey } & Record<string, unknown>;
          return t(key, vars);
        }
      } catch {
        // não é uma mensagem serializada — trata como chave literal
      }

      if (typeof input !== 'string') {
        if (input.code === 'too_small' && typeof input.minimum === 'number') {
          return t(raw as TranslationKey, { min: input.minimum });
        }
        if (input.code === 'too_big' && typeof input.maximum === 'number') {
          return t(raw as TranslationKey, { max: input.maximum });
        }
      }

      return t(raw as TranslationKey);
    },
    [t]
  );
}
