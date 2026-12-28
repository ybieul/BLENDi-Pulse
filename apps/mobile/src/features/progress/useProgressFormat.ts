// CP-N4.1 — Formatação do Progresso, montada uma vez e passada às seções.
import { useMemo } from 'react';
import { ML_PER_LITER, PERCENT_SCALE, WATER_HERO_DECIMALS } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useUnits } from '../../hooks/useUnits';
import { formatFixedDecimal } from '../../utils/formatNumbers';
import { localDateFormat, type LocalDateFormat } from '../../utils/localDateFormat';
import { mlToFlOz } from '../../utils/volumeUnits';

/** Fração → porcentagem inteira. */
export function toPercent(ratio: number): number {
  return Math.round(ratio * PERCENT_SCALE);
}

export interface ProgressFormat {
  date: LocalDateFormat;
  count: (value: number) => string;
  percent: (ratio: number) => string;
  /** CP-N4.2 — volume de água: litros (ou fl oz no imperial), uma casa: { value: '2,3', unit: 'L' }. */
  water: (ml: number) => { value: string; unit: string };
}

export function useProgressFormat(): ProgressFormat {
  const { locale, t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { unitSystem, volumeUnit } = useUnits();
  return useMemo(
    () => ({
      date: localDateFormat(locale),
      count: value => formatCount(Math.round(value)),
      percent: ratio => formatCount(toPercent(ratio)),
      water: ml =>
        unitSystem === 'imperial'
          ? { value: formatFixedDecimal(mlToFlOz(ml), locale, WATER_HERO_DECIMALS), unit: volumeUnit }
          : { value: formatFixedDecimal(ml / ML_PER_LITER, locale, WATER_HERO_DECIMALS), unit: t('progress.water.liters') },
    }),
    [formatCount, locale, t, unitSystem, volumeUnit],
  );
}
