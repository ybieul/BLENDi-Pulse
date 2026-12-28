// CP-N4.1 — Limite do histórico do plano grátis, num lugar só. Usado por
// /nutrition/history e pelos históricos antigos (/blend-logs/history,
// /hydration-logs/history, /supplement-logs/history): todos cortam no mesmo
// dia, contado no fuso da conta.

import { oldestFreeHistoryDate, type LocalDate } from '@blendi/shared';

import { getEntitlement, type EntitlementSource } from './entitlement.utils';
import { todayLocalDateKey } from './timezone.utils';

export interface PlanHistoryWindow {
  /** Primeiro dia que o plano deixa ver; null = Pro (sem limite). */
  oldestReadable: LocalDate | null;
  /** O primeiro dia entregue (o pedido, ou o limite quando foi cortado). */
  from: LocalDate;
  /** Presente só quando o pedido começava antes do limite. */
  lockedBefore?: LocalDate;
}

/**
 * Recorta o início de um pedido de histórico pelo plano. Pedido inteiro fora
 * do limite → `from` depois de `to` (intervalo vazio: nenhum dia sai).
 */
export function planHistoryWindow(
  user: EntitlementSource & { timezone: string },
  from: LocalDate,
  now: Date
): PlanHistoryWindow {
  if (getEntitlement(user).isPro) return { oldestReadable: null, from };
  const oldestReadable = oldestFreeHistoryDate(todayLocalDateKey(user.timezone, now));
  return from < oldestReadable ? { oldestReadable, from: oldestReadable, lockedBefore: oldestReadable } : { oldestReadable, from };
}
