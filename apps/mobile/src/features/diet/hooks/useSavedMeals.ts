// apps/mobile/src/features/diet/hooks/useSavedMeals.ts
// CP-N3.2 — Refeições salvas no React Query: lista paginada (sem duplicar
// entre páginas), contagem ("N de 5" no índice; persistida; conta TODAS) e
// uma por id.

import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  DIET_LIST_FIRST_PAGE,
  DIET_LIST_MIN_LENGTH,
  DIET_LIST_PAGE_SIZE_DEFAULT,
  type SavedMealListResponse,
  type SavedMealResponse,
} from '@blendi/shared';

import { CACHE_CONFIG } from '../../../config/cache.config';
import type { DietServiceError } from '../api/dietServiceError';
import { getSavedMeal, listSavedMeals } from '../api/savedMeals.service';
import { dietQueryKeys } from './dietQueryKeys';
import { flattenUniqueById } from './useUserFoods';

export function useSavedMealsInfinite() {
  const query = useInfiniteQuery<SavedMealListResponse, DietServiceError>({
    queryKey: dietQueryKeys.savedMealsInfinite,
    queryFn: ({ pageParam }) => listSavedMeals({ page: pageParam as number, limit: DIET_LIST_PAGE_SIZE_DEFAULT }),
    initialPageParam: DIET_LIST_FIRST_PAGE,
    getNextPageParam: last => (last.page < last.totalPages ? last.page + 1 : undefined),
    staleTime: CACHE_CONFIG.DIET_TTL,
    placeholderData: keepPreviousData,
  });
  const items = useMemo(() => flattenUniqueById(query.data?.pages.map(page => page.savedMeals) ?? []), [query.data]);
  return { ...query, items };
}

/** Total de refeições salvas (todas). */
export function useSavedMealsCount() {
  return useQuery<SavedMealListResponse, DietServiceError, number>({
    queryKey: dietQueryKeys.savedMealsCount,
    queryFn: () => listSavedMeals({ page: DIET_LIST_FIRST_PAGE, limit: DIET_LIST_MIN_LENGTH }),
    select: response => response.total,
    staleTime: CACHE_CONFIG.DIET_TTL,
  });
}

export function useSavedMeal(id: string | null | undefined) {
  return useQuery<SavedMealResponse, DietServiceError>({
    queryKey: dietQueryKeys.savedMeal(id ?? ''),
    queryFn: () => getSavedMeal(id ?? ''),
    enabled: typeof id === 'string' && id.length > 0,
    staleTime: CACHE_CONFIG.DIET_TTL,
  });
}
