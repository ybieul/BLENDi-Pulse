// CP-N4.4 — Regras puras do relatório semanal (API e app): frase da capa,
// melhor dia, mapa da dieta e seções do grátis. Como em progressRules.ts,
// nada aqui lê o relógio: "hoje" entra por parâmetro. As regras de base
// (meta de calorias com piso, nível do dia, aderência, água) são as do
// Progresso; aqui só se combinam.

import { localDateWeekday, type LocalDate } from '../dates';
import { orderDietMealsByTime } from '../diet/dietMarking';
import { DAY_LEVEL, type CompletenessLevel } from '../progress/progressConstants';
import {
  dietAdherenceSliceOf,
  dietMarksByMeal,
  hydrationGoalHit,
  type DietAdherenceClock,
  type DietAdherenceMarkLike,
  type DietDayPlan,
  type DietVersionMealLike,
} from '../progress/progressSeries';
import {
  WEEKEND_WEEKDAYS,
  WEEKLY_HEADLINE_FREE_SKIPPED,
  WEEKLY_HEADLINE_KEYS,
  WEEKLY_HEADLINE_THRESHOLDS,
  WEEKLY_REPORT_FREE_SECTIONS,
  WEEKLY_REPORT_SECTIONS,
  WEEKLY_COMPARISON_STORED_DECIMALS,
  type BestDayGoal,
  type DietMapCellStatus,
  type WeeklyHeadlineKey,
  type WeeklyComparisonMetric,
  type WeeklyReportSection,
} from './weeklyReportConstants';
import { PERCENT_SCALE } from '../utils/percent.utils';
import type { WeeklyHeadlineParams } from './weeklyHeadlines';

// ─── O dia do relatório ──────────────────────────────────────────────────────

export interface WeeklyReportDayFacts {
  localDate: LocalDate;
  /** Registros de comida que somam ("Pulei" não conta). */
  logCount: number;
  protein: number;
  proteinTarget: number;
  hydrationMl: number;
  hydrationTargetMl: number;
  /** calorieGoalFor(...).hit: com o objetivo do dia e o piso (abaixo do piso nunca conta). */
  calorieGoalHit: boolean;
  completenessLevel: CompletenessLevel;
  /** Só nos dias com dieta valendo. */
  diet: { planned: number; followed: number } | null;
}

function proteinHit(day: WeeklyReportDayFacts): boolean {
  return day.proteinTarget > 0 && day.protein >= day.proteinTarget;
}

function dietFollowedAll(day: WeeklyReportDayFacts): boolean {
  return day.diet !== null && day.diet.planned > 0 && day.diet.followed >= day.diet.planned;
}

/** As metas batidas no dia, na ordem de BEST_DAY_GOALS. */
export function goalsHitOn(day: WeeklyReportDayFacts): BestDayGoal[] {
  const hits: Record<BestDayGoal, boolean> = {
    diet: dietFollowedAll(day),
    calories: day.calorieGoalHit,
    protein: proteinHit(day),
    water: hydrationGoalHit(day.hydrationMl, day.hydrationTargetMl),
  };
  return (Object.keys(hits) as BestDayGoal[]).filter(goal => hits[goal]);
}

// ─── Melhor dia (decisão 2) ──────────────────────────────────────────────────

/** O motivo, em itens: o app monta o texto. Só as metas batidas aparecem. */
export interface WeeklyBestDayReason {
  meals?: { followed: number; planned: number };
  calorieInRange?: true;
  proteinG?: number;
  waterMl?: number;
}

export interface WeeklyBestDay {
  localDate: LocalDate;
  goalsHit: number;
  reason: WeeklyBestDayReason;
}

function dietShare(day: WeeklyReportDayFacts): number {
  return day.diet && day.diet.planned > 0 ? day.diet.followed / day.diet.planned : 0;
}

/**
 * O dia com mais metas batidas (dieta inteira seguida, calorias na faixa,
 * proteína ≥ meta, água ≥ meta). Desempate: % da dieta do dia, depois a
 * proteína, depois o mais cedo. Nenhum dia com meta batida: null (a seção some).
 */
export function weeklyBestDay(days: readonly WeeklyReportDayFacts[]): WeeklyBestDay | null {
  let best: { day: WeeklyReportDayFacts; goals: BestDayGoal[] } | null = null;
  for (const day of days) {
    const goals = goalsHitOn(day);
    if (goals.length === 0) continue;
    if (
      best === null ||
      goals.length > best.goals.length ||
      (goals.length === best.goals.length &&
        (dietShare(day) > dietShare(best.day) ||
          (dietShare(day) === dietShare(best.day) && day.protein > best.day.protein)))
    ) {
      best = { day, goals };
    }
  }
  if (best === null) return null;
  const { day, goals } = best;
  const reason: WeeklyBestDayReason = {};
  for (const goal of goals) {
    if (goal === 'diet' && day.diet) reason.meals = { followed: day.diet.followed, planned: day.diet.planned };
    if (goal === 'calories') reason.calorieInRange = true;
    if (goal === 'protein') reason.proteinG = Math.round(day.protein);
    if (goal === 'water') reason.waterMl = Math.round(day.hydrationMl);
  }
  return { localDate: day.localDate, goalsHit: goals.length, reason };
}

// ─── Frase da capa (decisão 1) ───────────────────────────────────────────────

export interface WeeklyHeadlineInput {
  days: readonly WeeklyReportDayFacts[];
  /** % da dieta seguida na semana; null sem refeição planejada. */
  dietFollowedPercent: number | null;
  /** Suplementos na semana (somados): null sem stack. */
  supplements: { taken: number; eligible: number } | null;
  /** Regras que não valem (o grátis pula as de seção bloqueada). */
  skip?: readonly WeeklyHeadlineKey[];
}

export interface WeeklyHeadline {
  key: WeeklyHeadlineKey;
  params: WeeklyHeadlineParams;
}

function isWeekend(date: LocalDate): boolean {
  return (WEEKEND_WEEKDAYS as readonly number[]).includes(localDateWeekday(date));
}

function ratioOf(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

/**
 * A frase pelo que mais se destacou: a PRIMEIRA regra de WEEKLY_HEADLINE_KEYS
 * que casa. Os limiares estão em WEEKLY_HEADLINE_THRESHOLDS. Nenhuma regra
 * comemora calorias baixas: "na faixa" e "dia completo" já exigem o piso.
 */
export function weeklyHeadline({ days, dietFollowedPercent, supplements, skip = [] }: WeeklyHeadlineInput): WeeklyHeadline {
  const limits = WEEKLY_HEADLINE_THRESHOLDS;
  const total = days.length;
  const logged = days.filter(day => day.logCount > 0);
  const active = days.filter(day => day.completenessLevel > DAY_LEVEL.empty).length;
  const completeDays = days.filter(day => day.completenessLevel === DAY_LEVEL.complete).length;
  const proteinDays = days.filter(proteinHit).length;
  const waterDays = days.filter(day => hydrationGoalHit(day.hydrationMl, day.hydrationTargetMl)).length;
  const calorieDays = days.filter(day => day.calorieGoalHit).length;
  const weekend = days.filter(day => isWeekend(day.localDate));
  const weekendMissing = weekend.length > 0 && weekend.every(day => day.logCount === 0);
  const weekdaysLogged = logged.filter(day => !isWeekend(day.localDate)).length;
  const withTarget = logged.filter(day => day.proteinTarget > 0);
  const proteinRatio = ratioOf(
    withTarget.reduce((sum, day) => sum + day.protein, 0),
    withTarget.reduce((sum, day) => sum + day.proteinTarget, 0)
  );
  const supplementRatio = supplements ? ratioOf(supplements.taken, supplements.eligible) : null;
  const steady = logged.length >= limits.steadyLoggedDays;

  const matches: Record<WeeklyHeadlineKey, WeeklyHeadlineParams | null> = {
    noLogs: active === 0 ? {} : null,
    roundWeek: completeDays >= limits.roundWeekCompleteDays ? { days: completeDays } : null,
    dietStrong:
      dietFollowedPercent !== null && dietFollowedPercent >= limits.dietStrongPercent
        ? { percent: Math.round(dietFollowedPercent) }
        : null,
    steadyProteinClose:
      steady && proteinRatio !== null && proteinRatio >= limits.proteinCloseRatio && proteinRatio < 1 ? {} : null,
    steadyProteinHit: steady && proteinDays >= limits.proteinHitDays ? {} : null,
    waterWeekendMissing: waterDays >= limits.waterGoalDays && weekendMissing ? {} : null,
    waterStrong: waterDays >= limits.waterGoalDays ? { days: waterDays, total } : null,
    weekendMissing: weekdaysLogged >= limits.weekdaysLogged && weekendMissing ? {} : null,
    steady: steady ? { days: logged.length, total } : null,
    supplementsStrong: supplementRatio !== null && supplementRatio >= limits.supplementsRatio ? {} : null,
    caloriesInRange: calorieDays >= limits.calorieGoalDays ? { days: calorieDays } : null,
    started: { days: active, total },
  };
  for (const key of WEEKLY_HEADLINE_KEYS) {
    if (skip.includes(key)) continue;
    const params = matches[key];
    if (params) return { key, params };
  }
  return { key: 'started', params: { days: active, total } };
}

/**
 * A frase do GRÁTIS: a mesma conta, pulando as regras de seção bloqueada
 * (WEEKLY_HEADLINE_FREE_SKIPPED). Guardada junto com a do Pro, para a rota
 * escolher pelo plano de quem LÊ (virar Pro ou vencer não pede regerar).
 */
export function weeklyFreeHeadline(input: Omit<WeeklyHeadlineInput, 'skip'>): WeeklyHeadline {
  return weeklyHeadline({ ...input, skip: WEEKLY_HEADLINE_FREE_SKIPPED });
}

// ─── Mapa da dieta ───────────────────────────────────────────────────────────

export interface WeeklyDietMapDayInput {
  localDate: LocalDate;
  /** null = nenhuma versão da dieta valia no dia. */
  plan: DietDayPlan | null;
  logs: readonly DietAdherenceMarkLike[];
}

export interface WeeklyDietMapCell {
  status: DietMapCellStatus;
  /** Só em "em parte": a porção (¼ ½ ¾). */
  fraction?: number;
}

export interface WeeklyDietMapMeal {
  id: string;
  name: string;
  time: string | null;
}

export interface WeeklyDietMap {
  /** As refeições planejadas em algum dia da semana, pelo horário. */
  meals: WeeklyDietMapMeal[];
  /** cells[refeição][dia], na ordem de `meals` e dos dias. */
  cells: WeeklyDietMapCell[][];
}

/**
 * Refeição × dia. Linhas: toda refeição planejada em algum dia da semana
 * (versão e tipo de dia de CADA dia), com o nome e o horário da versão mais
 * recente, pelo horário (orderDietMealsByTime). Sem nenhuma refeição
 * planejada na semana: null (a seção some).
 *
 * Hoje (só quando o relatório ainda cobre o dia): refeição sem marcação cujo
 * horário ainda não passou fica "sem marcar" no desenho, mas fora do % (a
 * mesma regra de dietAdherenceSummary).
 */
export function weeklyDietMap(days: readonly WeeklyDietMapDayInput[], clock: DietAdherenceClock): WeeklyDietMap | null {
  const ordered = [...days].sort((a, b) => a.localDate.localeCompare(b.localDate));
  const meals = new Map<string, { meal: DietVersionMealLike; order: number }>();
  for (const day of ordered) {
    day.plan?.plannedMeals.forEach((meal, order) => meals.set(meal.id, { meal, order }));
  }
  if (meals.size === 0) return null;

  const rows = orderDietMealsByTime(
    [...meals.values()].sort((a, b) => a.order - b.order).map(entry => ({ ...entry.meal, time: entry.meal.time ?? null }))
  );
  const cellsByDay = ordered.map(day => {
    const marks = dietMarksByMeal(day.logs);
    const planned = new Set(day.plan?.plannedMeals.map(meal => meal.id) ?? []);
    return (meal: DietVersionMealLike): WeeklyDietMapCell => {
      if (!day.plan || day.localDate > clock.today) return { status: 'noDiet' };
      if (!planned.has(meal.id)) return { status: 'notPlanned' };
      const mark = marks.get(meal.id);
      if (!mark) return { status: 'unmarked' };
      const slice = dietAdherenceSliceOf(mark);
      return slice === 'partial' && typeof mark.portionFraction === 'number'
        ? { status: 'partial', fraction: mark.portionFraction }
        : { status: slice };
    };
  });

  return {
    meals: rows.map(meal => ({ id: meal.id, name: meal.name, time: meal.time ?? null })),
    cells: rows.map(meal => cellsByDay.map(cellOf => cellOf(meal))),
  };
}

// ─── Grátis (decisão 4) ──────────────────────────────────────────────────────

/** As seções que a conta NÃO vê (o servidor não manda os dados delas). */
export function weeklyReportLockedSections(isPro: boolean): WeeklyReportSection[] {
  if (isPro) return [];
  const free = new Set<WeeklyReportSection>(WEEKLY_REPORT_FREE_SECTIONS);
  return WEEKLY_REPORT_SECTIONS.filter(section => !free.has(section));
}

// ─── CP-N4.5 — Comparação com a semana anterior (decisão 1) ─────────────────

/** Os 4 números da capa (o que a comparação lê de cada semana). */
export interface WeeklyCoverNumbers {
  avgCalories: number | null;
  dietFollowedPercent: number | null;
  avgProtein: number | null;
  xpEarned: number;
}

/**
 * A comparação da capa. null = sem comparação para aquele número (semana
 * sem o dado, ou anterior sem base: de 0 para algo não tem %).
 */
export interface WeeklyCoverComparison {
  /** % sobre a média de kcal por dia registrado da semana anterior. */
  avgCaloriesDeltaPercent: number | null;
  /** Diferença em PONTOS percentuais da % da dieta seguida. */
  dietFollowedDeltaPoints: number | null;
  /** % sobre a média de proteína por dia registrado da semana anterior. */
  avgProteinDeltaPercent: number | null;
  /** % sobre o XP da semana anterior. */
  xpEarnedDeltaPercent: number | null;
}

function roundStored(value: number): number {
  return Number(value.toFixed(WEEKLY_COMPARISON_STORED_DECIMALS));
}

/** % de mudança; anterior 0 → 0 se a atual também é 0, senão sem base (null). */
function relativeDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  if (previous <= 0) return current <= 0 ? 0 : null;
  return roundStored(((current - previous) / previous) * PERCENT_SCALE);
}

function pointsDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return roundStored(current - previous);
}

/**
 * A comparação dos 4 números da capa com a semana anterior. Quem chama já
 * garantiu que as duas semanas são da MESMA versão do gerador.
 */
export function weeklyCoverComparison(current: WeeklyCoverNumbers, previous: WeeklyCoverNumbers): WeeklyCoverComparison {
  return {
    avgCaloriesDeltaPercent: relativeDelta(current.avgCalories, previous.avgCalories),
    dietFollowedDeltaPoints: pointsDelta(current.dietFollowedPercent, previous.dietFollowedPercent),
    avgProteinDeltaPercent: relativeDelta(current.avgProtein, previous.avgProtein),
    xpEarnedDeltaPercent: relativeDelta(current.xpEarned, previous.xpEarned),
  };
}

export type WeeklyComparisonDirection = 'up' | 'down' | 'equal';

/**
 * Como a tela mostra uma diferença: a direção e o número inteiro (sem sinal).
 * Arredondada para 0 = "igual" (uma diferença de 0,4% não é "subiu").
 */
export function weeklyComparisonTrend(delta: number): { direction: WeeklyComparisonDirection; magnitude: number } {
  const magnitude = Math.round(Math.abs(delta));
  if (magnitude === 0) return { direction: 'equal', magnitude: 0 };
  return { direction: delta > 0 ? 'up' : 'down', magnitude };
}

/** A diferença de um número da capa, pelo nome da métrica (null = sem comparação). */
export function weeklyComparisonDelta(comparison: WeeklyCoverComparison, metric: WeeklyComparisonMetric): number | null {
  switch (metric) {
    case 'calories':
      return comparison.avgCaloriesDeltaPercent;
    case 'diet':
      return comparison.dietFollowedDeltaPoints;
    case 'protein':
      return comparison.avgProteinDeltaPercent;
    case 'xp':
      return comparison.xpEarnedDeltaPercent;
  }
}
