// CP-N4.1 — Do histórico da API para o que a tela desenha. Puro: sem React,
// sem cor, sem texto. As regras (faixa, nível, janelas) são do shared.

import {
  DAYS_PER_WEEK,
  DAY_LEVEL,
  SEQUENTIAL_STEPS,
  addDays,
  calorieBandFor,
  calorieBandStatus,
  completenessLevel,
  diffDays,
  sequentialStep,
  type CalorieBandStatus,
  type CompletenessLevel,
  type LocalDate,
  type LocalDateSpan,
  type NutritionHistoryDay,
  type NutritionHistoryResponse,
  BLEND_PORTION_FRACTIONS,
  DIET_ADHERENCE_SLICES,
  PERCENT_SCALE,
  hydrationSeries,
  type DietAdherenceSlice,
  type DietAdherenceSummaryResponse,
} from '@blendi/shared';

import type { CapsuleDay } from '../../components/charts/CapsuleColumns';
import type { DailyBar } from '../../components/charts/DailyBarsWithBand';
import type { DotCell } from '../../components/charts/DotCalendar';

const isLogged = (day: NutritionHistoryDay) => day.logCount > 0;

function averageOf(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** API anterior ao CP-N4.1 não manda o nível: a mesma regra, com o que ela já manda. */
export function levelOfDay(day: NutritionHistoryDay): CompletenessLevel {
  return (
    day.completenessLevel ??
    completenessLevel({
      foodLogCount: day.logCount,
      hydrationMl: day.hydrationTotalMl,
      supplementsTaken: day.supplementsTaken,
      calorieGoalHit: day.calorieGoal.hit,
      protein: day.totals.protein,
      proteinTarget: day.targets.protein,
      hydrationTargetMl: day.targets.hydrationMl,
    })
  );
}

// ─── Resumo ──────────────────────────────────────────────────────────────────

export interface ProgressSummary {
  totalDays: number;
  loggedDays: number;
  goalHitDays: number;
  /** Por dia registrado e já terminado (hoje fica fora); null sem nenhum. */
  averageCalories: number | null;
  /** Meta média dos MESMOS dias (os registrados, com meta). */
  averageTarget: number | null;
  /** Média ÷ meta média. */
  targetRatio: number | null;
  status: CalorieBandStatus | null;
  completeDays: number;
  /** Algum dia do período seguiu uma dieta. */
  hasDiet: boolean;
  /** Só hoje tem registro: a média espera o dia terminar. */
  onlyToday: boolean;
}

/**
 * Hoje, ainda em andamento, fica FORA da média e do "% da meta" (puxaria o
 * número para baixo durante o dia; a mesma regra do horário médio da última
 * refeição). Os gráficos e as contagens continuam com hoje.
 */
export function summarizeProgress(days: readonly NutritionHistoryDay[], today: LocalDate): ProgressSummary {
  const logged = days.filter(isLogged);
  const finished = logged.filter(day => day.localDate !== today);
  const withTarget = finished.filter(day => day.targets.calories > 0);
  const averageTarget = averageOf(withTarget.map(day => day.targets.calories));
  // A comparação usa os mesmos dias dos dois lados.
  const comparable = averageOf(withTarget.map(day => day.totals.calories));
  return {
    totalDays: days.length,
    loggedDays: logged.length,
    goalHitDays: days.filter(day => day.calorieGoal.hit).length,
    averageCalories: averageOf(finished.map(day => day.totals.calories)),
    averageTarget,
    targetRatio: averageTarget !== null && comparable !== null ? comparable / averageTarget : null,
    status: averageTarget !== null && comparable !== null ? calorieBandStatus(comparable, averageTarget) : null,
    completeDays: days.filter(day => levelOfDay(day) === DAY_LEVEL.complete).length,
    hasDiet: days.some(day => day.targets.source === 'diet_plan'),
    onlyToday: logged.length > 0 && finished.length === 0,
  };
}

// ─── Calorias ────────────────────────────────────────────────────────────────

export function calorieBars(days: readonly NutritionHistoryDay[]): DailyBar[] {
  return days.map(day => ({
    key: day.localDate,
    value: isLogged(day) ? day.totals.calories : null,
    band: calorieBandFor(day.targets.calories),
    status: isLogged(day) ? calorieBandStatus(day.totals.calories, day.targets.calories) : null,
  }));
}

/** O último dia com registro (o balão já aberto ao entrar); sem nenhum, null. */
export function lastLoggedIndex(days: readonly NutritionHistoryDay[]): number | null {
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const day = days[index];
    if (day && isLogged(day)) return index;
  }
  return null;
}

// ─── Macros ──────────────────────────────────────────────────────────────────

export const PROGRESS_MACROS = ['protein', 'carbs', 'fat'] as const;
export type ProgressMacro = (typeof PROGRESS_MACROS)[number];

export interface MacroProgress {
  macro: ProgressMacro;
  average: number | null;
  averageTarget: number | null;
  /** Média ÷ meta média; null sem registro ou sem meta. */
  ratio: number | null;
  /** Passo da escala de cada dia; null = sem registro ou sem meta. */
  steps: Array<number | null>;
}

export function macroProgress(days: readonly NutritionHistoryDay[]): MacroProgress[] {
  return PROGRESS_MACROS.map(macro => {
    const usable = days.filter(day => isLogged(day) && day.targets[macro] > 0);
    const average = averageOf(usable.map(day => day.totals[macro]));
    const averageTarget = averageOf(usable.map(day => day.targets[macro]));
    return {
      macro,
      average,
      averageTarget,
      ratio: average !== null && averageTarget !== null ? average / averageTarget : null,
      steps: days.map(day =>
        isLogged(day) && day.targets[macro] > 0
          ? sequentialStep(day.totals[macro] / day.targets[macro], SEQUENTIAL_STEPS)
          : null,
      ),
    };
  });
}

// ─── Constância ──────────────────────────────────────────────────────────────

export interface ConstancyCalendar {
  /** cells[semana][dia da semana, segunda = 0]. */
  cells: DotCell[][];
  /** Semanas da esquerda inteiramente fora do plano. */
  lockedWeeks: number;
  /** Segunda-feira da primeira coluna. */
  from: LocalDate;
  today: LocalDate;
}

export function constancyCalendar(
  history: Pick<NutritionHistoryResponse, 'days' | 'lockedBefore'>,
  { from, to }: LocalDateSpan,
): ConstancyCalendar {
  const levels = new Map(history.days.map(day => [day.localDate, levelOfDay(day)]));
  const weeks = Math.ceil((diffDays(from, to) + 1) / DAYS_PER_WEEK);
  const { lockedBefore } = history;
  const cells = Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: DAYS_PER_WEEK }, (_day, weekday): DotCell => {
      const date = addDays(from, week * DAYS_PER_WEEK + weekday);
      if (date > to) return 'future';
      if (lockedBefore !== undefined && date < lockedBefore) return 'locked';
      return levels.get(date) ?? 0;
    }),
  );
  const firstOpen = cells.findIndex(week => week.some(cell => cell !== 'locked'));
  return { cells, lockedWeeks: firstOpen === -1 ? weeks : firstOpen, from, today: to };
}

export function constancyDate(calendar: ConstancyCalendar, week: number, weekday: number): LocalDate {
  return addDays(calendar.from, week * DAYS_PER_WEEK + weekday);
}

/** Espaço mínimo (em semanas) para o mês da 1ª coluna caber antes do seguinte. */
const FIRST_MONTH_ROOM = 2;

/**
 * Semanas que ganham o nome do mês embaixo, com um dia desse mês: as que têm o
 * dia 1º (só se ele já chegou) e a primeira coluna, quando há espaço.
 */
export function monthStarts(calendar: ConstancyCalendar): Array<{ week: number; date: LocalDate }> {
  const monthOf = (date: LocalDate) => date.slice(0, date.lastIndexOf('-'));
  const starts = calendar.cells
    .map((_, week) => ({ week, date: constancyDate(calendar, week, DAYS_PER_WEEK - 1) }))
    .filter(({ date }) => monthOf(date) !== monthOf(addDays(date, -DAYS_PER_WEEK)) && monthOf(date) <= monthOf(calendar.today));
  const [first] = starts;
  return first && first.week < FIRST_MONTH_ROOM ? starts : [{ week: 0, date: calendar.from }, ...starts];
}

// ─── CP-N4.2 — Minha dieta ───────────────────────────────────────────────────

/**
 * O 3º número do Resumo: % da dieta seguida quando houve refeição planejada no
 * período; senão, dias completos. API anterior ao CP-N4.2 (sem aderência) com
 * dieta valendo: o traço de antes.
 */
export type DietTile = { kind: 'followed'; ratio: number } | { kind: 'pending' } | { kind: 'complete' };

export function dietTileOf(adherence: DietAdherenceSummaryResponse | undefined, hasDiet: boolean): DietTile {
  if (adherence && adherence.planned > 0 && adherence.followedPercent !== null) {
    return { kind: 'followed', ratio: adherence.followedPercent / PERCENT_SCALE };
  }
  return !adherence && hasDiet ? { kind: 'pending' } : { kind: 'complete' };
}

export interface DietSliceView {
  slice: DietAdherenceSlice;
  count: number;
  /** Parte das refeições planejadas (0–1). */
  share: number;
}

/** As fatias da rosca, na ordem do shared (as vazias ficam: a legenda mostra 0%). */
export function dietSlices(adherence: DietAdherenceSummaryResponse): DietSliceView[] {
  return DIET_ADHERENCE_SLICES.map(slice => ({
    slice,
    count: adherence[slice],
    share: adherence.planned > 0 ? adherence[slice] / adherence.planned : 0,
  }));
}

/** "Em parte" por porção (¼ ½ ¾): índice em BLEND_PORTION_FRACTIONS e quantas vezes. */
export function partialPortions(adherence: DietAdherenceSummaryResponse): Array<{ index: number; count: number }> {
  return adherence.partialByFraction
    .map(({ fraction, count }) => ({ index: BLEND_PORTION_FRACTIONS.findIndex(value => value === fraction), count }))
    .filter(item => item.index >= 0 && item.count > 0)
    .sort((a, b) => a.index - b.index);
}

// ─── CP-N4.2 — Água ──────────────────────────────────────────────────────────

export interface WaterView {
  days: Array<CapsuleDay & { localDate: LocalDate; targetMl: number }>;
  /** Média dos dias terminados com água; null sem nenhum. */
  averageMl: number | null;
  goalDays: number;
  /** A linha tracejada: a meta, ou a média das metas quando mudou. */
  targetLineMl: number | null;
  targetVaries: boolean;
  hasWater: boolean;
}

export function waterView(days: readonly NutritionHistoryDay[], today: LocalDate): WaterView {
  const series = hydrationSeries(
    days.map(day => ({ localDate: day.localDate, totalMl: day.hydrationTotalMl, targetMl: day.targets.hydrationMl })),
    today,
  );
  return {
    days: series.days.map(day => ({ key: day.localDate, localDate: day.localDate, value: day.totalMl, hit: day.hit, targetMl: day.targetMl })),
    averageMl: series.averageMl,
    goalDays: series.goalDays,
    targetLineMl: series.targetLineMl,
    targetVaries: series.targetVaries,
    hasWater: series.days.some(day => day.totalMl > 0),
  };
}
