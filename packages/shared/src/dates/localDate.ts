// CP-N0.3 — Datas e "hoje": FONTE ÚNICA para API e app.
//
// ── Regra de "hoje" (decisão do Gabriel, 07/12/2026) ─────────────────────────
// • O dia de um registro (localDate) é calculado PELO APP, no fuso do
//   aparelho, no momento do registro (todayLocalDate(fusoDoAparelho, agora)).
// • O servidor NÃO recalcula esse dia: só confere se ele está na janela
//   [hoje − BACKDATE_MAX_DAYS, hoje + FUTURE_DATE_SLACK_DAYS] no fuso da
//   conta (isWithinBackdateWindow). A folga de +1 dia cobre a defasagem entre
//   o fuso do aparelho e o da conta (viagem, sincronização atrasada).
// • XP, missões e streak usam o fuso da conta, que acompanha o do aparelho
//   (apps/mobile/src/services/timezone.service.ts, syncTimezoneIfNeeded).
//
// ── Convenção ────────────────────────────────────────────────────────────────
// • LocalDate ('YYYY-MM-DD') é TEXTO DE CALENDÁRIO: um dia na folhinha, sem
//   hora e sem fuso. Nunca vire LocalDate em Date com `new Date('2026-12-07')`
//   (isso é meia-noite UTC, não meia-noite local).
// • Date é SEMPRE um instante UTC. Nada aqui devolve Date com "campos UTC
//   codificando a hora local" (o truque do toLocalDate da API).
// • Funções puras: o "agora" sempre entra por parâmetro; nada lê o relógio do
//   sistema nem o fuso do processo. Só Intl nativo, sem biblioteca.
// • Aritmética de dias (addDays, diffDays, weekStartLocalDate,
//   localDateRange) é feita no calendário, sem passar por horas: imune a
//   horário de verão e a dias de 23 h/25 h.
// • Fuso inválido lança InvalidTimeZoneError (RangeError, code
//   'timezone/invalid'); LocalDate inválida lança RangeError.

import { z } from 'zod';

import { BACKDATE_MAX_DAYS, FUTURE_DATE_SLACK_DAYS } from '../planLimits';
import { isValidIanaTimezone } from '../utils/timezone.utils';

// ─── Tipos e constantes ───────────────────────────────────────────────────────

/**
 * Dia de calendário 'YYYY-MM-DD' (texto marcado). Crie com parseLocalDate/localDateSchema.
 * CP-N1.1: a marca é uma propriedade com nome (não mais um `unique symbol`
 * local) para schemas de outros arquivos que usam localDateSchema poderem
 * gerar o .d.ts (TS4023). Só tipo: nada muda em runtime.
 */
export type LocalDate = string & { readonly __localDateBrand: true };

/** Teto de dias que localDateRange devolve (inclusivo). */
export const LOCAL_DATE_RANGE_MAX_DAYS = 400;

const MS_PER_SECOND = 1000;
/** CP-N3.3 — minutos numa hora e ms num minuto (para quem conta horário de parede). */
export const MINUTES_PER_HOUR = 60;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;
export const HOURS_PER_DAY = 24;
const MS_PER_HOUR = 60 * 60 * MS_PER_SECOND;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_YEAR = 1;
const MAX_YEAR = 9999;

type CalendarParts = { year: number; month: number; day: number };
type WallParts = CalendarParts & { hour: number; minute: number; second: number };

/** Fuso IANA desconhecido ou vazio. `code` igual ao da API ('timezone/invalid'). */
export class InvalidTimeZoneError extends RangeError {
  readonly code = 'timezone/invalid';
  readonly timeZone: unknown;

  constructor(timeZone: unknown) {
    super(`Invalid IANA timezone: "${String(timeZone)}"`);
    this.name = 'InvalidTimeZoneError';
    this.timeZone = timeZone;
  }
}

// ─── Calendário (sem fuso) ────────────────────────────────────────────────────

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function readCalendarParts(value: unknown): CalendarParts | null {
  if (typeof value !== 'string') return null;
  const match = LOCAL_DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < MIN_YEAR || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function requireCalendarParts(value: string, label = 'date'): CalendarParts {
  const parts = readCalendarParts(value);
  if (!parts) throw new RangeError(`Invalid LocalDate for ${label}: "${String(value)}" (expected an existing YYYY-MM-DD)`);
  return parts;
}

/** Milissegundos de `year-month-day hh:mm:ss` lidos como se fossem UTC (anos < 100 corretos). */
function wallToMs({ year, month, day }: CalendarParts, hour = 0, minute = 0, second = 0): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

/** Número do dia desde 1970-01-01 (pode ser negativo). */
function toEpochDay(parts: CalendarParts): number {
  return Math.round(wallToMs(parts) / MS_PER_DAY);
}

function fromEpochDay(epochDay: number): LocalDate {
  const date = new Date(epochDay * MS_PER_DAY);
  const year = date.getUTCFullYear();
  if (!Number.isFinite(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`LocalDate out of range (years ${MIN_YEAR}-${MAX_YEAR})`);
  }
  return formatCalendarParts({ year, month: date.getUTCMonth() + 1, day: date.getUTCDate() });
}

function formatCalendarParts({ year, month, day }: CalendarParts): LocalDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as LocalDate;
}

/** true se `value` é 'YYYY-MM-DD' de um dia que existe (29/02 só em ano bissexto). */
export function isLocalDate(value: unknown): value is LocalDate {
  return readCalendarParts(value) !== null;
}

/** Valida e marca uma string como LocalDate; lança RangeError se o dia não existir. */
export function parseLocalDate(value: string): LocalDate {
  requireCalendarParts(value);
  return value as LocalDate;
}

/**
 * Zod: 'YYYY-MM-DD' de um dia que existe. Rejeita 2026-02-31, 2026-13-01,
 * '2026-1-5', '2026-01-05T00:00:00Z' etc. Saída tipada como LocalDate.
 */
export const localDateSchema = z
  .string({ message: 'errors.validation.invalid_option' })
  .refine(isLocalDate, { message: 'errors.validation.invalid_option' })
  .transform(value => value as LocalDate);

/** Soma `n` dias de calendário (n pode ser negativo). */
export function addDays(date: LocalDate, n: number): LocalDate {
  if (!Number.isInteger(n)) throw new RangeError(`addDays: n must be an integer, got ${n}`);
  return fromEpochDay(toEpochDay(requireCalendarParts(date)) + n);
}

/** Dias de calendário de `from` até `to` (to − from): diffDays('2026-12-07', '2026-12-08') === 1. */
export function diffDays(from: LocalDate, to: LocalDate): number {
  return toEpochDay(requireCalendarParts(to, 'to')) - toEpochDay(requireCalendarParts(from, 'from'));
}

/**
 * Todos os dias de `from` até `to`, inclusive, em ordem. Lança RangeError se
 * from > to ou se passar de LOCAL_DATE_RANGE_MAX_DAYS dias.
 */
export function localDateRange(from: LocalDate, to: LocalDate): LocalDate[] {
  const start = toEpochDay(requireCalendarParts(from, 'from'));
  const end = toEpochDay(requireCalendarParts(to, 'to'));
  if (start > end) throw new RangeError(`localDateRange: from (${from}) is after to (${to})`);
  const length = end - start + 1;
  if (length > LOCAL_DATE_RANGE_MAX_DAYS) {
    throw new RangeError(`localDateRange: ${length} days exceeds the ${LOCAL_DATE_RANGE_MAX_DAYS}-day limit`);
  }
  return Array.from({ length }, (_, index) => fromEpochDay(start + index));
}

/** Segunda-feira da semana de `date` (semana de segunda a domingo, igual ao relatório semanal). */
export function weekStartLocalDate(date: LocalDate): LocalDate {
  const epochDay = toEpochDay(requireCalendarParts(date));
  // 1970-01-01 foi quinta-feira: (epochDay + 3) mod 7 dá 0 na segunda.
  const daysSinceMonday = (((epochDay + 3) % 7) + 7) % 7;
  return fromEpochDay(epochDay - daysSinceMonday);
}

/**
 * CP-N3.1 — Dia da semana ISO 8601 de `date`: 1 = segunda … 7 = domingo
 * (DIFERENTE do Date.getDay(), em que domingo é 0). Usado pelos tipos de dia
 * da dieta (WEEKDAYS em diet/dietConstants.ts). Só calendário, sem fuso.
 */
export function localDateWeekday(date: LocalDate): number {
  const epochDay = toEpochDay(requireCalendarParts(date));
  // 1970-01-01 foi quinta-feira (ISO 4): (epochDay + 3) mod 7 dá 0 na segunda.
  return ((((epochDay + 3) % 7) + 7) % 7) + 1;
}

// ─── Fuso (Intl) ──────────────────────────────────────────────────────────────

// Caches só de desempenho (não mudam resultado): validar o fuso e montar o
// Intl.DateTimeFormat são caros, sobretudo no Hermes, e estas funções rodam
// por linha em listas e agregações.
const validTimeZones = new Set<string>();
const formatters = new Map<string, Intl.DateTimeFormat>();

function assertTimeZone(timeZone: string): void {
  if (typeof timeZone === 'string' && validTimeZones.has(timeZone)) return;
  if (typeof timeZone !== 'string' || !isValidIanaTimezone(timeZone)) throw new InvalidTimeZoneError(timeZone);
  validTimeZones.add(timeZone);
}

function assertInstant(instant: Date, label: string): number {
  const ms = instant instanceof Date ? instant.getTime() : Number.NaN;
  if (!Number.isFinite(ms)) throw new RangeError(`${label}: expected a valid Date instant`);
  return ms;
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    // Mesmas opções já usadas em produção no app (Hermes) e na API.
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function wallParts(ms: number, timeZone: string): WallParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
  const hour = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    // hour12: false devolve "24" à meia-noite em alguns motores.
    hour: hour === 24 ? 0 : hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/** Hora de parede (como ms "UTC") que o fuso mostra no instante `ms`, exata ao milissegundo. */
function wallMsAt(ms: number, timeZone: string): number {
  const parts = wallParts(ms, timeZone);
  const subSecond = ((ms % MS_PER_SECOND) + MS_PER_SECOND) % MS_PER_SECOND;
  return wallToMs(parts, parts.hour, parts.minute, parts.second) + subSecond;
}

function offsetAt(ms: number, timeZone: string): number {
  return wallMsAt(ms, timeZone) - ms;
}

/** Dia de calendário do instante `instant` no fuso `timeZone`. */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
  assertTimeZone(timeZone);
  return formatCalendarParts(wallParts(assertInstant(instant, 'toLocalDate'), timeZone));
}

/** "Hoje" no fuso `timeZone`, no instante `now` (o chamador passa new Date()). */
export function todayLocalDate(timeZone: string, now: Date): LocalDate {
  return toLocalDate(now, timeZone);
}

/** Hora local (0–23) do instante `now` no fuso `timeZone`. */
export function localHour(now: Date, timeZone: string): number {
  assertTimeZone(timeZone);
  return wallParts(assertInstant(now, 'localHour'), timeZone).hour;
}

/**
 * CP-N3.3 — Minutos desde a meia-noite (0–1439) do instante `now` no fuso
 * `timeZone` (hora de parede: 07:30 → 450). Fuso inválido lança.
 */
export function localMinutesOfDay(now: Date, timeZone: string): number {
  assertTimeZone(timeZone);
  const parts = wallParts(assertInstant(now, 'localMinutesOfDay'), timeZone);
  return parts.hour * MINUTES_PER_HOUR + parts.minute;
}

/**
 * CP-N3.3 — Minutos de RELÓGIO DE PAREDE entre 00:00 do dia `date` e o
 * instante `instant` no fuso: dias inteiros × 24 h + minutos do dia local do
 * instante (07:30 do próprio dia → 450; 00:10 do dia seguinte → 1450; antes
 * do dia → negativo). Conta pela hora escrita, sem o salto do horário de verão.
 */
export function wallMinutesFromLocalDate(date: LocalDate, instant: Date, timeZone: string): number {
  const days = diffDays(date, toLocalDate(instant, timeZone));
  return days * HOURS_PER_DAY * MINUTES_PER_HOUR + localMinutesOfDay(instant, timeZone);
}

/**
 * Primeiro instante UTC do dia `date` no fuso `timeZone` (início inclusivo,
 * para consultas `createdAt >= início`).
 *
 * Correto em dias de 23 h e 25 h e quando a meia-noite não existe (fusos que
 * mudam o relógio às 00:00, ex. America/Santiago, America/Havana): aí o dia
 * começa no instante da troca (01:00 local). Se a meia-noite se repete, vale
 * a primeira.
 */
export function startOfLocalDayUtc(date: LocalDate, timeZone: string): Date {
  assertTimeZone(timeZone);
  const target = wallToMs(requireCalendarParts(date));

  // Os dois deslocamentos possíveis perto do dia (antes/depois de uma troca).
  const offsetBefore = offsetAt(target - MS_PER_DAY, timeZone);
  const offsetAfter = offsetAt(target + MS_PER_DAY, timeZone);
  const candidates = [target - offsetBefore, target - offsetAfter].sort((a, b) => a - b);

  for (const candidate of candidates) {
    if (wallMsAt(candidate, timeZone) === target) return new Date(candidate);
  }

  // Meia-noite caiu num buraco (relógio adiantado): o dia começa no instante
  // da troca, o primeiro em que a parede chega a `target`. Busca binária
  // entre os candidatos, onde só existe essa troca.
  let low = Math.min(...candidates) - 1;
  let high = Math.max(...candidates);
  if (wallMsAt(low, timeZone) >= target || wallMsAt(high, timeZone) < target) {
    throw new RangeError(`startOfLocalDayUtc: could not resolve ${date} in ${timeZone}`);
  }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (wallMsAt(middle, timeZone) >= target) high = middle;
    else low = middle;
  }
  return new Date(high);
}

/**
 * Fim EXCLUSIVO do dia `date` no fuso: o início do dia seguinte (para
 * consultas `createdAt < fim`). Os intervalos [início, fim) de dias
 * consecutivos se encostam sem buraco nem sobreposição.
 */
export function endOfLocalDayUtcExclusive(date: LocalDate, timeZone: string): Date {
  return startOfLocalDayUtc(addDays(date, 1), timeZone);
}

/**
 * true se `date` está na janela de registro: de hoje − BACKDATE_MAX_DAYS até
 * hoje + FUTURE_DATE_SLACK_DAYS, inclusive, com "hoje" no fuso `timeZone`
 * (no servidor, o fuso da conta). Texto que não é LocalDate devolve false.
 * Fuso inválido lança InvalidTimeZoneError.
 */
export function isWithinBackdateWindow(date: LocalDate, timeZone: string, now: Date): boolean {
  const today = todayLocalDate(timeZone, now);
  if (!isLocalDate(date)) return false;
  const offset = diffDays(today, date);
  return offset >= -BACKDATE_MAX_DAYS && offset <= FUTURE_DATE_SLACK_DAYS;
}
