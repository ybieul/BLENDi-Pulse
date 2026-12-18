// apps/mobile/src/features/diet/hooks/useDietDraftLiveTotals.ts
// CP-N3.2 (telas do agente A) — Totais AO VIVO do rascunho para a Minha dieta e
// o editor de refeição: carrega os alimentos usados (useUserFoodsByIds — o
// FoodPicker já grava ['userFood', id]) e roda computeDietDraftTotals (a MESMA
// conta da API, com o sintético do servidor para item não mexido — B1).
// Também monta o `serverItems` do DietItemsEditor (nome/total do item como o
// servidor devolveu, sem carregar o alimento).

import { useMemo } from 'react';
import type { DietPlanResponse } from '@blendi/shared';

import type { DietItemsEditorServerItem } from '../components/DietItemsEditor';
import { draftUserFoodIds, type DietDraftState } from '../model/dietDraft';
import { computeDietDraftTotals, type DietDraftTotalsResult } from '../model/dietDraftTotals';
import { useUserFoodsByIds, type UserFoodsByIds } from './useUserFoods';

export interface DietDraftLiveTotals {
  foods: UserFoodsByIds;
  /** null = sem rascunho aberto. */
  totals: DietDraftTotalsResult | null;
}

/**
 * `fallbackProtein` (CP-N3.4): proteína do perfil que completa metas
 * declaradas parciais, como a API (quem mostra as metas passa; o resto, 0).
 */
export function useDietDraftLiveTotals(draft: DietDraftState | null, fallbackProtein = 0): DietDraftLiveTotals {
  const plan = draft?.plan ?? null;
  const ids = useMemo(() => (plan ? draftUserFoodIds(plan) : []), [plan]);
  const foods = useUserFoodsByIds(ids);
  const totals = useMemo(
    () =>
      draft
        ? computeDietDraftTotals(draft, foods.lookup, { loadingFoodIds: foods.loadingIds, fallbackProtein })
        : null,
    [draft, foods, fallbackProtein],
  );
  return { foods, totals };
}

/** Itens (alimento) da resposta do servidor, por id do item. */
export function serverItemsFromPlan(serverPlan: DietPlanResponse | null): Map<string, DietItemsEditorServerItem> {
  const map = new Map<string, DietItemsEditorServerItem>();
  for (const meal of serverPlan?.meals ?? []) {
    for (const option of meal.options) {
      for (const item of option.items ?? []) {
        // Alimento que não existe mais (food null): sem entrada — a tela mostra o motivo (food_missing).
        if (item.kind !== 'food' || item.id === null || item.food === null) continue;
        map.set(item.id, {
          name: item.food.name,
          quantity: item.quantity,
          unit: item.unit,
          servingId: item.servingId,
          servingLabel: item.servingLabel ?? null,
          nutrients: item.nutrients,
          unresolved: item.unresolved,
          archived: item.food.archived,
        });
      }
    }
  }
  return map;
}
