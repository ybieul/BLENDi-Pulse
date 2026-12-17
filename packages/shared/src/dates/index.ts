// CP-N0.3 — Módulo de datas do shared (regra de "hoje" e convenção no
// cabeçalho de localDate.ts).
export {
  InvalidTimeZoneError,
  HOURS_PER_DAY,
  LOCAL_DATE_RANGE_MAX_DAYS,
  MINUTES_PER_HOUR,
  MS_PER_MINUTE,
  addDays,
  diffDays,
  endOfLocalDayUtcExclusive,
  isLocalDate,
  isWithinBackdateWindow,
  localDateRange,
  localDateSchema,
  localDateWeekday,
  localHour,
  localMinutesOfDay,
  parseLocalDate,
  startOfLocalDayUtc,
  toLocalDate,
  todayLocalDate,
  wallMinutesFromLocalDate,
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
