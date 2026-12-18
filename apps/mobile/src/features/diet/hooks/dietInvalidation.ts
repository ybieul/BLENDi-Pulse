// apps/mobile/src/features/diet/hooks/dietInvalidation.ts
// CP-N3.2 (riscos C3, D3) — Quem grava atualiza o cache da dieta.
// • PUT da dieta: setQueryData com a RESPOSTA (a revision vem dela — C3) e
//   invalida as dietas por data (a versão de hoje mudou).
// • DELETE da dieta: a ativa vira null (sem dieta; o estado vazio abre offline).
// • Editar/arquivar alimento: muda totais e `unresolved` da dieta E das
//   refeições salvas → invalida dietPlan, savedMeals/savedMeal e as listas
//   de alimentos (contagem "N de 50" inclusa).
// • Criar alimento/refeição salva: muda a contagem → invalida a raiz da lista.
// • CP-N3.4 (D6/A12): no modo "Seguir a minha dieta" a meta do dia vem da
//   dieta (declarada ou a soma das refeições, que depende dos alimentos).
//   Salvar/desativar a dieta e editar/arquivar alimento chamam a invalidação
//   única de meta (invalidateAfterGoalChange): dia, histórico, perfil,
//   missões, relatório, água, dieta do dia e o estado da tela Metas. Barato
//   também fora do modo dieta (só relê o que estiver na tela).

import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import type {
  DietPlanResponse,
  SavedMealListResponse,
  SavedMealResponse,
  UserFoodListResponse,
  UserFoodResponse,
} from '@blendi/shared';

import { DIET_DAY_SUBKEY, invalidateAfterGoalChange } from '../../../utils/diaryInvalidation.utils';
import { dietQueryKeys } from './dietQueryKeys';

/** Dieta por data (?date=) e, CP-N3.3 (M8), a dieta do dia (/day) — a versão de hoje mudou. */
function isDatedDietPlanKey(queryKey: QueryKey): boolean {
  return queryKey[0] === dietQueryKeys.dietPlanRoot[0] && (queryKey[1] === 'date' || queryKey[1] === DIET_DAY_SUBKEY);
}

/** Depois do PUT: a resposta vira a dieta ativa; as por data são relidas. */
export async function applySavedDietPlan(queryClient: QueryClient, plan: DietPlanResponse): Promise<void> {
  queryClient.setQueryData(dietQueryKeys.dietPlanActive, plan);
  await Promise.all([
    queryClient.invalidateQueries({ predicate: query => isDatedDietPlanKey(query.queryKey) }).catch(() => undefined),
    invalidateAfterGoalChange(queryClient),
  ]);
}

/** Depois do DELETE: sem dieta. */
export async function applyDeletedDietPlan(queryClient: QueryClient): Promise<void> {
  queryClient.setQueryData(dietQueryKeys.dietPlanActive, null);
  // CP-N3.4 — no modo dieta, o servidor volta para a meta calculada e deixa o
  // aviso único (targetNotice) no perfil: a Home relê e mostra uma vez.
  await Promise.all([
    queryClient.invalidateQueries({ predicate: query => isDatedDietPlanKey(query.queryKey) }).catch(() => undefined),
    invalidateAfterGoalChange(queryClient),
  ]);
}

/** Alimento criado: entra no cache por id; a lista e a contagem mudam. */
export async function afterUserFoodCreated(queryClient: QueryClient, food: UserFoodResponse): Promise<void> {
  queryClient.setQueryData(dietQueryKeys.userFood(food.id), food);
  await queryClient.invalidateQueries({ queryKey: dietQueryKeys.userFoodsRoot }).catch(() => undefined);
}

/**
 * Alimento editado (com a resposta) ou arquivado (sem): a dieta e as
 * refeições salvas que o usam mudam de total/unresolved (D3).
 */
export async function afterUserFoodChanged(
  queryClient: QueryClient,
  userFoodId: string,
  updated?: UserFoodResponse,
): Promise<void> {
  if (updated) queryClient.setQueryData(dietQueryKeys.userFood(userFoodId), updated);
  await Promise.all([
    updated ? Promise.resolve() : queryClient.invalidateQueries({ queryKey: dietQueryKeys.userFood(userFoodId) }),
    queryClient.invalidateQueries({ queryKey: dietQueryKeys.userFoodsRoot }),
    queryClient.invalidateQueries({ queryKey: dietQueryKeys.dietPlanRoot }),
    queryClient.invalidateQueries({ queryKey: dietQueryKeys.savedMealsRoot }),
    queryClient.invalidateQueries({ queryKey: dietQueryKeys.savedMealRoot }),
    invalidateAfterGoalChange(queryClient),
  ]).catch(() => undefined);
}

/**
 * B4 — DELETE efetivo (arquivar alimento / apagar refeição salva): tira o item
 * de TODAS as listas paginadas no cache, ativas ou não (uma lista inativa
 * reaberta dentro do gcTime não traz o item de volta antes do refetch) e, se
 * `decrementCount`, desconta 1 da contagem "N de 50/5" até o refetch confirmar.
 */
export function removeDeletedFromDietLists(
  queryClient: QueryClient,
  target: { kind: 'userFood' | 'savedMeal'; id: string },
  { decrementCount }: { decrementCount: boolean },
): void {
  const decrement = <T extends { total: number }>(data: T | undefined): T | undefined =>
    data && decrementCount ? { ...data, total: Math.max(0, data.total - 1) } : data;
  if (target.kind === 'userFood') {
    queryClient.setQueriesData<InfiniteData<UserFoodListResponse>>(
      { queryKey: [...dietQueryKeys.userFoodsRoot, 'infinite'] },
      data =>
        data && {
          ...data,
          pages: data.pages.map(page => ({ ...page, userFoods: page.userFoods.filter(food => food.id !== target.id) })),
        },
    );
    queryClient.setQueryData<UserFoodListResponse>(dietQueryKeys.userFoodsCount, decrement);
    return;
  }
  queryClient.setQueriesData<InfiniteData<SavedMealListResponse>>(
    { queryKey: dietQueryKeys.savedMealsInfinite },
    data =>
      data && {
        ...data,
        pages: data.pages.map(page => ({ ...page, savedMeals: page.savedMeals.filter(meal => meal.id !== target.id) })),
      },
  );
  queryClient.setQueryData<SavedMealListResponse>(dietQueryKeys.savedMealsCount, decrement);
}

/** Refeição salva criada/editada (com a resposta) ou apagada (sem). */
export async function afterSavedMealChanged(
  queryClient: QueryClient,
  savedMealId: string,
  updated?: SavedMealResponse,
): Promise<void> {
  if (updated) queryClient.setQueryData(dietQueryKeys.savedMeal(savedMealId), updated);
  else queryClient.removeQueries({ queryKey: dietQueryKeys.savedMeal(savedMealId) });
  await queryClient.invalidateQueries({ queryKey: dietQueryKeys.savedMealsRoot }).catch(() => undefined);
}
