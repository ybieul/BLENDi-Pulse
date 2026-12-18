// apps/mobile/src/features/diet/model/dietDraftTotals.ts
// CP-N3.2 (risco B1) — Totais AO VIVO do rascunho com a MESMA conta da API:
// buildHybridDietTotalsInput (shared) + computeDietPlanTotals (shared).
//
// • Item que veio do servidor e não foi mexido → alimento sintético com os
//   nutrients do servidor (não precisa carregar o alimento).
// • Item novo ou mexido → o alimento carregado (`loadedFoods`: GET
//   /user-foods/:id ou o FoodPicker). Sem ele, 'food_missing' — e, se o
//   alimento ainda está sendo buscado, `loading: true` (a tela mostra
//   "carregando", não o motivo).
// • Item que o servidor devolveu com `unresolved` não vira sintético: o motivo
//   mostrado é o do servidor (response.unresolvedItems) até o alimento chegar.
// Sem React, sem rede.

import {
  DIET_SYNTHETIC_FOOD_PREFIX,
  buildHybridDietTotalsInput,
  computeDietPlanTotals,
  type DietFoodLookup,
  type DietItemProblemCode,
  type DietMealTotals,
  type DietPlanTotals,
  type NutrientTotals,
} from '@blendi/shared';

import { draftPlanToInput, type DietDraftState } from './dietDraft';

export interface DietDraftProblem {
  mealId: string;
  optionId: string;
  itemIndex: number;
  itemId: string | null;
  /** Id REAL do alimento (o sintético já traduzido); null em item "só total". */
  userFoodId: string | null;
  unresolved: DietItemProblemCode;
  /** O alimento ainda está sendo buscado: mostre "carregando", não o motivo. */
  loading: boolean;
}

export interface DietDraftTotalsResult {
  /** Resultado do shared (formato, refeições, tipos de dia), com ids reais. */
  totals: DietPlanTotals;
  /** Total de cada refeição (opção de referência) e de cada opção, por id. */
  mealTotals: ReadonlyMap<string, DietMealTotals>;
  /** Itens fora da soma — BLOQUEIAM o salvar (risco A3). */
  problems: DietDraftProblem[];
  /** Ids reais dos alimentos arquivados usados ("Alimento arquivado — troque quando puder"). */
  archivedFoodIds: string[];
}

export interface DietDraftTotalsOptions {
  /** Alimentos ainda em busca (useUserFoodsByIds → loadingIds). */
  loadingFoodIds?: ReadonlySet<string>;
  /**
   * CP-N3.4 — proteína que completa metas declaradas PARCIAIS (a do perfil,
   * como a API). Sem ela, 0 (o carbo absorve o resto).
   */
  fallbackProtein?: number;
}

function realFoodId(id: string | null, synthetic: ReadonlyMap<string, string>): string | null {
  if (id === null) return null;
  return id.startsWith(DIET_SYNTHETIC_FOOD_PREFIX) ? (synthetic.get(id) ?? id) : id;
}

/** Totais ao vivo do rascunho. Nunca lança. */
export function computeDietDraftTotals(
  state: Pick<DietDraftState, 'plan' | 'serverPlan'>,
  loadedFoods: DietFoodLookup,
  options: DietDraftTotalsOptions = {},
): DietDraftTotalsResult {
  const content = draftPlanToInput(state.plan);
  const hybrid = buildHybridDietTotalsInput(content, state.serverPlan, loadedFoods, options.fallbackProtein ?? 0);
  const totals = computeDietPlanTotals(hybrid.plan, hybrid.foods);

  const serverReasons = new Map<string, DietItemProblemCode>();
  for (const item of state.serverPlan?.unresolvedItems ?? []) {
    if (item.itemId !== null) serverReasons.set(`${item.mealId}/${item.optionId}/${item.itemId}`, item.unresolved);
  }

  const problems = totals.problems.map((problem): DietDraftProblem => {
    const userFoodId = realFoodId(problem.userFoodId, hybrid.syntheticFoodIds);
    const { optionId } = problem;
    const key = `${problem.mealId}/${optionId}/${problem.itemId ?? ''}`;
    const fromServer = problem.unresolved === 'food_missing' ? serverReasons.get(key) : undefined;
    const loading =
      problem.unresolved === 'food_missing' &&
      fromServer === undefined &&
      userFoodId !== null &&
      (options.loadingFoodIds?.has(userFoodId) ?? false);
    return {
      mealId: problem.mealId,
      optionId,
      itemIndex: problem.itemIndex,
      itemId: problem.itemId,
      userFoodId,
      unresolved: fromServer ?? problem.unresolved,
      loading,
    };
  });

  const archivedFoodIds = [
    ...new Set(totals.archivedFoodIds.map(id => realFoodId(id, hybrid.syntheticFoodIds) ?? id)),
  ];

  return {
    totals: { ...totals, archivedFoodIds },
    mealTotals: new Map(totals.meals.map(meal => [meal.mealId, meal])),
    problems,
    archivedFoodIds,
  };
}

/** Total do dia de um tipo de dia (null = sem conteúdo nem meta). */
export function dayTypeTotals(result: DietDraftTotalsResult, dayTypeId: string): NutrientTotals | null {
  return result.totals.dayTypes.find(day => day.dayTypeId === dayTypeId)?.totals ?? null;
}
