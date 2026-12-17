// apps/mobile/src/features/diet/model/dietUsage.ts
// CP-N3.2 (riscos A3, D3) — Onde um alimento é usado, pelo que o app já tem
// em cache (dieta ativa e refeições salvas carregadas). Para:
//   • confirmar o arquivar quando o alimento está na dieta ativa
//     ("continua na dieta, mas some daqui");
//   • avisar ao remover uma porção usada (o item da dieta deixaria de dar conta).

import type { DietItemResponse, DietPlanResponse, SavedMealResponse } from '@blendi/shared';

function foodItems(items: ReadonlyArray<DietItemResponse> | null): Array<Extract<DietItemResponse, { kind: 'food' }>> {
  return (items ?? []).filter((item): item is Extract<DietItemResponse, { kind: 'food' }> => item.kind === 'food');
}

/** O alimento aparece em algum item da dieta? */
export function isUserFoodUsedInDiet(plan: DietPlanResponse | null | undefined, userFoodId: string): boolean {
  return (plan?.meals ?? []).some(meal => meal.options.some(option => foodItems(option.items).some(item => item.userFoodId === userFoodId)));
}

/** Porções do alimento usadas na dieta e nas refeições salvas dadas. */
export function servingIdsInUse(
  userFoodId: string,
  plan: DietPlanResponse | null | undefined,
  savedMeals: ReadonlyArray<SavedMealResponse> = [],
): Set<string> {
  const used = new Set<string>();
  const collect = (items: ReadonlyArray<DietItemResponse> | null) => {
    for (const item of foodItems(items)) {
      if (item.userFoodId === userFoodId && item.servingId !== null) used.add(item.servingId);
    }
  };
  for (const meal of plan?.meals ?? []) for (const option of meal.options) collect(option.items);
  for (const meal of savedMeals) collect(meal.items);
  return used;
}
