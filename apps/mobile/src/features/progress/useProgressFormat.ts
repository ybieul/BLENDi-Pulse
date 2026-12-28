// CP-N4.1 — Formatação do Progresso, montada uma vez e passada às seções.
import { useMemo } from 'react';
import { PERCENT_SCALE } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { localDateFormat, type LocalDateFormat } from '../../utils/localDateFormat';

/** Fração → porcentagem inteira. */
export function toPercent(ratio: number): number {
  return Math.round(ratio * PERCENT_SCALE);
}

export interface ProgressFormat {
  date: LocalDateFormat;
  count: (value: number) => string;
  percent: (ratio: number) => string;
}

export function useProgressFormat(): ProgressFormat {
  const { locale } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  return useMemo(
    () => ({
      date: localDateFormat(locale),
      count: value => formatCount(Math.round(value)),
      percent: ratio => formatCount(toPercent(ratio)),
    }),
    [formatCount, locale],
  );
}
