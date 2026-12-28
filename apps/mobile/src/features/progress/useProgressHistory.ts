// CP-N4.1 — Um pedaço do Progresso: o período escolhido ou as 13 semanas da
// Constância (pedido próprio: trocar o período não a recarrega).
//
// Sem internet (ou com erro) e sem o dado de hoje, usa o último guardado do
// MESMO período e plano, com a data dele (`savedOn`) para a tela avisar.
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { constancySpan, progressPeriodSpan, type LocalDate, type LocalDateSpan, type NutritionHistoryResponse } from '@blendi/shared';

import { CACHE_CONFIG } from '../../config/cache.config';
import { getNutritionHistory } from '../../services/nutrition.service';
import { useNetworkStore } from '../../store/network.store';
import { progressHistoryKey, type ProgressHistoryKey, type ProgressWindow } from './progressQueryKeys';

export function progressSpan(window: ProgressWindow, today: LocalDate): LocalDateSpan {
  return window === 'constancy' ? constancySpan(today) : progressPeriodSpan(window, today);
}

export interface ProgressHistory {
  history: NutritionHistoryResponse | null;
  /** O intervalo de `history` (o do dia guardado, quando é o caso). */
  span: LocalDateSpan;
  /** Preenchido só quando o que aparece é de outro dia. */
  savedOn: LocalDate | null;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
}

export function useProgressHistory(
  window: ProgressWindow,
  { today, isPro, enabled = true }: { today: LocalDate; isPro: boolean; enabled?: boolean },
): ProgressHistory {
  const queryClient = useQueryClient();
  const isOffline = useNetworkStore(state => state.isConnected === false);
  const plan = isPro ? 'pro' : 'free';
  const span = useMemo(() => progressSpan(window, today), [today, window]);
  const query = useQuery<NutritionHistoryResponse, Error, NutritionHistoryResponse, ProgressHistoryKey>({
    queryKey: progressHistoryKey(window, plan, today),
    queryFn: () => getNutritionHistory(span.from, span.to),
    staleTime: CACHE_CONFIG.NUTRITION_DAY_TTL,
    retry: 1,
    enabled,
  });

  const failed = enabled && !query.data && (query.isError || isOffline);
  const saved = useMemo(() => {
    if (!failed) return null;
    const [root, sub] = progressHistoryKey(window, plan, today);
    return queryClient
      .getQueriesData<NutritionHistoryResponse>({ queryKey: [root, sub, window, plan] })
      .flatMap(([key, data]) => (data ? [{ date: (key as unknown as ProgressHistoryKey)[key.length - 1] as LocalDate, data }] : []))
      .filter(entry => entry.date < today)
      .reduce<{ date: LocalDate; data: NutritionHistoryResponse } | null>(
        (latest, entry) => (latest === null || entry.date > latest.date ? entry : latest),
        null,
      );
  }, [failed, plan, queryClient, today, window]);

  const { refetch } = query;
  return {
    history: query.data ?? saved?.data ?? null,
    span: query.data || !saved ? span : progressSpan(window, saved.date),
    savedOn: query.data ? null : (saved?.date ?? null),
    isLoading: enabled && !query.data && !failed,
    isError: failed && !saved,
    isFetching: query.isFetching,
    refetch: () => void refetch(),
  };
}
