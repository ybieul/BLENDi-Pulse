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
  localHour,
  parseLocalDate,
  startOfLocalDayUtc,
  toLocalDate,
  todayLocalDate,
  weekStartLocalDate,
} from './localDate';
export type { LocalDate } from './localDate';
