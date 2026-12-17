// apps/mobile/src/features/diet/hooks/useDietPlan.ts
// CP-N3.2 — A dieta ativa (GET /diet-plan), persistida no aparelho e
// conferida pelo schema (config/persistedQueryValidation.ts): Minha dieta e o
// índice de Listas abrem offline. `data === null` = sem dieta (C4/D1).

import { useQuery } from '@tanstack/react-query';
import type { DietPlanResponse, LocalDate } from '@blendi/shared';

import { CACHE_CONFIG } from '../../../config/cache.config';
import { getDietPlan } from '../api/dietPlan.service';
import type { DietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from './dietQueryKeys';

export function useDietPlan() {
  return useQuery<DietPlanResponse | null, DietServiceError>({
    queryKey: dietQueryKeys.dietPlanActive,
    queryFn: () => getDietPlan(),
    staleTime: CACHE_CONFIG.DIET_TTL,
  });
}

/** A dieta de um dia (?date=). Só memória (não persiste). */
export function useDietPlanForDate(date: LocalDate) {
  return useQuery<DietPlanResponse | null, DietServiceError>({
    queryKey: dietQueryKeys.dietPlanByDate(date),
    queryFn: () => getDietPlan(date),
    staleTime: CACHE_CONFIG.DIET_TTL,
  });
}
