// apps/mobile/src/features/targets/hooks/useHistoryTargets.ts
// CP-N3.4 (A10) — A meta de CADA DIA de um período (GET /nutrition/history:
// days[].targets, a meta que valeu no dia, gravada pelo servidor). O
// histórico e o relatório semanal comparavam tudo com a meta ATUAL do perfil
// (com `?? 2000` solto): depois de trocar de modo, os dias passados pareciam
// ter outra meta. Mesma chave do Diário (['nutritionHistory', from, to]):
// quem grava um registro ou muda a meta já invalida.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LocalDate, NutritionHistoryResponse, NutritionTargets } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../../../config/cache.config';
import { getNutritionHistory } from '../../../services/nutrition.service';

export type HistoryTargetsByDate = ReadonlyMap<string, NutritionTargets>;

/** days[] → meta por dia (localDate). */
export function historyTargetsByDate(history: NutritionHistoryResponse | undefined): HistoryTargetsByDate {
  return new Map((history?.days ?? []).map(day => [day.localDate, day.targets]));
}

/** Média de um campo das metas nos dias que têm meta (> 0); null sem nenhum. */
export function averageTargetOf(
  targets: HistoryTargetsByDate,
  field: 'calories' | 'protein' | 'carbs' | 'fat' | 'hydrationMl',
): number | null {
  const values = [...targets.values()].map(target => target[field]).filter(value => value > 0);
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function useHistoryTargets(from: LocalDate | null, to: LocalDate | null) {
  const query = useQuery<NutritionHistoryResponse>({
    queryKey: [...QUERY_KEYS.nutritionHistory, from, to],
    queryFn: () => getNutritionHistory(from as LocalDate, to as LocalDate),
    staleTime: CACHE_CONFIG.NUTRITION_DAY_TTL,
    enabled: from !== null && to !== null,
  });
  const byDate = useMemo(() => historyTargetsByDate(query.data), [query.data]);
  return { byDate, isLoading: query.isLoading };
}
