// CP-N4.4 — O relatório semanal pronto para desenhar. Puro (sem React): o que
// cada seção mostra sai daqui, a partir da resposta da API. Nenhuma regra
// nova: frase, melhor dia e mapa já vêm decididos do servidor (shared).
import {
  DAYS_PER_WEEK,
  KCAL_PER_GRAM_CARBS,
  KCAL_PER_GRAM_FAT,
  KCAL_PER_GRAM_PROTEIN,
  PERCENT_SCALE,
  WEEKLY_HEADLINE_KEYS,
  WEEKLY_REPORT_FREE_SECTIONS,
  WEEKLY_REPORT_SECTIONS,
  addDays,
  isLocalDate,
  type LocalDate,
  type WeeklyReportBestDayResponse,
  type WeeklyReportDayResponse,
  type WeeklyReportResponse,
} from '@blendi/shared';

import type { StackedDay, StackedPart } from '../../components/charts/StackedMacroBars';

export type ReportSection = (typeof WEEKLY_REPORT_SECTIONS)[number];

const KNOWN_SECTIONS = new Set<string>(WEEKLY_REPORT_SECTIONS);
const FREE_SECTIONS = new Set<string>(WEEKLY_REPORT_FREE_SECTIONS);
const DATE_LENGTH = 'YYYY-MM-DD'.length;

/**
 * Seções bloqueadas: as que o servidor disse e, no grátis, tudo que não é do
 * resumo (vale também para um servidor antigo, que não manda a lista).
 */
export function lockedSectionsOf(report: Pick<WeeklyReportResponse, 'lockedSections'>, isPro: boolean): ReadonlySet<ReportSection> {
  const locked = new Set<ReportSection>();
  for (const section of report.lockedSections ?? []) if (KNOWN_SECTIONS.has(section)) locked.add(section as ReportSection);
  if (!isPro) for (const section of WEEKLY_REPORT_SECTIONS) if (!FREE_SECTIONS.has(section)) locked.add(section);
  return locked;
}

/** Os 7 dias da semana do relatório. */
export function weekDates(weekStart: LocalDate): LocalDate[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => addDays(weekStart, index));
}

export function reportWeekStart(report: Pick<WeeklyReportResponse, 'weekStartDate'>): LocalDate | null {
  const date = report.weekStartDate.slice(0, DATE_LENGTH);
  return isLocalDate(date) ? date : null;
}

/** Semana anterior e seguinte na lista (crescente) de semanas com relatório. */
export function weekNeighbors(dates: readonly string[], current: string | null): { older: string | null; newer: string | null } {
  const index = current === null ? -1 : dates.indexOf(current);
  if (index < 0) return { older: null, newer: null };
  return { older: dates[index - 1] ?? null, newer: dates[index + 1] ?? null };
}

/**
 * Gesto de deslizar: para a direita = semana anterior (virar a página para
 * trás), para a esquerda = a seguinte; curto ou mais vertical que horizontal
 * = nada (o rolar continua livre).
 */
export function swipeDirection(
  dx: number,
  dy: number,
  { distance, dominance }: { distance: number; dominance: number },
): 'older' | 'newer' | null {
  if (Math.abs(dx) < distance || Math.abs(dx) <= Math.abs(dy) * dominance) return null;
  return dx > 0 ? 'older' : 'newer';
}

// ─── Capa ────────────────────────────────────────────────────────────────────

export interface CoverModel {
  headline: { key: string; params: Record<string, number> } | null;
  loggedDays: number;
  /** Um por dia (registrado?); null = relatório antigo, sem os dias. */
  segments: boolean[] | null;
  avgCalories: number | null;
  avgProtein: number | null;
  /** 2º número: % da dieta seguida, ou dias completos sem dieta. */
  diet: { kind: 'followed'; percent: number } | { kind: 'complete'; days: number } | null;
  xpEarned: number;
}

export function coverOf(report: WeeklyReportResponse): CoverModel {
  const { data } = report;
  const days = data.days ?? null;
  const cover = data.cover;
  if (cover) {
    return {
      headline: cover.headline,
      loggedDays: cover.loggedDays,
      segments: days ? days.map(day => day.logged) : null,
      avgCalories: cover.avgCalories,
      avgProtein: cover.avgProtein,
      diet:
        cover.dietFollowedPercent !== null
          ? { kind: 'followed', percent: cover.dietFollowedPercent }
          : { kind: 'complete', days: cover.completeDays },
      xpEarned: cover.xpEarned,
    };
  }
  // Relatório antigo (fora da janela de regerar): só o que ele tem.
  const loggedDays = data.nutrition.loggedDays ?? data.gamification.activeDaysInWeek ?? 0;
  return {
    headline: null,
    loggedDays,
    segments: null,
    avgCalories: data.nutrition.avgCalories ?? null,
    avgProtein: loggedDays > 0 ? data.nutrition.avgProteinPerDay : null,
    diet: null,
    xpEarned: data.gamification.xpEarned,
  };
}

// ─── Nutrição por dia ────────────────────────────────────────────────────────

/**
 * As partes da barra de um dia. A altura total é a kcal REGISTRADA (o que a
 * pessoa vê no balão); proteína, carboidrato e gordura dividem a barra pelas
 * kcal deles, limitados ao total, e o que sobra é "sem macros" (registro
 * rápido só com calorias, permitido desde o N2.2). Macros que somam mais que o
 * total (rótulo arredondado) são encolhidos na mesma proporção para caber.
 * Dia com macros e sem kcal registrada: o total é a soma dos macros.
 */
export function stackedPartsOf(day: Pick<WeeklyReportDayResponse, 'calories' | 'protein' | 'carbs' | 'fat'>): Record<StackedPart, number> {
  const macros = {
    protein: Math.max(0, day.protein) * KCAL_PER_GRAM_PROTEIN,
    carbs: Math.max(0, day.carbs) * KCAL_PER_GRAM_CARBS,
    fat: Math.max(0, day.fat) * KCAL_PER_GRAM_FAT,
  };
  const macroTotal = macros.protein + macros.carbs + macros.fat;
  const total = day.calories > 0 ? day.calories : macroTotal;
  const fit = macroTotal > total && macroTotal > 0 ? total / macroTotal : 1;
  const protein = macros.protein * fit;
  const carbs = macros.carbs * fit;
  const fat = macros.fat * fit;
  return { protein, carbs, fat, noMacros: Math.max(0, total - protein - carbs - fat) };
}

export function stackedDaysOf(days: readonly WeeklyReportDayResponse[]): StackedDay[] {
  return days.map(day => ({
    key: day.localDate,
    kcal: day.logged ? stackedPartsOf(day) : null,
    target: day.targets.calories > 0 ? day.targets.calories : null,
  }));
}

/** O último dia registrado (balão aberto ao entrar); null = semana vazia. */
export function lastLoggedIndex(days: readonly Pick<WeeklyReportDayResponse, 'logged'>[]): number | null {
  for (let index = days.length - 1; index >= 0; index -= 1) if (days[index]?.logged) return index;
  return null;
}

// ─── Melhor dia ──────────────────────────────────────────────────────────────

export type BestDayItem =
  | { kind: 'meals'; followed: number; planned: number }
  | { kind: 'calories' }
  | { kind: 'protein'; grams: number }
  | { kind: 'water'; ml: number };

/** O motivo em itens, na ordem das metas (o app escreve cada um). */
export function bestDayItems(best: WeeklyReportBestDayResponse): BestDayItem[] {
  const { reason } = best;
  const items: BestDayItem[] = [];
  if (reason.meals) items.push({ kind: 'meals', ...reason.meals });
  if (reason.calorieInRange) items.push({ kind: 'calories' });
  if (reason.proteinG !== undefined) items.push({ kind: 'protein', grams: reason.proteinG });
  if (reason.waterMl !== undefined) items.push({ kind: 'water', ml: reason.waterMl });
  return items;
}

// ─── Água ────────────────────────────────────────────────────────────────────

export interface WaterModel {
  /** Água ÷ meta de cada dia (null = sem meta e sem água). */
  ratios: Array<number | null>;
  goalDays: number;
  avgMl: number;
  /** Meta média dos dias com meta; null = nenhum dia com meta. */
  goalMl: number | null;
}

export function waterOf(report: WeeklyReportResponse): WaterModel | null {
  const days = report.data.days;
  if (!days) return null;
  const targets = days.map(day => day.targets.hydrationMl ?? 0).filter(target => target > 0);
  return {
    ratios: days.map(day => {
      const target = day.targets.hydrationMl ?? 0;
      const ml = day.hydrationMl ?? 0;
      if (target > 0) return ml / target;
      return ml > 0 ? 1 : null;
    }),
    goalDays: report.data.hydration.goalHitDays,
    avgMl: report.data.hydration.avgDailyMl,
    goalMl: targets.length > 0 ? targets.reduce((sum, target) => sum + target, 0) / targets.length : null,
  };
}

// ─── Suplementos ─────────────────────────────────────────────────────────────

export interface SupplementRing {
  id: string;
  name: string;
  taken: number;
  eligible: number;
  ratio: number;
}

/** Só os que estavam no stack em algum dia da semana; [] = seção some. */
export function supplementRingsOf(report: WeeklyReportResponse): SupplementRing[] {
  const items = report.data.supplementItems;
  if (!items || (items.stackSize === 0 && items.items.length === 0)) return [];
  return items.items
    .filter(item => item.eligible > 0)
    .map(item => ({ id: item.supplementId, name: item.name, taken: item.taken, eligible: item.eligible, ratio: item.taken / item.eligible }));
}

/** Fração → % inteira. */
export function percentOf(ratio: number): number {
  return Math.round(ratio * PERCENT_SCALE);
}

/**
 * Semana sem nenhum registro (mensagem gentil no lugar das seções). Segue a
 * MESMA regra da frase ('noLogs': nenhum dia com comida, água ou suplemento);
 * uma semana só com água não é "vazia". Relatório antigo: sem comida e sem água.
 */
export function isEmptyWeek(report: WeeklyReportResponse): boolean {
  const cover = coverOf(report);
  if (cover.headline) return cover.headline.key === EMPTY_WEEK_HEADLINE;
  return cover.loggedDays === 0 && report.data.hydration.totalMl === 0;
}
const EMPTY_WEEK_HEADLINE: (typeof WEEKLY_HEADLINE_KEYS)[number] = 'noLogs';
