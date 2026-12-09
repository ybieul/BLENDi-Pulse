import type { ISupplementLog } from '../models/SupplementLog';

const INTEGER_DOSAGE_PATTERN = /^\d+$/;

export function getSupplementDailyTargetCount(
  dosage: string,
  explicitDailyTargetCount?: number | null,
): number {
  if (
    typeof explicitDailyTargetCount === 'number'
    && Number.isSafeInteger(explicitDailyTargetCount)
    && explicitDailyTargetCount >= 1
  ) {
    return explicitDailyTargetCount;
  }

  const normalizedDosage = dosage.trim();

  if (!INTEGER_DOSAGE_PATTERN.test(normalizedDosage)) {
    return 1;
  }

  const parsedCount = Number(normalizedDosage);

  if (!Number.isSafeInteger(parsedCount) || parsedCount < 1) {
    return 1;
  }

  return parsedCount;
}

export function getSupplementConsumedCount(
  log?: Pick<ISupplementLog, 'consumedCount'> | null,
): number {
  if (!log) {
    return 0;
  }

  const parsedCount = typeof log.consumedCount === 'number' ? log.consumedCount : 1;

  if (!Number.isFinite(parsedCount) || parsedCount < 1) {
    return 1;
  }

  return Math.floor(parsedCount);
}
/**
 * CP-N1.5 — Doses do dia de um registro cujo suplemento NÃO está mais no
 * stack ativo (removido ou desativado), pelo snapshot gravado no registro.
 * null = registro antigo sem snapshot (sem dado para saber a meta; o
 * histórico de suplementos também o ignora).
 */
export function getRemovedSupplementDailyTargetCount(
  log: Pick<ISupplementLog, 'snapshotDosage' | 'snapshotDailyTargetCount'>,
): number | null {
  if (typeof log.snapshotDosage !== 'string' || log.snapshotDosage.trim() === '') {
    return null;
  }
  return getSupplementDailyTargetCount(log.snapshotDosage, log.snapshotDailyTargetCount);
}
