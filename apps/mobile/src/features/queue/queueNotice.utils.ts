// CP-N2.3 — Regras puras do aviso de fila parada (sem React), testadas à parte.
//
// "Não vai contar" (decisão 3) é a MESMA conta que a API faz quando o item
// chegar (isPendingLogStreakEligible, do shared): blend pela hora em que
// terminou (até 36 h), registro rápido e água pelo dia gravado — hoje, ou
// ontem antes das 12:00 — no fuso da CONTA.

import { isPendingLogStreakEligible } from '@blendi/shared';

import { isPendingLogOwnedBy, pendingLogType, type PendingLog } from '../../utils/pendingBlends.utils';

/** Itens da conta logada (item de outra conta nunca é mostrado nem enviado). */
export function visibleQueueItems(items: ReadonlyArray<PendingLog>, userId: string | null | undefined): PendingLog[] {
  if (!userId) return [];
  return items.filter(item => isPendingLogOwnedBy(item, userId));
}

/** Este item, chegando agora, ainda conta para streak/XP? Fuso inválido → conta (não alarma à toa). */
export function wouldCountNow(item: PendingLog, timeZone: string, now: Date): boolean {
  try {
    return isPendingLogStreakEligible(
      {
        kind: pendingLogType(item),
        localDate: item.localDate,
        completedAt: pendingLogType(item) === 'blend' ? (item as { completedAt?: string }).completedAt : undefined,
      },
      timeZone,
      now,
    );
  } catch {
    return true;
  }
}

export function hasLateItems(items: ReadonlyArray<PendingLog>, timeZone: string, now: Date): boolean {
  return items.some(item => !wouldCountNow(item, timeZone, now));
}

/** Fuso da conta; sem ele, o do aparelho; ilegível, UTC. */
export function resolveAccountTimeZone(accountTimeZone: string | null | undefined): string {
  if (accountTimeZone) return accountTimeZone;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
