// CP-N4.1 — Chaves do Progresso, sob a raiz ['nutritionHistory'] (quem grava um
// registro já invalida a raiz inteira). O plano entra na chave: ao comprar ou
// vencer o Pro, o app busca de novo em vez de mostrar o corte antigo.
import { PROGRESS_CACHE_PERSISTED_DAYS, addDays, type LocalDate, type ProgressPeriod } from '@blendi/shared';

export const PROGRESS_SUBKEY = 'progress';
export type ProgressWindow = ProgressPeriod | 'constancy';
export type ProgressPlan = 'pro' | 'free';

export type ProgressHistoryKey = readonly ['nutritionHistory', typeof PROGRESS_SUBKEY, ProgressWindow, ProgressPlan, LocalDate];

export function progressHistoryKey(window: ProgressWindow, plan: ProgressPlan, today: LocalDate): ProgressHistoryKey {
  return ['nutritionHistory', PROGRESS_SUBKEY, window, plan, today];
}

/** Só o Progresso de hoje e dos dias recentes vai para o aparelho (abrir sem internet). */
export function isRecentProgressKey(queryKey: readonly unknown[], today: LocalDate): boolean {
  const [root, sub, , , date] = queryKey;
  return (
    root === 'nutritionHistory' &&
    sub === PROGRESS_SUBKEY &&
    typeof date === 'string' &&
    date <= today &&
    date > addDays(today, -PROGRESS_CACHE_PERSISTED_DAYS)
  );
}
