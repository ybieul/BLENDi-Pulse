// CP-N4.1 — Regras puras do Progresso, usadas pela API e pelo app: faixa da
// meta, nível do dia (Constância), ritmo das refeições, limite do plano e
// janelas de datas. Nada aqui lê o relógio: "hoje" e o fuso entram por
// parâmetro.

import {
  effectiveLoggedAt,
  HOURS_PER_DAY,
  MINUTES_PER_HOUR,
  addDays,
  localDateWeekday,
  wallMinutesFromLocalDate,
  weekStartLocalDate,
  type LocalDate,
} from '../dates';
import { BACKDATE_MAX_DAYS, FREE_HISTORY_DAYS } from '../planLimits';
import { DAYS_PER_WEEK } from '../targets/targetConstants';
import {
  CALORIE_BAND_MAX_RATIO,
  CALORIE_BAND_MIN_RATIO,
  COMPLETE_DAY_PROTEIN_RATIO,
  CONSTANCY_WEEKS,
  DAY_LEVEL,
  type CompletenessLevel,
  type ProgressPeriod,
} from './progressConstants';

export interface LocalDateSpan {
  from: LocalDate;
  to: LocalDate;
}

// ─── Janelas ─────────────────────────────────────────────────────────────────

/** Os últimos `period` dias, terminando em hoje. */
export function progressPeriodSpan(period: ProgressPeriod, today: LocalDate): LocalDateSpan {
  return { from: addDays(today, 1 - period), to: today };
}

/** As CONSTANCY_WEEKS semanas de segunda a domingo, até hoje (a atual, incompleta). */
export function constancySpan(today: LocalDate): LocalDateSpan {
  return { from: addDays(weekStartLocalDate(today), -(CONSTANCY_WEEKS - 1) * DAYS_PER_WEEK), to: today };
}

// ─── Limite do plano ─────────────────────────────────────────────────────────

/** Grátis: o dia mais antigo do histórico (hoje é o 1º dos FREE_HISTORY_DAYS). */
export function oldestFreeHistoryDate(today: LocalDate): LocalDate {
  return addDays(today, 1 - FREE_HISTORY_DAYS);
}

/** O dia mais antigo em que ainda se escreve (registrar, editar, copiar, marcar). */
export function oldestWritableDate(today: LocalDate): LocalDate {
  return addDays(today, -BACKDATE_MAX_DAYS);
}

/**
 * Grátis: o dia mais antigo que o Diário abre. Nunca menor que a janela de
 * escrita: BACKDATE_MAX_DAYS alcança hoje − 30 e FREE_HISTORY_DAYS (contando
 * hoje) só hoje − 29, e quem pode registrar num dia precisa poder vê-lo.
 */
export function oldestFreeReadableDay(today: LocalDate): LocalDate {
  const history = oldestFreeHistoryDate(today);
  const writable = oldestWritableDate(today);
  return history < writable ? history : writable;
}

/** O plano deixa ABRIR este dia? (Pro: qualquer dia.) */
export function canReadDay(date: LocalDate, today: LocalDate, isPro: boolean): boolean {
  return isPro || date >= oldestFreeReadableDay(today);
}

// ─── Calorias ────────────────────────────────────────────────────────────────

export type CalorieBandStatus = 'below' | 'inBand' | 'above';

export interface CalorieBand {
  min: number;
  max: number;
}

/** Faixa da meta do dia; null sem meta (0 ou inválida). */
export function calorieBandFor(targetCalories: number): CalorieBand | null {
  if (!Number.isFinite(targetCalories) || targetCalories <= 0) return null;
  return { min: targetCalories * CALORIE_BAND_MIN_RATIO, max: targetCalories * CALORIE_BAND_MAX_RATIO };
}

/** Onde o consumo caiu em relação à faixa; null sem meta. */
export function calorieBandStatus(calories: number, targetCalories: number): CalorieBandStatus | null {
  const band = calorieBandFor(targetCalories);
  if (!band) return null;
  if (calories < band.min) return 'below';
  return calories > band.max ? 'above' : 'inBand';
}

// ─── Constância ──────────────────────────────────────────────────────────────

export interface CompletenessInput {
  /** Registros de comida que somam ("Pulei" não conta). */
  foodLogCount: number;
  hydrationMl: number;
  supplementsTaken: number;
  /** calorieGoalFor(...).hit da API: já com o objetivo do dia e o piso. */
  calorieGoalHit: boolean;
  protein: number;
  proteinTarget: number;
  hydrationTargetMl: number;
}

/** Nível do dia na Constância. Meta 0 nunca conta como batida. */
export function completenessLevel(day: CompletenessInput): CompletenessLevel {
  if (day.foodLogCount <= 0) return day.hydrationMl > 0 || day.supplementsTaken > 0 ? DAY_LEVEL.extrasOnly : DAY_LEVEL.empty;
  if (!day.calorieGoalHit) return DAY_LEVEL.food;
  const proteinOk = day.proteinTarget > 0 && day.protein >= day.proteinTarget * COMPLETE_DAY_PROTEIN_RATIO;
  const waterOk = day.hydrationTargetMl > 0 && day.hydrationMl >= day.hydrationTargetMl;
  return proteinOk && waterOk ? DAY_LEVEL.complete : DAY_LEVEL.calorieGoal;
}

// ─── Ritmo das refeições ─────────────────────────────────────────────────────

export interface MealRhythmEntry {
  localDate: LocalDate;
  status: string;
  createdAt: Date;
  /** Instante do toque (marcação da dieta), inclusive feita sem internet. */
  clientMarkedAt?: Date | null;
  /** CP-N4.5 — hora do toque já validada (registro rápido, alimento, refeição salva, blend). */
  loggedAt?: Date | null;
}

export interface MealRhythm {
  /** [dia da semana, segunda = 0][hora 0–23] → registros. */
  cells: number[][];
  /** Hora com mais registros (empate: a mais cedo); null sem registro. */
  peakHour: number | null;
  /** Minutos desde 00:00; null sem dado. */
  firstMealAvgMinutes: number | null;
  lastMealAvgMinutes: number | null;
  sampleSize: number;
}

const MINUTES_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR;

/**
 * Minuto do dia em que o registro foi feito, ou null quando essa hora não diz
 * quando a pessoa comeu: "Pulei" e registro feito em outro dia (retroativo ou
 * adiantado). O instante é um só — CP-N4.5: effectiveLoggedAt (loggedAt ??
 * clientMarkedAt ?? createdAt) — e é ELE que precisa cair no dia do registro,
 * no fuso da conta.
 */
export function mealRhythmMinute(entry: MealRhythmEntry, timeZone: string): number | null {
  if (entry.status === 'skipped') return null;
  const minutes = wallMinutesFromLocalDate(entry.localDate, effectiveLoggedAt(entry), timeZone);
  return minutes >= 0 && minutes < MINUTES_PER_DAY ? minutes : null;
}

function averageMinutes(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * Relógio 7×24 + horários médios do 1º e do último registro do dia. O dia de
 * hoje fica fora da média do ÚLTIMO (às 8h, o "último" ainda é o café).
 */
export function buildMealRhythm(entries: readonly MealRhythmEntry[], timeZone: string, today: LocalDate): MealRhythm {
  const cells = Array.from({ length: DAYS_PER_WEEK }, () => new Array<number>(HOURS_PER_DAY).fill(0));
  const perHour = new Array<number>(HOURS_PER_DAY).fill(0);
  const days = new Map<LocalDate, { first: number; last: number }>();
  let sampleSize = 0;

  for (const entry of entries) {
    const minute = mealRhythmMinute(entry, timeZone);
    if (minute === null) continue;
    sampleSize += 1;
    const hour = Math.floor(minute / MINUTES_PER_HOUR);
    const row = cells[localDateWeekday(entry.localDate) - 1] as number[];
    row[hour] = (row[hour] ?? 0) + 1;
    perHour[hour] = (perHour[hour] ?? 0) + 1;
    const day = days.get(entry.localDate);
    days.set(entry.localDate, {
      first: day ? Math.min(day.first, minute) : minute,
      last: day ? Math.max(day.last, minute) : minute,
    });
  }

  return {
    cells,
    peakHour: sampleSize === 0 ? null : perHour.indexOf(Math.max(...perHour)),
    firstMealAvgMinutes: averageMinutes([...days.values()].map(day => day.first)),
    lastMealAvgMinutes: averageMinutes([...days].filter(([date]) => date !== today).map(([, day]) => day.last)),
    sampleSize,
  };
}

// ─── Escala sequencial ───────────────────────────────────────────────────────

/** Passo 0…steps−1 de uma fração (fora de 0–1 é limitada; inválida = 0). */
export function sequentialStep(ratio: number, steps: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  return Math.min(steps - 1, Math.floor(ratio * steps));
}
