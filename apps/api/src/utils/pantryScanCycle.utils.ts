// apps/api/src/utils/pantryScanCycle.utils.ts
// CP-D2 — Ciclo mensal de scans do Pantry Scanner (plano grátis).
//
// getNextScanResetDate saiu do pantryScanner.controller.ts sem mudança: o
// controller continua zerando o ciclo do mesmo jeito (resetScanCycleIfNeeded).
// getPantryScanStatus só LÊ: é o saldo que GET /users/me devolve para a Home
// e a aba do Pantry mostrarem antes da primeira leitura da sessão. Ciclo
// vencido e ainda não zerado no banco (o zeramento é preguiçoso, na próxima
// leitura) já aparece zerado, como o controller vai tratar.
import { FREE_PANTRY_SCANS_PER_MONTH } from '@blendi/shared';
import { addMonths } from 'date-fns';

import { getEntitlement } from './entitlement.utils';
export function getNextScanResetDate(scanResetDate: Date, now = new Date()): Date {
  let nextScanResetDate = new Date(scanResetDate);

  while (now.getTime() > nextScanResetDate.getTime()) {
    nextScanResetDate = addMonths(nextScanResetDate, 1);
  }

  return nextScanResetDate;
}

export interface PantryScanStatus {
  scansUsed: number;
  scansLimit: number;
  resetDate: string;
}

interface PantryScanCycleSource {
  isPro?: boolean;
  scanCount?: number;
  scanResetDate?: Date | string | null;
}

/** Saldo do ciclo do plano grátis. Pro (sem limite) ou conta sem ciclo: null. */
export function getPantryScanStatus(
  user: PantryScanCycleSource,
  now = new Date()
): PantryScanStatus | null {
  if (getEntitlement(user).isPro || !user.scanResetDate) {
    return null;
  }

  const scanResetDate = new Date(user.scanResetDate);
  if (Number.isNaN(scanResetDate.getTime())) {
    return null;
  }

  const isCycleOver = now.getTime() > scanResetDate.getTime();

  return {
    scansUsed: isCycleOver ? 0 : Math.max(0, user.scanCount ?? 0),
    scansLimit: FREE_PANTRY_SCANS_PER_MONTH,
    resetDate: (isCycleOver ? getNextScanResetDate(scanResetDate, now) : scanResetDate).toISOString(),
  };
}
