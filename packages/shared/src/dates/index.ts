// CP-N0.3 — Módulo de datas do shared (regra de "hoje" e convenção no
// cabeçalho de localDate.ts).
export {
  InvalidTimeZoneError,
  LOCAL_DATE_RANGE_MAX_DAYS,
  addDays,
  diffDays,
  endOfLocalDayUtcExclusive,
  isLocalDate,
  isWithinBackdateWindow,
  localDateRange,
  localDateSchema,
  localDateWeekday,
  localHour,
  parseLocalDate,
  startOfLocalDayUtc,
  toLocalDate,
  todayLocalDate,
  weekStartLocalDate,
} from './localDate';
export type { LocalDate } from './localDate';
// CP-N1.4a — Streak pelos dias com registro (regras no cabeçalho de streak.ts).
export {
  computeStreak,
  effectiveStreak,
  isPendingLogStreakEligible,
  isStreakEligible,
  longestStreakRun,
  resolveBlendEligibilityInstant,
} from './streak';
export type {
  PendingLogEligibilityInput,
  PendingLogEligibilityKind,
  StoredStreak,
  StreakComputation,
} from './streak';
