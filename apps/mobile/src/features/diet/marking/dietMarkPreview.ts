// apps/mobile/src/features/diet/marking/dietMarkPreview.ts
// CP-N3.3 (M7) — Valores de uma marcação calculados NO APARELHO, com a mesma
// conta do servidor (buildDietMealLogSnapshot do shared): o otimista do
// toque e o "Aguardando envio" da fila mostram o que vai ser gravado.
//
// Fonte dos itens: a dieta ATIVA guardada (resposta de GET /diet-plan, com os
// `nutrients` de cada item INTEIRO) — só quando ela cobre o dia. Sem ela (dia
// de outra versão), o total da opção que GET /diet-plan/day devolveu × porção
// (mesmo arredondamento; pode diferir por centésimos da soma item a item —
// só aparece enquanto espera, nunca soma nos anéis).

import {
  buildDietMealLogSnapshot,
  dietOptionResponseToLogSource,
  type DietPlanResponse,
  type DietPortionFraction,
  type LocalDate,
  type NutrientTotals,
} from '@blendi/shared';

import { activePlanCoversDate, type DietDayMealView } from './dietDayView';

export const ZERO_TOTALS: NutrientTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };

export type DietEatenPreview =
  | { ok: true; totals: NutrientTotals }
  /** 'unresolved': item sem conta (leve ao "Comi diferente"); 'empty': opção vazia; 'unknown': sem fonte. */
  | { ok: false; reason: 'unresolved' | 'empty' | 'unknown' };

/** Valores de "comi" (opção × porção) da refeição `view` no dia `localDate`. */
export function buildEatenPreview(input: {
  plan: DietPlanResponse | null | undefined;
  localDate: LocalDate;
  view: DietDayMealView;
  optionId: string;
  fraction: DietPortionFraction;
}): DietEatenPreview {
  const { plan, localDate, view, optionId, fraction } = input;
  const planOption =
    plan && activePlanCoversDate(plan, localDate)
      ? plan.meals.find(meal => meal.id === view.meal.id)?.options.find(option => option.id === optionId)
      : undefined;
  if (planOption) {
    const snapshot = buildDietMealLogSnapshot({
      mealName: view.meal.name,
      source: dietOptionResponseToLogSource(planOption),
      fraction,
    });
    if (snapshot.ok) return { ok: true, totals: snapshot.totals };
    return { ok: false, reason: snapshot.error === 'option_empty' ? 'empty' : 'unresolved' };
  }
  const dayOption = view.meal.options.find(option => option.id === optionId);
  if (!dayOption?.totals) return { ok: false, reason: dayOption ? 'empty' : 'unknown' };
  const snapshot = buildDietMealLogSnapshot({
    mealName: view.meal.name,
    source: { items: null, totals: dayOption.totals },
    fraction,
  });
  return snapshot.ok ? { ok: true, totals: snapshot.totals } : { ok: false, reason: 'unknown' };
}
