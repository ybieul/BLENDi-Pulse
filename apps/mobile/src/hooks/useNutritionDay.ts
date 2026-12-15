// apps/mobile/src/hooks/useNutritionDay.ts
// CP-N2.2 — O dia inteiro (GET /nutrition/day), a MESMA query para a Home e
// para o Diário: ['nutritionDay', localDate]. As duas telas mostram sempre os
// mesmos números, e quem grava invalida uma vez só.

import { useQuery } from '@tanstack/react-query';
import type { LocalDate, NutritionDayResponse } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { getNutritionDay } from '../services/nutrition.service';

type NutritionDayKey = readonly [...typeof QUERY_KEYS.nutritionDay, LocalDate];

export function useNutritionDay(localDate: LocalDate, options: { enabled?: boolean } = {}) {
  return useQuery<NutritionDayResponse, Error, NutritionDayResponse, NutritionDayKey>({
    queryKey: [...QUERY_KEYS.nutritionDay, localDate] as const,
    queryFn: () => getNutritionDay(localDate),
    staleTime: CACHE_CONFIG.NUTRITION_DAY_TTL,
    retry: 1,
    // CP-N2.3: o "Igual a ontem?" só busca ontem quando o card pode aparecer.
    enabled: options.enabled ?? true,
  });
}
