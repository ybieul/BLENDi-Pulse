// CP-N4.4 — A lista de semanas e o relatório da semana escolhida. Uma chave
// por semana (e por plano): trocar de semana e voltar não busca de novo
// dentro do prazo. Sem internet, o que estiver guardado aparece (as semanas
// recentes vão para o aparelho) e a tela avisa.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { WeeklyReportResponse } from '@blendi/shared';

import { CACHE_CONFIG } from '../../config/cache.config';
import { getAllReportDates, getReportByWeek, type WeeklyReportServiceError } from '../../services/weeklyReport.service';
import { useNetworkStore } from '../../store/network.store';
import { weekNeighbors } from './weeklyReportModel';
import { weeklyReportDatesKey, weeklyReportKey, type WeeklyReportDatesKey, type WeeklyReportKey } from './weeklyReportQueryKeys';

export const NOT_FOUND_CODE = 'weeklyReport/not-found';

export interface WeeklyReportState {
  dates: string[];
  week: string | null;
  older: string | null;
  newer: string | null;
  goTo: (week: string) => void;
  report: WeeklyReportResponse | null;
  /** O que aparece é o guardado (sem internet ou com erro). */
  isSaved: boolean;
  isLoading: boolean;
  isError: boolean;
  /** Nenhuma semana com relatório ainda. */
  isEmpty: boolean;
  /** Erro de "semana sem relatório" (403/404): trata como vazia, sem "tentar de novo". */
  isMissing: boolean;
  retry: () => void;
}

export function useWeeklyReport(isPro: boolean): WeeklyReportState {
  const plan = isPro ? 'pro' : 'free';
  const isOffline = useNetworkStore(state => state.isConnected === false);
  const [picked, setPicked] = useState<string | null>(null);

  const datesQuery = useQuery<string[], WeeklyReportServiceError, string[], WeeklyReportDatesKey>({
    queryKey: weeklyReportDatesKey(plan),
    queryFn: getAllReportDates,
    staleTime: CACHE_CONFIG.WEEKLY_REPORT_TTL,
    retry: 1,
  });
  const dates = useMemo(() => datesQuery.data ?? [], [datesQuery.data]);
  // A escolhida, se ainda está na lista (trocar de plano muda a lista); senão a mais recente.
  const week = picked !== null && dates.includes(picked) ? picked : (dates[dates.length - 1] ?? null);

  const reportQuery = useQuery<WeeklyReportResponse, WeeklyReportServiceError, WeeklyReportResponse, WeeklyReportKey>({
    queryKey: weeklyReportKey(plan, week ?? ''),
    queryFn: () => getReportByWeek(week ?? ''),
    enabled: week !== null,
    staleTime: CACHE_CONFIG.WEEKLY_REPORT_TTL,
    retry: 1,
  });

  const { older, newer } = weekNeighbors(dates, week);
  const report = reportQuery.data ?? null;
  const datesFailed = !datesQuery.data && (datesQuery.isError || isOffline);
  const missing = reportQuery.error?.apiCode === NOT_FOUND_CODE;
  return {
    dates,
    week,
    older,
    newer,
    goTo: setPicked,
    report,
    isSaved: report !== null && (isOffline || reportQuery.isError),
    isLoading: (!datesQuery.data && !datesFailed) || (week !== null && !report && reportQuery.isPending && !isOffline),
    isError: (datesFailed && dates.length === 0) || (week !== null && !report && !missing && (reportQuery.isError || isOffline)),
    isEmpty: Boolean(datesQuery.data) && dates.length === 0,
    isMissing: missing && !report,
    retry: () => {
      void datesQuery.refetch();
      if (week !== null) void reportQuery.refetch();
    },
  };
}
