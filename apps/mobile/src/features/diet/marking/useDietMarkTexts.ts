// apps/mobile/src/features/diet/marking/useDietMarkTexts.ts
// CP-N3.3 — Textos da marcação (card "Hoje", Diário e folha), todos pelo
// i18n e com a pontuação do idioma (diet.a11y.*) — nada montado no código.
// A linha da refeição é lida pelo leitor de tela com hora, nome, opção, kcal
// e estado (Tarefa 9).

import { useMemo } from 'react';
import { DIET_PORTION_FULL, isDietPortionFraction, type DietOptionLabel } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useDietFormat } from '../hooks/useDietFormat';
import { findDayOption, type DietDayMealView, type DietEffectiveMark } from './dietDayView';
import { DIET_PORTION_LABELS } from './dietMarkLabels';

export function useDietMarkTexts() {
  const { t } = useAppTranslation();
  const { formatKcal, formatMealTime, listText } = useDietFormat();

  return useMemo(() => {
    const optionLetter = (label: DietOptionLabel) => t(`diet.optionLetters.${label}`);

    /** Partes do estado: "Opção A", "½", "Pulei", "Comi diferente", "Aguardando envio"… */
    const markStateParts = (view: DietDayMealView, mark: DietEffectiveMark): string[] => {
      const parts: string[] = [];
      if (mark.status === 'skipped') parts.push(t('dietMark.status.skipped'));
      else if (mark.status === 'deviated') parts.push(t('dietMark.status.deviated'));
      else {
        const option = findDayOption(view.meal, mark.optionId);
        parts.push(option ? t('dietMark.optionName', { letter: optionLetter(option.label) }) : t('dietMark.status.eaten'));
        if (isDietPortionFraction(mark.portionFraction) && mark.portionFraction !== DIET_PORTION_FULL) {
          parts.push(t(DIET_PORTION_LABELS[mark.portionFraction].label));
        }
      }
      if (mark.phase === 'queued') parts.push(t('dietMark.status.pendingSync'));
      if (mark.phase === 'sending') parts.push(t('dietMark.status.sending'));
      return parts;
    };

    /** Na tela: "Opção A · ½" (separador visual dietMark.separator). */
    const markStateText = (view: DietDayMealView, mark: DietEffectiveMark): string =>
      markStateParts(view, mark).join(t('dietMark.separator'));

    /** Leitor de tela: as mesmas partes com a pontuação do idioma (diet.a11y.listSeparator), sem " · ". */
    const markStateA11y = (view: DietDayMealView, mark: DietEffectiveMark): string => listText(markStateParts(view, mark));

    /** Rótulo completo da linha (leitor de tela). */
    const rowA11y = (view: DietDayMealView): string => {
      const time = formatMealTime(view.meal.time);
      const option = view.mark ? findDayOption(view.meal, view.mark.optionId) : view.tapOption;
      const totals = view.mark ? view.mark.totals : (view.tapOption?.totals ?? null);
      return listText(
        [
          time,
          view.meal.name,
          option && view.mark?.status !== 'skipped' && view.mark?.status !== 'deviated'
            ? t('dietMark.optionName', { letter: optionLetter(option.label) })
            : null,
          totals && view.mark?.status !== 'skipped' ? t('dietMark.kcalA11y', { value: formatKcal(totals.calories) }) : null,
          ...(view.mark ? markStateParts(view, view.mark) : [t('dietMark.status.notMarked')]),
        ].filter((part): part is string => typeof part === 'string' && part.length > 0),
      );
    };

    return { optionLetter, markStateText, markStateA11y, rowA11y };
  }, [formatKcal, formatMealTime, listText, t]);
}
