// apps/mobile/src/features/diet/hooks/useDietPlan.ts
// CP-N3.2 — A dieta ativa (GET /diet-plan), persistida no aparelho e
// conferida pelo schema (config/persistedQueryValidation.ts): Minha dieta e o
// índice de Listas abrem offline. `data === null` = sem dieta (C4/D1).
// CP-N3.3 (Tarefa 0): no 404 com data.revision, a revision fica guardada por
// conta (model/dietRevision.ts) — é o baseRevision da primeira dieta depois de
// um DELETE feito em outro aparelho ou de reinstalar o app (D11).

import { useQuery } from '@tanstack/react-query';
import type { DietPlanResponse, LocalDate } from '@blendi/shared';

import { CACHE_CONFIG } from '../../../config/cache.config';
import { useAuthStore } from '../../../store/auth.store';
import { getDietPlan } from '../api/dietPlan.service';
import type { DietServiceError } from '../api/dietServiceError';
import { rememberServerDietRevision } from '../model/dietRevision';
import { dietQueryKeys } from './dietQueryKeys';

/**
 * `enabled: false` (CP-N3.5): quem lê a dieta fora da parte logada do app
 * (o tutorial, montado na raiz da navegação) não dispara a busca.
 */
export function useDietPlan(options: { enabled?: boolean } = {}) {
  return useQuery<DietPlanResponse | null, DietServiceError>({
    queryKey: dietQueryKeys.dietPlanActive,
    queryFn: () =>
      getDietPlan(undefined, {
        // Lido na hora da resposta (a conta pode ter mudado desde o render).
        onNotFoundRevision: revision => rememberServerDietRevision(useAuthStore.getState().user?.id, revision),
      }),
    staleTime: CACHE_CONFIG.DIET_TTL,
    enabled: options.enabled ?? true,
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
