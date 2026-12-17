// apps/mobile/src/features/diet/register/useRegisterDietMeal.ts
// CP-N3.3 (Tarefa 6) — A opção "Refeição da dieta" do Painel "+": a PRÓXIMA
// refeição pendente de hoje (nextPendingDietMeal — por horário, só do tipo
// de dia), com hora, nome, opção que o toque marca e kcal.
//
// Quando a opção NÃO aparece (decisão documentada no relatório do N3.3):
//   • sem dieta ativa, só metas (formato sem refeições) ou dieta ainda
//     carregando / indisponível offline (o Painel não "pula" depois);
//   • TODAS as refeições de hoje já marcadas (comi, pulei, comi diferente,
//     ou na fila): nada a marcar — mudar uma marcação é pelo card "Hoje" ou
//     pelo Diário (segurar / tocar na linha marcada);
//   • a próxima pendente não tem opção para o toque (refeição sem opções).
// O toque marca pelo useDietMealMarker (o MESMO do card), DEPOIS de a folha
// fechar (M11) — quem faz isso é o RegisterSheet.

import { useMemo } from 'react';
import type { LocalDate } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useDietFormat } from '../hooks/useDietFormat';
import type { DietDayMealView } from '../marking/dietDayView';
import { nextPendingDietMeal, useDietDayView } from '../marking/useDietDay';
import { useDietMarkTexts } from '../marking/useDietMarkTexts';

export interface RegisterDietMeal {
  view: DietDayMealView;
  /** "12:30 · Almoço · Opção A · 520 kcal" (partes que existirem). */
  subtitle: string;
  /** O mesmo, lido pelo leitor de tela (kcal por extenso). */
  a11y: string;
}

export function useRegisterDietMeal(localDate: LocalDate): RegisterDietMeal | null {
  const { t } = useAppTranslation();
  const { formatKcal, formatMealTime, listText } = useDietFormat();
  const texts = useDietMarkTexts();
  const { status, view } = useDietDayView(localDate);

  return useMemo(() => {
    if (status !== 'ready') return null;
    const next = nextPendingDietMeal(view);
    const option = next?.tapOption ?? null;
    if (!next || !option) return null;
    const time = formatMealTime(next.meal.time);
    const optionName = t('dietMark.optionName', { letter: texts.optionLetter(option.label) });
    const visible = [time, next.meal.name, optionName, option.totals ? t('dietMark.kcal', { value: formatKcal(option.totals.calories) }) : null];
    const spoken = [time, next.meal.name, optionName, option.totals ? t('dietMark.kcalA11y', { value: formatKcal(option.totals.calories) }) : null];
    const present = (parts: Array<string | null>) => parts.filter((part): part is string => typeof part === 'string' && part.length > 0);
    return {
      view: next,
      subtitle: present(visible).join(t('dietMark.separator')),
      a11y: listText(present(spoken)),
    };
  }, [formatKcal, formatMealTime, listText, status, t, texts, view]);
}
