// apps/mobile/src/features/diet/hooks/useUserFoods.ts
// CP-N3.2 — Meus alimentos no React Query.
// • useUserFoodsInfinite(busca): lista paginada (só ativos), sem duplicar
//   item entre páginas (o skip da API pula/duplica quando algo é arquivado no
//   meio da rolagem — D3). Termo que normaliza vazio ("½", "😀") NÃO chama a
//   API (H1): `notSearchable: true` e lista vazia. Debounce: useDebouncedValue.
// • useUserFoodsCount(): total de ATIVOS ("N de 50" no índice; persistido).
// • useUserFood(id): um alimento (também o arquivado; persistido — D10).
// • useUserFoodsByIds(ids): os alimentos usados na dieta (totais ao vivo dos
//   itens mexidos, seletor de unidade e cache offline; o rótulo da porção de
//   item não mexido vem do `servingLabel` da resposta — CP-N3.3, T7). Uma busca por id, só os que faltam
//   no cache (prazo USER_FOOD_TTL — limite de 120 req/min da API).

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DIET_LIST_FIRST_PAGE,
  DIET_LIST_MIN_LENGTH,
  DIET_LIST_PAGE_SIZE_DEFAULT,
  normalizeFoodName,
  type DietFood,
  type UserFoodListResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { CACHE_CONFIG } from '../../../config/cache.config';
import type { DietServiceError } from '../api/dietServiceError';
import { getUserFood, listUserFoods } from '../api/userFoods.service';
import { dietQueryKeys } from './dietQueryKeys';

/** Termo digitado que vira busca vazia depois de normalizar (só símbolos/emoji). */
export function isUnsearchableTerm(search: string): boolean {
  return search.trim().length > 0 && normalizeFoodName(search) === '';
}

/** Junta as páginas sem repetir id (a primeira ocorrência fica). */
export function flattenUniqueById<T extends { id: string }>(pages: ReadonlyArray<ReadonlyArray<T>>): T[] {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const page of pages) {
    for (const item of page) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

function nextPage(last: { page: number; totalPages: number }): number | undefined {
  return last.page < last.totalPages ? last.page + 1 : undefined;
}

export function useUserFoodsInfinite(search: string) {
  const queryClient = useQueryClient();
  const notSearchable = isUnsearchableTerm(search);
  const query = useInfiniteQuery<UserFoodListResponse, DietServiceError>({
    queryKey: dietQueryKeys.userFoodsInfinite(search),
    queryFn: async ({ pageParam }) => {
      const term = normalizeFoodName(search);
      const response = await listUserFoods({
        ...(term.length > 0 && { search: term }),
        page: pageParam as number,
        limit: DIET_LIST_PAGE_SIZE_DEFAULT,
      });
      // Cada alimento listado já serve o FoodPicker e o rótulo da porção.
      for (const food of response.userFoods) queryClient.setQueryData(dietQueryKeys.userFood(food.id), food);
      return response;
    },
    initialPageParam: DIET_LIST_FIRST_PAGE,
    getNextPageParam: nextPage,
    enabled: !notSearchable,
    staleTime: CACHE_CONFIG.DIET_TTL,
    placeholderData: keepPreviousData,
  });
  const items = useMemo(
    () => (notSearchable ? [] : flattenUniqueById(query.data?.pages.map(page => page.userFoods) ?? [])),
    [notSearchable, query.data],
  );
  return { ...query, items, notSearchable };
}

/** Total de alimentos ATIVOS (sem busca). */
export function useUserFoodsCount() {
  return useQuery<UserFoodListResponse, DietServiceError, number>({
    queryKey: dietQueryKeys.userFoodsCount,
    queryFn: () => listUserFoods({ page: DIET_LIST_FIRST_PAGE, limit: DIET_LIST_MIN_LENGTH }),
    select: response => response.total,
    staleTime: CACHE_CONFIG.DIET_TTL,
  });
}

export function useUserFood(id: string | null | undefined) {
  return useQuery<UserFoodResponse, DietServiceError>({
    queryKey: dietQueryKeys.userFood(id ?? ''),
    queryFn: () => getUserFood(id ?? ''),
    enabled: typeof id === 'string' && id.length > 0,
    staleTime: CACHE_CONFIG.USER_FOOD_TTL,
  });
}

export interface UserFoodsByIds {
  /** Alimentos carregados, por id (serve de DietFoodLookup para as contas). */
  foods: ReadonlyMap<string, UserFoodResponse>;
  /** O mesmo mapa com o tipo das contas do shared. */
  lookup: ReadonlyMap<string, DietFood>;
  /** Ainda buscando (sem dado no cache). */
  loadingIds: ReadonlySet<string>;
  /** Falhou e sem dado no cache (offline sem cache → rótulo genérico "porção"). */
  errorIds: ReadonlySet<string>;
}

export function useUserFoodsByIds(ids: ReadonlyArray<string>): UserFoodsByIds {
  const uniqueIds = useMemo(() => [...new Set(ids)].filter(id => id.length > 0).sort(), [ids]);
  const results = useQueries({
    queries: uniqueIds.map(id => ({
      queryKey: dietQueryKeys.userFood(id),
      queryFn: () => getUserFood(id),
      staleTime: CACHE_CONFIG.USER_FOOD_TTL,
    })),
  });
  const signature = results.map(result => `${result.dataUpdatedAt}:${result.status}`).join('|');
  return useMemo(() => {
    const foods = new Map<string, UserFoodResponse>();
    const loadingIds = new Set<string>();
    const errorIds = new Set<string>();
    results.forEach((result, index) => {
      const id = uniqueIds[index];
      if (result.data) foods.set(id, result.data);
      else if (result.isError) errorIds.add(id);
      else loadingIds.add(id);
    });
    return { foods, lookup: foods, loadingIds, errorIds };
    // `results` muda de identidade a cada render; a assinatura diz quando o conteúdo mudou.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, uniqueIds]);
}
