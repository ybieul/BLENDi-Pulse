// CP-N4.2 — Regras puras de Minha dieta, Água e Suplementos no Progresso
// (API e app). Como em progressRules.ts, nada aqui lê o relógio: "hoje" e a
// hora entram por parâmetro.
//
// • Aderência (decisão 1): planejadas = refeições da VERSÃO da dieta do dia e
//   do TIPO DE DIA daquele dia (grátis: sempre all_days — targetDayTypeFor).
//   Marcação = isDietMealAdherenceMark; nunca se comparam totais. Marcação de
//   refeição que não está na versão do dia (órfã) ou que é de outro tipo de
//   dia não entra no denominador nem no numerador: é contada à parte, e a taxa
//   nunca passa de 100%.
// • Hoje: a marcação feita conta; refeição ainda sem marcar só entra depois
//   do horário + MEAL_ON_TIME_WINDOW_MINUTES (a mesma folga do "no horário").
//   Sem horário e sem marcação, hoje não entra (não dá para saber se já
//   passou); nos dias terminados, toda refeição planejada entra.
// • Blends: kcal de registros source 'blend' ÷ kcal do período.
// • Água: a meta de cada dia; a média deixa hoje de fora até terminar (a
//   mesma regra do Resumo, ajuste A1 do N4.1).
// • Suplementos: só os dias em que o suplemento estava no stack contam.

import { FOOD_LOG_STATUSES, type FoodLogSource } from '../calorieCounter';
import { addDays, localDateRange, type LocalDate } from '../dates';
import { isDietMealAdherenceMark, dietMarkInstant, type DietAdherenceLogLike } from '../diet/dietAdherence';
import { MEAL_ON_TIME_WINDOW_MINUTES } from '../diet/dietConstants';
import { mealAppliesToDayType } from '../diet/dietMath';
import { orderDietMealsByTime, parseDietMealTime } from '../diet/dietMarking';
import { roundNutrient } from '../schemas/nutrition';
import { targetDayTypeFor } from '../targets/targetRules';
import { PERCENT_SCALE } from '../utils/percent.utils';
import {
  DIET_ADHERENCE_SLICES,
  DIET_FOLLOWED_SLICES,
  type DietAdherenceSlice,
  type SupplementDayState,
} from './progressConstants';
import type { LocalDateSpan } from './progressRules';

/** Parte de um todo em % (1 casa); null sem todo. */
function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? roundNutrient((part / whole) * PERCENT_SCALE) : null;
}

// ─── Dieta do dia ────────────────────────────────────────────────────────────

export interface DietVersionMealLike {
  id: string;
  name: string;
  time?: string | null;
  dayTypeIds?: readonly string[] | null;
}

export interface DietVersionLike {
  activeFrom: string;
  /** Exclusivo: a versão vale em activeFrom ≤ dia < activeTo. */
  activeTo?: string | null;
  dayTypes: ReadonlyArray<{ id: string; weekdays?: readonly number[] | null }>;
  meals: readonly DietVersionMealLike[];
}

/**
 * A versão que vale no dia: a última que começou até ele, se ainda não tinha
 * terminado. A mesma regra de findDietPlanVersionFor (API), sobre a lista já
 * lida (os intervalos não se sobrepõem).
 */
export function dietVersionOn<V extends DietVersionLike>(versions: readonly V[], date: LocalDate): V | null {
  let candidate: V | null = null;
  for (const version of versions) {
    if (version.activeFrom <= date && (candidate === null || version.activeFrom > candidate.activeFrom)) candidate = version;
  }
  if (!candidate || (candidate.activeTo && candidate.activeTo <= date)) return null;
  return candidate;
}

export interface DietDayPlan {
  dayTypeId: string;
  /** Refeições da versão que valem no tipo de dia, na ordem da versão. */
  plannedMeals: DietVersionMealLike[];
  /** Todas as refeições da versão (para separar a marcação órfã). */
  versionMealIds: string[];
}

/** O que a dieta mandava comer no dia (tipo de dia: Pro pelo calendário; grátis, all_days). */
export function dietDayPlan(version: DietVersionLike, date: LocalDate, isPro: boolean): DietDayPlan {
  const dayTypeId = targetDayTypeFor(version, date, isPro);
  return {
    dayTypeId,
    plannedMeals: version.meals.filter(meal => mealAppliesToDayType(meal, dayTypeId)),
    versionMealIds: version.meals.map(meal => meal.id),
  };
}

// ─── Aderência ───────────────────────────────────────────────────────────────

export interface DietAdherenceMarkLike extends DietAdherenceLogLike {
  portionFraction?: number | null;
}

export interface DietAdherenceDayInput extends DietDayPlan {
  localDate: LocalDate;
  /** Registros do dia (de qualquer origem: a regra separa as marcações). */
  logs: readonly DietAdherenceMarkLike[];
}

export interface DietAdherenceClock {
  today: LocalDate;
  /** Minutos desde 00:00 de hoje, no fuso da conta. */
  nowMinutes: number;
}

export type DietAdherenceCounts = Record<DietAdherenceSlice, number> & { planned: number; followed: number };

export interface DietAdherenceMealSummary {
  mealId: string;
  /** Nome da versão mais recente em que a refeição aparece no período. */
  name: string;
  planned: number;
  followed: number;
  percent: number | null;
}

export interface DietAdherenceSummary extends DietAdherenceCounts {
  /** Dias do período com uma versão da dieta valendo. */
  daysWithDiet: number;
  /** (comi + em parte) ÷ planejadas, em %; null sem refeição planejada. */
  followedPercent: number | null;
  /** "Em parte" por porção (¼ ½ ¾), só as que aparecem. */
  partialByFraction: Array<{ fraction: number; count: number }>;
  byMeal: DietAdherenceMealSummary[];
  /** Marcações de refeição que não está na versão do dia (fora da conta). */
  orphanMarks: number;
  /** Marcações de refeição da versão, mas de outro tipo de dia (fora da conta). */
  offDayTypeMarks: number;
  /** Por dia com dieta: planejadas e seguidas (o relatório e o Diário podem usar). */
  days: Array<{ localDate: LocalDate; planned: number; followed: number }>;
}

const FOLLOWED: ReadonlySet<DietAdherenceSlice> = new Set(DIET_FOLLOWED_SLICES);

/** Fatia de uma marcação. "Comi" com porção menor que a inteira = em parte. */
export function dietAdherenceSliceOf(mark: Pick<DietAdherenceMarkLike, 'status' | 'portionFraction'>): DietAdherenceSlice {
  if (mark.status === 'skipped') return 'skipped';
  if (mark.status === 'deviated') return 'deviated';
  return typeof mark.portionFraction === 'number' && mark.portionFraction < 1 ? 'partial' : 'eaten';
}

function emptyCounts(): DietAdherenceCounts {
  const counts = { planned: 0, followed: 0 } as DietAdherenceCounts;
  for (const slice of DIET_ADHERENCE_SLICES) counts[slice] = 0;
  return counts;
}

/**
 * A marcação mais recente de cada refeição do dia (o índice único já deixa só
 * uma; aqui por garantia). CP-N4.4: exportada para o Mapa da dieta do relatório.
 */
export function dietMarksByMeal(logs: readonly DietAdherenceMarkLike[]): Map<string, DietAdherenceMarkLike> {
  const latest = new Map<string, DietAdherenceMarkLike>();
  const instant = (log: DietAdherenceMarkLike) => dietMarkInstant(log)?.getTime() ?? Number.NEGATIVE_INFINITY;
  for (const log of logs) {
    if (!isDietMealAdherenceMark(log)) continue;
    const id = log.dietMealId as string;
    const current = latest.get(id);
    if (!current || instant(log) >= instant(current)) latest.set(id, log);
  }
  return latest;
}

/** Hoje, refeição sem marcação: já passou do horário + a folga? (sem horário: não sabemos). CP-N4.4: exportada. */
export function isDietMealDueToday(meal: DietVersionMealLike, nowMinutes: number): boolean {
  const minutes = parseDietMealTime(meal.time);
  return minutes !== null && minutes + MEAL_ON_TIME_WINDOW_MINUTES <= nowMinutes;
}

export function dietAdherenceSummary(
  days: readonly DietAdherenceDayInput[],
  { today, nowMinutes }: DietAdherenceClock
): DietAdherenceSummary {
  const totals = emptyCounts();
  const partial = new Map<number, number>();
  const meals = new Map<string, { meal: DietVersionMealLike; planned: number; followed: number; order: number }>();
  const perDay: DietAdherenceSummary['days'] = [];
  let orphanMarks = 0;
  let offDayTypeMarks = 0;
  let daysWithDiet = 0;

  const ordered = [...days].filter(day => day.localDate <= today).sort((a, b) => a.localDate.localeCompare(b.localDate));
  for (const day of ordered) {
    daysWithDiet += 1;
    const marks = dietMarksByMeal(day.logs);
    const planned = new Set(day.plannedMeals.map(meal => meal.id));
    const inVersion = new Set(day.versionMealIds);
    for (const mealId of marks.keys()) {
      if (!inVersion.has(mealId)) orphanMarks += 1;
      else if (!planned.has(mealId)) offDayTypeMarks += 1;
    }

    const dayCounts = { planned: 0, followed: 0 };
    day.plannedMeals.forEach((meal, index) => {
      const mark = marks.get(meal.id);
      if (!mark && day.localDate === today && !isDietMealDueToday(meal, nowMinutes)) return;
      const slice: DietAdherenceSlice = mark ? dietAdherenceSliceOf(mark) : 'unmarked';
      const followed = FOLLOWED.has(slice) ? 1 : 0;
      totals[slice] += 1;
      totals.planned += 1;
      totals.followed += followed;
      dayCounts.planned += 1;
      dayCounts.followed += followed;
      if (slice === 'partial' && typeof mark?.portionFraction === 'number') {
        partial.set(mark.portionFraction, (partial.get(mark.portionFraction) ?? 0) + 1);
      }
      // O nome e a posição da versão mais recente (os dias vêm em ordem).
      const entry = meals.get(meal.id);
      meals.set(meal.id, {
        meal,
        planned: (entry?.planned ?? 0) + 1,
        followed: (entry?.followed ?? 0) + followed,
        order: index,
      });
    });
    perDay.push({ localDate: day.localDate, ...dayCounts });
  }

  const byMeal = orderDietMealsByTime(
    [...meals.values()].sort((a, b) => a.order - b.order).map(entry => ({ ...entry, time: entry.meal.time }))
  ).map(({ meal, planned, followed }) => ({ mealId: meal.id, name: meal.name, planned, followed, percent: percentOf(followed, planned) }));

  return {
    ...totals,
    daysWithDiet,
    followedPercent: percentOf(totals.followed, totals.planned),
    partialByFraction: [...partial]
      .sort(([a], [b]) => a - b)
      .map(([fraction, count]) => ({ fraction, count })),
    byMeal,
    orphanMarks,
    offDayTypeMarks,
    days: perDay,
  };
}

// ─── Blends ──────────────────────────────────────────────────────────────────

const BLEND_SOURCE: FoodLogSource = 'blend';

/**
 * Parte das calorias do período que veio de blends, em %. null sem nenhuma
 * caloria de blend (o bloco não aparece) ou sem caloria nenhuma.
 */
export function blendCaloriesShare(caloriesBySource: Readonly<Partial<Record<FoodLogSource | string, number>>>): number | null {
  const total = Object.values(caloriesBySource).reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const blend = caloriesBySource[BLEND_SOURCE] ?? 0;
  return blend > 0 ? percentOf(blend, total) : null;
}

/** Status de registro que soma calorias ("Pulei" não soma — a regra do histórico). */
export function countsTowardCalories(status: string): boolean {
  return status !== 'skipped' && (FOOD_LOG_STATUSES as readonly string[]).includes(status);
}

// ─── Água ────────────────────────────────────────────────────────────────────

/** Meta de água batida: meta 0 nunca conta (a regra do Diário, do XP e do relatório). */
export function hydrationGoalHit(totalMl: number, targetMl: number): boolean {
  return targetMl > 0 && totalMl >= targetMl;
}

export interface HydrationDayInput {
  localDate: LocalDate;
  totalMl: number;
  targetMl: number;
}

export interface HydrationSeries {
  days: Array<HydrationDayInput & { hit: boolean }>;
  /** Média dos dias terminados com água; null sem nenhum. */
  averageMl: number | null;
  /** Dias (hoje inclusive) com a meta batida. */
  goalDays: number;
  /** Altura da linha da meta: a meta, ou a média das metas quando ela variou. */
  targetLineMl: number | null;
  targetVaries: boolean;
}

export function hydrationSeries(days: readonly HydrationDayInput[], today: LocalDate): HydrationSeries {
  const series = days.map(day => ({ ...day, hit: hydrationGoalHit(day.totalMl, day.targetMl) }));
  const finished = series.filter(day => day.totalMl > 0 && day.localDate !== today);
  const targets = series.map(day => day.targetMl).filter(target => target > 0);
  const average = (values: readonly number[]) =>
    values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  return {
    days: series,
    averageMl: average(finished.map(day => day.totalMl)),
    goalDays: series.filter(day => day.hit).length,
    targetLineMl: average(targets),
    targetVaries: new Set(targets).size > 1,
  };
}

// ─── Suplementos ─────────────────────────────────────────────────────────────

export interface SupplementStackPeriod {
  supplementId: string;
  name: string;
  /** Primeiro dia no stack; null = antes de qualquer dia que importa. */
  from: LocalDate | null;
  /** Primeiro dia FORA (exclusivo); null = continua no stack. */
  to: LocalDate | null;
}

export interface SupplementDoseLog {
  supplementId: string;
  logDate: LocalDate;
  consumedCount: number;
  /** Doses do dia que valiam no registro (o snapshot; sem ele, a atual). */
  targetCount: number;
  /** Nome gravado no registro (suplemento que saiu sem período guardado). */
  name?: string;
}

export interface SupplementSeriesInput {
  /** Na ordem de exibição: o stack atual primeiro, depois os que saíram. */
  periods: readonly SupplementStackPeriod[];
  /** Registros de `streakFrom` (ou span.from) até span.to. */
  logs: readonly SupplementDoseLog[];
  span: LocalDateSpan;
  today: LocalDate;
  /** Até onde a sequência olha para trás (≤ span.from). */
  streakFrom?: LocalDate;
}

export interface SupplementSeries {
  supplementId: string;
  name: string;
  /** Entrou no stack DENTRO do período (o texto "desde"); null = já estava. */
  since: LocalDate | null;
  /** Um estado por dia de span.from a span.to. */
  days: SupplementDayState[];
  /** Dias com todas as doses. */
  taken: number;
  /** Dias com parte das doses (meio ponto; não contam como tomado). */
  partial: number;
  /** Dias que contam: no stack, sem hoje enquanto não marcado. */
  eligible: number;
  /** Dias seguidos com todas as doses, até hoje (hoje ainda sem marcar não quebra). */
  currentStreak: number;
}

const NOT_COUNTED: ReadonlySet<SupplementDayState> = new Set(['notInStack', 'pending']);

export function supplementDaySeries({ periods, logs, span, today, streakFrom }: SupplementSeriesInput): SupplementSeries[] {
  const order: string[] = [];
  const names = new Map<string, string>();
  const periodsById = new Map<string, SupplementStackPeriod[]>();
  for (const period of periods) {
    if (!periodsById.has(period.supplementId)) order.push(period.supplementId);
    names.set(period.supplementId, names.get(period.supplementId) ?? period.name);
    periodsById.set(period.supplementId, [...(periodsById.get(period.supplementId) ?? []), period]);
  }
  const logsById = new Map<string, Map<LocalDate, SupplementDoseLog>>();
  for (const log of logs) {
    if (!names.has(log.supplementId)) {
      order.push(log.supplementId);
      names.set(log.supplementId, log.name ?? '');
    }
    const byDay = logsById.get(log.supplementId) ?? new Map<LocalDate, SupplementDoseLog>();
    byDay.set(log.logDate, log);
    logsById.set(log.supplementId, byDay);
  }

  const lookback = streakFrom && streakFrom < span.from ? streakFrom : span.from;
  const spanDays = localDateRange(span.from, span.to);

  return order.flatMap(supplementId => {
    const ranges = periodsById.get(supplementId) ?? [];
    const dayLogs = logsById.get(supplementId) ?? new Map<LocalDate, SupplementDoseLog>();
    const inStack = (date: LocalDate) =>
      ranges.some(range => (range.from === null || range.from <= date) && (range.to === null || date < range.to));
    const stateOn = (date: LocalDate): SupplementDayState => {
      const log = dayLogs.get(date);
      if (log && log.consumedCount > 0) return log.consumedCount >= log.targetCount ? 'taken' : 'partial';
      if (date > today || !inStack(date)) return 'notInStack';
      return date === today ? 'pending' : 'missed';
    };

    const states = spanDays.map(stateOn);
    if (states.every(state => state === 'notInStack')) return [];

    let currentStreak = 0;
    let date = today;
    if (stateOn(date) !== 'taken') date = addDays(date, -1);
    while (date >= lookback && stateOn(date) === 'taken') {
      currentStreak += 1;
      date = addDays(date, -1);
    }

    const starts = ranges
      .filter(range => range.from !== null && range.from <= span.to && (range.to === null || range.to > span.from))
      .map(range => range.from as LocalDate);
    const firstStart = starts.length === 0 ? null : starts.reduce((a, b) => (a < b ? a : b));
    return [
      {
        supplementId,
        name: names.get(supplementId) ?? '',
        since: firstStart !== null && firstStart > span.from ? firstStart : null,
        days: states,
        taken: states.filter(state => state === 'taken').length,
        partial: states.filter(state => state === 'partial').length,
        eligible: states.filter(state => !NOT_COUNTED.has(state)).length,
        currentStreak,
      },
    ];
  });
}
