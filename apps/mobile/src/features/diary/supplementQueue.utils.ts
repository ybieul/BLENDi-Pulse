// CP-N4.2 — O Meu stack com os toques que esperam na fila (check de
// suplemento offline). O que o servidor devolveu é a base; cada toque da fila
// do dia que o servidor AINDA não aplicou (todayRequestIds) soma ou tira uma
// dose, sem passar da meta nem de zero, na ordem em que foi feito. O item
// fica marcado como "aguardando envio" (ícone de nuvem). Puro, testado à parte.
import type { SupplementStackItem } from '../../services/supplementStack.service';
import type { PendingSupplementCheckLog } from '../../utils/pendingBlends.utils';
import { getNormalizedSupplementProgress } from './supplementProgress.utils';

export type SupplementStackRow = SupplementStackItem & {
  /** Há toque deste suplemento esperando internet. */
  pendingSync?: boolean;
};

export function withPendingSupplementChecks(
  stack: ReadonlyArray<SupplementStackItem>,
  pending: ReadonlyArray<PendingSupplementCheckLog>,
): SupplementStackRow[] {
  if (pending.length === 0) return [...stack];
  return stack.map(item => {
    const applied = new Set((item.todayRequestIds ?? []).map(id => id.toLowerCase()));
    const taps = pending.filter(
      tap => tap.supplementId === item.supplementId && !applied.has(tap.clientRequestId.toLowerCase()),
    );
    if (taps.length === 0) return item;
    const { dailyTargetCount, consumedTodayCount } = getNormalizedSupplementProgress(item);
    const count = taps.reduce(
      (current, tap) => (tap.body.action === 'uncheck' ? Math.max(current - 1, 0) : Math.min(current + 1, dailyTargetCount)),
      consumedTodayCount,
    );
    return {
      ...item,
      consumedTodayCount: count,
      checkedToday: count >= dailyTargetCount,
      checkedAt: count === 0 ? null : item.checkedAt ?? tapInstant(taps),
      pendingSync: true,
    };
  });
}

function tapInstant(taps: ReadonlyArray<PendingSupplementCheckLog>): string | null {
  const first = taps[0];
  return first ? first.loggedAt ?? first.queuedAt : null;
}
