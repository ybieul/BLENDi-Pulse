// CP-N2.1 — O que muda quando um registro do dia muda (criar, editar, apagar).
//
// Um registro mexe no dia (somas, água, suplementos), no período (histórico
// de nutrição e dos blends/água), no perfil (XP, nível, streak), nas missões
// do dia e no relatório semanal (refeito quando a semana muda). Um ponto só, para nenhuma tela esquecer uma chave.
// CP-N2.2: a Home e o Diário leem a mesma query do dia.

import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

import { QUERY_KEYS } from '../config/cache.config';

export type DiaryChangeKind = 'food' | 'water' | 'supplement';

/** CP-N3.3 — 2º elemento da chave da dieta do dia (['dietPlan', 'day', localDate]). */
export const DIET_DAY_SUBKEY = 'day';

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
    keys.push(QUERY_KEYS.hydrationHistory);
  } else if (kind === 'food') {
    // Blend apagado/editado: as rotas de blend leem o BlendLog.
    keys.push(QUERY_KEYS.blendHistory);
    // CP-N3.3 (M9) — a dieta do dia (card "Hoje" e "Planejado" do Diário) lê
    // as marcações: qualquer registro de comida do dia (marcar, desmarcar,
    // fila, cópia, Desfazer) relê ['dietPlan', 'day', dia].
    keys.push(...localDates.map(localDate => [...QUERY_KEYS.dietPlan, DIET_DAY_SUBKEY, localDate] as QueryKey));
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

/**
 * CP-N2.2 — Mudou uma meta (ou o que recalcula as metas: objetivo, corpo).
 * A Home e o Diário mostram a meta DO DIA, gravada pelo servidor em
 * /nutrition/day: só invalidar o perfil deixaria os anéis com a meta antiga.
 *
 * CP-N3.4 (A12/D6) — o PONTO ÚNICO depois de qualquer coisa que muda a meta:
 * PUT /users/me/targets, PATCH de meta/corpo/objetivo, PUT/DELETE da dieta e
 * editar/arquivar alimento (modo dieta: a soma calculada muda). A meta do dia
 * alimenta também as missões (bater calorias/proteína), o relatório semanal,
 * a água (meta de hidratação), a dieta do dia (card "Hoje") e o estado da
 * tela Metas.
 */
export function goalChangeInvalidationKeys(): QueryKey[] {
  return [
    QUERY_KEYS.userProfile,
    QUERY_KEYS.nutritionDay,
    QUERY_KEYS.nutritionHistory,
    QUERY_KEYS.dailyMissions,
    QUERY_KEYS.weeklyReportLatest,
    QUERY_KEYS.weeklyReport,
    QUERY_KEYS.hydrationHistory,
    QUERY_KEYS.targets,
  ];
}

/** ['dietPlan', 'day', data] — a dieta do dia lê a meta do dia (card "Hoje", só metas). */
function isDietDayKey(queryKey: QueryKey): boolean {
  return queryKey[0] === QUERY_KEYS.dietPlan[0] && queryKey[1] === DIET_DAY_SUBKEY;
}

export async function invalidateAfterGoalChange(queryClient: QueryClient): Promise<void> {
  await Promise.allSettled([
    ...goalChangeInvalidationKeys().map(queryKey => queryClient.invalidateQueries({ queryKey })),
    queryClient.invalidateQueries({ predicate: query => isDietDayKey(query.queryKey) }),
  ]);
}
