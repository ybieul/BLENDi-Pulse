// apps/mobile/src/hooks/useSupplementStack.ts
// CP-N2.3a — O stack de suplementos DO DIA: ['supplementStack', hoje].
//
// GET /supplement-stack devolve a lista E o check de hoje (checkedToday,
// consumedTodayCount), calculado pelo servidor no dia da conta. Com a chave
// sem data e prazo de 24 h, o check de ontem continuava na tela depois da
// meia-noite. Com o dia na chave, a virada (useToday) troca a chave e a busca
// nova sai sozinha — o mesmo jeito do ['nutritionDay', dia].
//
// Um ponto só para quem lê (Diário, Gerenciar stack) e para quem escreve
// (check otimista): todos usam supplementStackKey(dia). Quem só invalida usa a
// raiz (QUERY_KEYS.supplementStack), que pega qualquer dia.

import { useQuery } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { getStack, type SupplementStackItem } from '../services/supplementStack.service';

export type SupplementStackKey = readonly [...typeof QUERY_KEYS.supplementStack, LocalDate];

export function supplementStackKey(localDate: LocalDate): SupplementStackKey {
  return [...QUERY_KEYS.supplementStack, localDate] as const;
}

/**
 * A lista do dia anterior com o check zerado: o que o servidor vai dizer na
 * virada (a lista quase nunca muda de um dia para o outro; o check sempre
 * zera). Só aparece enquanto a resposta do dia novo não chega — inclusive sem
 * internet na virada, em vez de uma lista vazia.
 */
export function withoutTodayChecks(stack: ReadonlyArray<SupplementStackItem>): SupplementStackItem[] {
  return stack.map(item => ({ ...item, consumedTodayCount: 0, checkedToday: false, checkedAt: null }));
}

export function useSupplementStack(today: LocalDate, options: { enabled?: boolean; retry?: number } = {}) {
  return useQuery<SupplementStackItem[], Error, SupplementStackItem[], SupplementStackKey>({
    queryKey: supplementStackKey(today),
    queryFn: getStack,
    staleTime: CACHE_CONFIG.SUPPLEMENT_STACK_TTL,
    enabled: options.enabled ?? true,
    ...(options.retry !== undefined ? { retry: options.retry } : {}),
    // Chave nova (virada do dia) sem dado ainda: a lista de antes, desmarcada.
    // NUNCA a resposta de ontem como está — era o bug.
    placeholderData: previous => (previous ? withoutTodayChecks(previous) : undefined),
  });
}
