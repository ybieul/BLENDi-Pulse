// CP-N2.1 — O que muda quando um registro do dia muda (criar, editar, apagar).
//
// Um registro mexe no dia (somas, água, suplementos), no período (histórico
// de nutrição e dos blends/água), no perfil (XP, nível, streak), nas missões
// do dia, nas telas de "hoje" que ainda leem as rotas antigas (Home: água e
// blends de hoje) e no relatório semanal (refeito quando a semana muda).
// Um ponto só, para nenhuma tela esquecer uma chave.

import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

import { QUERY_KEYS } from '../config/cache.config';

export type DiaryChangeKind = 'food' | 'water' | 'supplement';

export function diaryInvalidationKeys(localDates: ReadonlyArray<LocalDate>, kind: DiaryChangeKind): QueryKey[] {
  const keys: QueryKey[] = [
    ...localDates.map(localDate => [...QUERY_KEYS.nutritionDay, localDate] as QueryKey),
    QUERY_KEYS.nutritionHistory,
    QUERY_KEYS.userProfile,
    QUERY_KEYS.dailyMissions,
    QUERY_KEYS.weeklyReportLatest,
    QUERY_KEYS.weeklyReport,
  ];
  if (kind === 'water') {
    keys.push(QUERY_KEYS.hydrationToday, QUERY_KEYS.hydrationHistory);
  } else if (kind === 'food') {
    // Blend apagado/editado: as rotas de blend leem o BlendLog.
    keys.push(QUERY_KEYS.blendLogsToday, QUERY_KEYS.blendHistory);
  } else {
    keys.push(QUERY_KEYS.supplementStack, QUERY_KEYS.supplementHistory);
  }
  return keys;
}

export async function invalidateAfterDiaryChange(
  queryClient: QueryClient,
  localDates: ReadonlyArray<LocalDate>,
  kind: DiaryChangeKind,
): Promise<void> {
  const unique = [...new Set(localDates)];
  await Promise.allSettled(
    diaryInvalidationKeys(unique, kind).map(queryKey => queryClient.invalidateQueries({ queryKey })),
  );
}
