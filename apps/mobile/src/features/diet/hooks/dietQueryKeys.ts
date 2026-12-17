// apps/mobile/src/features/diet/hooks/dietQueryKeys.ts
// CP-N3.2 — Chaves do React Query da dieta (raízes em QUERY_KEYS de
// config/cache.config.ts). Monte SEMPRE por aqui: a persistência (queryClient.ts
// → shouldPersistQuery) depende do 2º elemento ('active' / 'count').

import { normalizeFoodName, type LocalDate } from '@blendi/shared';

import { QUERY_KEYS } from '../../../config/cache.config';
import { DIET_DAY_SUBKEY } from '../../../utils/diaryInvalidation.utils';

export const dietQueryKeys = {
  /** Raiz de tudo da dieta (invalidar a ativa E as por data). */
  dietPlanRoot: QUERY_KEYS.dietPlan,
  /** GET /diet-plan — a ativa (persistida; null = sem dieta). */
  dietPlanActive: [...QUERY_KEYS.dietPlan, 'active'] as const,
  /** GET /diet-plan?date= — a de um dia (só memória). */
  dietPlanByDate: (date: LocalDate) => [...QUERY_KEYS.dietPlan, 'date', date] as const,
  /**
   * CP-N3.3 — GET /diet-plan/day?date= — a dieta do dia resolvida (card "Hoje"
   * e Diário). Só a de HOJE vai para o aparelho (marcar offline — M8); null =
   * sem dieta nesse dia. O 2º elemento é o DIET_DAY_SUBKEY da invalidação do Diário.
   */
  dietDay: (date: LocalDate) => [...QUERY_KEYS.dietPlan, DIET_DAY_SUBKEY, date] as const,

  userFoodRoot: QUERY_KEYS.userFood,
  /** GET /user-foods/:id (persistida: totais ao vivo e seletor de unidade offline). */
  userFood: (id: string) => [...QUERY_KEYS.userFood, id] as const,

  userFoodsRoot: QUERY_KEYS.userFoods,
  /** GET /user-foods?limit=1 → total de ATIVOS ("N de 50" no índice; persistida). */
  userFoodsCount: [...QUERY_KEYS.userFoods, 'count'] as const,
  /**
   * Lista paginada (useInfiniteQuery). A chave leva o termo NORMALIZADO
   * (normalizeFoodName): acento/caixa diferentes não refazem a busca (H2).
   */
  userFoodsInfinite: (search: string) => [...QUERY_KEYS.userFoods, 'infinite', normalizeFoodName(search)] as const,

  savedMealRoot: QUERY_KEYS.savedMeal,
  savedMeal: (id: string) => [...QUERY_KEYS.savedMeal, id] as const,

  savedMealsRoot: QUERY_KEYS.savedMeals,
  /** GET /saved-meals?limit=1 → total (TODAS; "N de 5" no índice; persistida). */
  savedMealsCount: [...QUERY_KEYS.savedMeals, 'count'] as const,
  savedMealsInfinite: [...QUERY_KEYS.savedMeals, 'infinite'] as const,
} as const;
