// Doses de hoje de um suplemento do stack, normalizadas (veio do TrackScreen;
// CP-N2.1 move para cá, usada pelo Dia do Diário).
import type { SupplementStackItem } from '../../services/supplementStack.service';

export function getNormalizedSupplementProgress(
  supplement: SupplementStackItem,
): { dailyTargetCount: number; consumedTodayCount: number } {
  const rawDailyTargetCount = (supplement as { dailyTargetCount?: unknown }).dailyTargetCount;
  const dailyTargetCount =
    typeof rawDailyTargetCount === 'number'
    && Number.isSafeInteger(rawDailyTargetCount)
    && rawDailyTargetCount >= 1
      ? rawDailyTargetCount
      : 1;
  const rawConsumedTodayCount = (supplement as { consumedTodayCount?: unknown }).consumedTodayCount;
  const fallbackConsumedTodayCount = supplement.checkedToday === true ? dailyTargetCount : 0;
  const normalizedConsumedTodayCount =
    typeof rawConsumedTodayCount === 'number' && Number.isFinite(rawConsumedTodayCount)
      ? Math.floor(rawConsumedTodayCount)
      : fallbackConsumedTodayCount;

  return {
    dailyTargetCount,
    consumedTodayCount:
      normalizedConsumedTodayCount <= 0
        ? 0
        : normalizedConsumedTodayCount >= dailyTargetCount
          ? dailyTargetCount
          : normalizedConsumedTodayCount,
  };
}
