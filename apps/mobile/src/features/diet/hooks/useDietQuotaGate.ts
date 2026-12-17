// apps/mobile/src/features/diet/hooks/useDietQuotaGate.ts
// CP-N3.2 (Tarefas 5 e 6; risco E2) — Cota do grátis para CRIAR alimento /
// refeição salva. Só criar bloqueia: lista, edição e arquivar seguem normais,
// inclusive para o ex-Pro acima do limite ("80 de 50").
//   • `atLimit`: grátis com contagem ≥ FREE_* (pelo cache; sem contagem ainda,
//     deixa tentar — o servidor responde 403 e a tela abre o paywall);
//   • `ensureCanCreate()`: no limite abre o paywall 'quota_exhausted' e
//     devolve false; senão true.
// Números da cota só do shared (FREE_USER_FOODS / FREE_SAVED_MEALS).
// B3 (correções): a contagem desconta os itens arquivados/apagados com
// "Desfazer" ainda pendente (o DELETE só sai depois da janela) — quem acaba de
// liberar uma vaga não vê o paywall.

import { useCallback } from 'react';
import { FREE_SAVED_MEALS, FREE_USER_FOODS } from '@blendi/shared';

import { useIsPro } from '../../../hooks/useIsPro';
import { countHiddenDietDeletions, useHiddenDietKeys, type DietDeletionTarget } from './dietUndoHidden';
import { useDietPaywall } from './useDietPaywall';
import { useSavedMealsCount } from './useSavedMeals';
import { useUserFoodsCount } from './useUserFoods';

export interface DietQuotaGate {
  isPro: boolean;
  /** Contagem atual (undefined = ainda sem dado). */
  used: number | undefined;
  /** Limite do grátis. */
  max: number;
  /** Grátis e já no limite (ou acima, ex-Pro). */
  atLimit: boolean;
  /** Acima do limite (ex-Pro): texto próprio. */
  overLimit: boolean;
  ensureCanCreate: () => boolean;
}

function useGate(used: number | undefined, max: number): DietQuotaGate {
  const isPro = useIsPro();
  const { openQuotaPaywall } = useDietPaywall();
  const atLimit = !isPro && used !== undefined && used >= max;
  const overLimit = !isPro && used !== undefined && used > max;
  const ensureCanCreate = useCallback(() => {
    if (!atLimit) return true;
    openQuotaPaywall();
    return false;
  }, [atLimit, openQuotaPaywall]);
  return { isPro, used, max, atLimit, overLimit, ensureCanCreate };
}

/** Contagem do servidor menos os DELETEs pendentes do Desfazer (B3). */
function useCountWithoutPendingDeletions(count: number | undefined, kind: DietDeletionTarget['kind']): number | undefined {
  const pendingDeletions = countHiddenDietDeletions(useHiddenDietKeys(), kind);
  return count === undefined ? undefined : Math.max(0, count - pendingDeletions);
}

export function useUserFoodsQuotaGate(): DietQuotaGate {
  return useGate(useCountWithoutPendingDeletions(useUserFoodsCount().data, 'userFood'), FREE_USER_FOODS);
}

export function useSavedMealsQuotaGate(): DietQuotaGate {
  return useGate(useCountWithoutPendingDeletions(useSavedMealsCount().data, 'savedMeal'), FREE_SAVED_MEALS);
}
