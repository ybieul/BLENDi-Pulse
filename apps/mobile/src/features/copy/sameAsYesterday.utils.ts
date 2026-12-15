// CP-N2.3 — Card "Igual a ontem?" (regras puras + "Agora não" guardado).
//
// Aparece no Dia de HOJE quando hoje não tem nenhum registro de comida
// (servidor ou fila: blend, manual, cópia) e ontem tem pelo menos um
// eaten/deviated. "Agora não" vale só até o dia virar e é por conta
// (chave com o id: não vaza entre contas no mesmo aparelho).

import { roundNutrient, type FoodLogResponse, type LocalDate } from '@blendi/shared';

import { createAppStorage } from '../../config/storage';

const storage = createAppStorage('blendi-pulse');
const DISMISS_KEY_PREFIX = 'same_as_yesterday_dismissed:';

export interface YesterdaySummary {
  count: number;
  kcal: number;
}

/** Resumo de ontem (só eaten/deviated, o que a cópia leva); null = nada a copiar. */
export function summarizeYesterday(logs: ReadonlyArray<FoodLogResponse> | undefined): YesterdaySummary | null {
  const copyable = (logs ?? []).filter(log => log.status === 'eaten' || log.status === 'deviated');
  if (copyable.length === 0) return null;
  return {
    count: copyable.length,
    kcal: Math.round(roundNutrient(copyable.reduce((sum, log) => sum + log.totals.calories, 0))),
  };
}

export function isSameAsYesterdayDismissed(userId: string | null | undefined, today: LocalDate): boolean {
  if (!userId) return false;
  return storage.getString(`${DISMISS_KEY_PREFIX}${userId}`) === today;
}

export function dismissSameAsYesterday(userId: string | null | undefined, today: LocalDate): void {
  if (!userId) return;
  storage.set(`${DISMISS_KEY_PREFIX}${userId}`, today);
}
