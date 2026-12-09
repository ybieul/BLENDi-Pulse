// apps/api/src/services/weeklyReportGenerator.service.ts
// CP-N1.4c — Relatório semanal pelo DIÁRIO (decisões do Gabriel, 08/12 e
// 09/12). Cada parte vem da mesma fonte que o app mostra no dia a dia:
//
//   • nutrição: nutrition.getHistory — FoodLog por localDate (comida e blend
//     pela parte bebida; 'skipped' não soma), a meta de CADA dia (DailyTarget)
//     e calorieGoal.hit pela regra do shared (WeightLoss: 90–100%);
//   • água: HydrationLog pelo localDate gravado, meta de água de cada dia;
//   • suplementos: SupplementLog pelo logDate; a dose do dia pelo snapshot
//     gravado no registro (registro antigo sem snapshot: o stack atual);
//   • blendCount, highlightRecipe e blendDaysInWeek: BlendLog por localDate
//     (blend antigo sem localDate: createdAt no fuso da conta, até o CP-N1.5);
//   • dias ativos e streakBrokenOnDate: ActivityDay da semana;
//   • xpEarned: XPLog pelo DIA do XP (10 primeiros caracteres do logDate),
//     não pelo createdAt — XP de domingo gravado na segunda é de domingo.
//
// Uma consulta por coleção para a semana inteira (nunca uma por dia).
//
// Médias:
//   • avgProteinPerDay e hydration.avgDailyMl: total ÷ 7 (a regra de antes —
//     é a que o app e a comparação com a semana anterior já usam);
//   • avgCalories/avgCarbs/avgFat (novos): por DIA REGISTRADO (dia com pelo
//     menos um registro de comida que soma), como o histórico do diário.
//
// Logs: nenhum (nada de dia, meta, total ou registro).

import {
  addDays,
  calculateLevel,
  endOfLocalDayUtcExclusive,
  isLocalDate,
  localDateRange,
  roundNutrient,
  startOfLocalDayUtc,
  toLocalDate as toLocalDateKey,
  type LocalDate,
  type NutritionHistoryResponse,
  type WeeklyReportData,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { ActivityDayModel } from '../models/ActivityDay';
import { BlendLogModel } from '../models/BlendLog';
import { DAILY_MISSION_TTL_SECONDS, DailyMissionModel } from '../models/DailyMission';
import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel, type IUserSupplement } from '../models/User';
import { XP_LOG_TTL_SECONDS, XPLogModel } from '../models/XPLog';
import { getSupplementConsumedCount, getSupplementDailyTargetCount } from '../utils/supplementProgress.utils';
import { resolveEffectiveStreak } from '../utils/streak.utils';
import { TARGET_USER_FIELDS, type TargetUser } from './dailyTarget.service';
import { getHistory } from './nutrition.service';

/** CP-N1.4c — versão da regra (gravada no relatório; 2 = pelo diário). */
export const WEEKLY_REPORT_GENERATOR_VERSION = 2;

const DAYS_IN_WEEK = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** A conta do relatório não existe mais (apagada): não há o que gerar. */
export class WeeklyReportUserNotFoundError extends Error {
  constructor() {
    super('User not found.');
    this.name = 'WeeklyReportUserNotFoundError';
  }
}

type ReportUser = TargetUser & {
  supplementStack?: IUserSupplement[];
  totalXP: number;
  lastLevelUp?: { awardedAt: Date } | null;
  currentStreak?: number;
  lastStreakDate?: string;
};

interface WeekBlend {
  recipeName?: string | null;
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
  rating?: number | null;
  localDate?: string | null;
  createdAt: Date;
}

function roundToTwoDecimals(value: number): number {
  return Number(value.toFixed(2));
}

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/** Os 7 dias da semana (segunda a domingo) a partir de weekStartDate. */
export function getWeekDayKeys(weekStartDate: LocalDate): LocalDate[] {
  return localDateRange(weekStartDate, addDays(weekStartDate, DAYS_IN_WEEK - 1));
}

/**
 * Primeiro dia sem atividade que fica entre dois dias com atividade dentro
 * da própria semana (a mesma ideia de antes, agora pelos ActivityDay — dia
 * com qualquer registro elegível, não só blend).
 */
export function findStreakBreakDate(dayKeys: readonly string[], activeDays: ReadonlySet<string>): string | undefined {
  for (let i = 1; i < dayKeys.length - 1; i += 1) {
    const day = dayKeys[i];
    if (activeDays.has(day)) continue;
    const hasActiveBefore = dayKeys.slice(0, i).some(d => activeDays.has(d));
    const hasActiveAfter = dayKeys.slice(i + 1).some(d => activeDays.has(d));
    if (hasActiveBefore && hasActiveAfter) return day;
  }
  return undefined;
}

// ─── Nutrição (diário) ───────────────────────────────────────────────────────

function buildNutritionFromDiary(
  history: NutritionHistoryResponse,
  blends: readonly WeekBlend[]
): WeeklyReportData['nutrition'] {
  const { days } = history;
  const totalProtein = days.reduce((sum, day) => sum + day.totals.protein, 0);

  const proteinGoalHitDays = days.filter(
    day => day.targets.protein > 0 && day.totals.protein >= day.targets.protein
  ).length;
  // calorieGoal.hit já vem com a regra do goal DO DIA (WeightLoss: 90–100%).
  // Meta 0 (conta sem meta) nunca conta — mesma guarda do XP (getEligibleDayTotals).
  const calorieGoalHitDays = days.filter(day => day.targets.calories > 0 && day.calorieGoal.hit).length;

  // Dia de mais proteína; empate fica com o primeiro (como antes).
  const best = days.reduce<{ date: string; protein: number } | null>((current, day) => {
    if (!current || day.totals.protein > current.protein) return { date: day.localDate, protein: day.totals.protein };
    return current;
  }, null);

  const { loggedDays, averages } = history.summary;
  const highlight = pickHighlightRecipe(blends);

  return {
    blendCount: blends.length,
    avgProteinPerDay: roundToTwoDecimals(totalProtein / DAYS_IN_WEEK),
    proteinGoalHitDays,
    calorieGoalHitDays,
    bestDay: {
      date: best?.date ?? days[0]?.localDate ?? history.from,
      proteinAmount: roundNutrient(best?.protein ?? 0),
    },
    ...(highlight && { highlightRecipe: highlight }),
    loggedDays,
    avgCalories: averages?.calories ?? 0,
    avgCarbs: averages?.carbs ?? 0,
    avgFat: averages?.fat ?? 0,
  };
}

/**
 * Receita destaque: o blend de maior nota (empate: o mais recente), só com
 * nota e nome — a mesma regra de antes, com os valores da RECEITA inteira.
 */
function pickHighlightRecipe(blends: readonly WeekBlend[]): WeeklyReportData['nutrition']['highlightRecipe'] {
  const rated = blends
    .filter((blend): blend is WeekBlend & { rating: number; recipeName: string } =>
      typeof blend.rating === 'number' && typeof blend.recipeName === 'string' && blend.recipeName.length > 0
    )
    .sort((a, b) => b.rating - a.rating || b.createdAt.getTime() - a.createdAt.getTime());
  const top = rated[0];
  if (!top) return undefined;
  return {
    name: top.recipeName,
    protein: top.protein,
    carbs: top.carbs,
    fat: top.fat,
    calories: top.calories,
    rating: top.rating,
  };
}

/** Dia local do blend: o localDate gravado; blend antigo, o createdAt no fuso da conta. */
function blendLocalDate(blend: WeekBlend, timeZone: string): string {
  return isLocalDate(blend.localDate) ? blend.localDate : toLocalDateKey(blend.createdAt, timeZone);
}

async function findWeekBlends(
  userId: mongoose.Types.ObjectId,
  timeZone: string,
  dayKeys: readonly LocalDate[]
): Promise<WeekBlend[]> {
  const first = dayKeys[0];
  const last = dayKeys[dayKeys.length - 1];
  const rows = await BlendLogModel.find({
    userId,
    $or: [
      { localDate: { $gte: first, $lte: last } },
      // Blend antigo (sem localDate, até a migração do CP-N1.5).
      {
        localDate: null,
        createdAt: { $gte: startOfLocalDayUtc(first, timeZone), $lt: endOfLocalDayUtcExclusive(last, timeZone) },
      },
    ],
  })
    .select({ recipeName: 1, protein: 1, carbs: 1, fat: 1, calories: 1, rating: 1, localDate: 1, createdAt: 1 })
    .lean<WeekBlend[]>();
  const week = new Set<string>(dayKeys);
  // Confere o dia de novo (o filtro do blend antigo é por instante).
  return rows.filter(blend => week.has(blendLocalDate(blend, timeZone)));
}

// ─── Água ───────────────────────────────────────────────────────────────────

function buildHydration(history: NutritionHistoryResponse): WeeklyReportData['hydration'] {
  const dailyBreakdown = history.days.map(day => Math.max(0, Math.round(day.hydrationTotalMl)));
  const totalMl = dailyBreakdown.reduce((sum, value) => sum + value, 0);
  const goalHitDays = history.days.filter(
    day => day.targets.hydrationMl > 0 && day.hydrationTotalMl >= day.targets.hydrationMl
  ).length;
  return {
    totalMl,
    avgDailyMl: roundToTwoDecimals(totalMl / DAYS_IN_WEEK),
    goalHitDays,
    dailyBreakdown,
  };
}

// ─── Suplementos ─────────────────────────────────────────────────────────────

/**
 * Mesma fórmula de antes: taxa do dia = suplementos ATIVOS do stack com a dose
 * do dia ÷ suplementos ativos; adesão = média dos 7 dias; dia perfeito = 1.
 * A dose do dia vem do snapshot gravado no registro naquele dia (fallback: o
 * stack atual para registro antigo sem o campo).
 *
 * CP-N1.4c: só conta no numerador quem está no denominador. Antes, um
 * suplemento tomado e depois removido do stack (PUT) entrava no numerador e
 * a taxa passava de 1 — o relatório era recusado pelo schema (max 1).
 */
async function aggregateSupplements(
  userId: mongoose.Types.ObjectId,
  dayKeys: readonly LocalDate[],
  supplementStack: readonly IUserSupplement[]
): Promise<WeeklyReportData['supplements']> {
  const activeStack = supplementStack.filter(item => item.isActive).sort((a, b) => a.order - b.order);

  if (activeStack.length === 0) {
    return { adherenceRate: 0, perfectDays: 0, bySupplementName: {}, topSupplement: '', bottomSupplement: '' };
  }

  const logs = await SupplementLogModel.find({
    userId,
    logDate: { $gte: dayKeys[0], $lte: dayKeys[dayKeys.length - 1] },
  })
    .select({ supplementId: 1, logDate: 1, consumedCount: 1, snapshotDosage: 1, snapshotDailyTargetCount: 1 })
    .lean<Array<{ supplementId: string; logDate: string; consumedCount?: number; snapshotDosage?: string; snapshotDailyTargetCount?: number }>>();

  const activeStackById = new Map(activeStack.map(item => [item.supplementId, item] as const));
  const checkedByDate = new Map<string, Set<string>>();

  for (const log of logs) {
    const supplement = activeStackById.get(log.supplementId);
    if (!supplement) continue;
    const dosage = log.snapshotDosage ?? supplement.dosage;
    const dailyTargetCount = log.snapshotDailyTargetCount ?? supplement.dailyTargetCount;
    if (getSupplementConsumedCount(log as Parameters<typeof getSupplementConsumedCount>[0]) < getSupplementDailyTargetCount(dosage, dailyTargetCount)) {
      continue;
    }
    const checked = checkedByDate.get(log.logDate) ?? new Set<string>();
    checked.add(log.supplementId);
    checkedByDate.set(log.logDate, checked);
  }

  const dailyRates = dayKeys.map(day => (checkedByDate.get(day)?.size ?? 0) / activeStack.length);
  const adherenceRate = roundToTwoDecimals(dailyRates.reduce((sum, rate) => sum + rate, 0) / DAYS_IN_WEEK);
  const perfectDays = dailyRates.filter(rate => rate === 1).length;

  const bySupplementName: Record<string, number> = {};
  for (const supplement of activeStack) {
    const checkedDays = dayKeys.filter(day => checkedByDate.get(day)?.has(supplement.supplementId)).length;
    bySupplementName[supplement.name] = roundToTwoDecimals(checkedDays / DAYS_IN_WEEK);
  }

  const topSupplement = activeStack.reduce((top, current) =>
    bySupplementName[current.name] > bySupplementName[top.name] ? current : top
  ).name;
  const bottomSupplement = activeStack.reduce((bottom, current) =>
    bySupplementName[current.name] < bySupplementName[bottom.name] ? current : bottom
  ).name;

  return { adherenceRate, perfectDays, bySupplementName, topSupplement, bottomSupplement };
}

// ─── Gamificação ─────────────────────────────────────────────────────────────

/** XP cujo DIA (10 primeiros caracteres do logDate) está na semana. */
async function sumXpByLogDate(userId: mongoose.Types.ObjectId, dayKeys: readonly LocalDate[]): Promise<number> {
  const nextWeekStart = addDays(dayKeys[dayKeys.length - 1], 1);
  // 'YYYY-MM-DD' e 'YYYY-MM-DD_<sufixo>' ordenam pelo dia como texto: de
  // segunda (inclusive) até a segunda seguinte (exclusive).
  const rows = await XPLogModel.find({ userId, logDate: { $gte: dayKeys[0], $lt: nextWeekStart } })
    .select({ amount: 1 })
    .lean<Array<{ amount?: number }>>();
  return rows.reduce((sum, row) => sum + (typeof row.amount === 'number' ? row.amount : 0), 0);
}

async function countMissionsCompleted(userId: mongoose.Types.ObjectId, dayKeys: readonly LocalDate[]): Promise<number> {
  const missionDocs = await DailyMissionModel.find({ userId, missionDate: { $in: dayKeys } })
    .select({ missions: 1 })
    .lean<Array<{ missions?: Array<{ completed: boolean }> }>>();
  return missionDocs.reduce((sum, doc) => sum + (doc.missions ?? []).filter(mission => mission.completed).length, 0);
}

async function findActiveDays(userId: mongoose.Types.ObjectId, dayKeys: readonly LocalDate[]): Promise<Set<string>> {
  const rows = await ActivityDayModel.find({ userId, localDate: { $gte: dayKeys[0], $lte: dayKeys[dayKeys.length - 1] } })
    .select({ localDate: 1 })
    .lean<Array<{ localDate: string }>>();
  return new Set(rows.map(row => row.localDate));
}

// ─── Geração ─────────────────────────────────────────────────────────────────

/**
 * Gera os dados do relatório da semana que começa em weekStartDate (segunda).
 * weekEndDate fica na assinatura por compatibilidade: a semana é sempre
 * weekStartDate + 6 dias.
 */
export async function generateWeeklyReport(
  userId: string,
  weekStartDate: string,
  weekEndDate: string,
  now: Date = new Date()
): Promise<WeeklyReportData> {
  if (!isLocalDate(weekStartDate) || !isLocalDate(weekEndDate)) {
    throw new RangeError('generateWeeklyReport: invalid week dates');
  }
  const ownerId = toObjectId(userId);
  const user = await UserModel.findById(ownerId)
    .select({
      ...TARGET_USER_FIELDS,
      supplementStack: 1,
      totalXP: 1,
      lastLevelUp: 1,
      // CP-N1.4a: streak efetivo (resolveEffectiveStreak) na geração.
      currentStreak: 1,
      lastStreakDate: 1,
    })
    .lean<ReportUser>();

  if (!user) throw new WeeklyReportUserNotFoundError();

  const dayKeys = getWeekDayKeys(weekStartDate);
  const weekFirst = dayKeys[0];
  const weekLast = dayKeys[dayKeys.length - 1];

  const [history, blends, supplements, xpEarned, missionsCompleted, activeDays] = await Promise.all([
    getHistory(user, weekFirst, weekLast),
    findWeekBlends(ownerId, user.timezone, dayKeys),
    aggregateSupplements(ownerId, dayKeys, user.supplementStack ?? []),
    sumXpByLogDate(ownerId, dayKeys),
    countMissionsCompleted(ownerId, dayKeys),
    findActiveDays(ownerId, dayKeys),
  ]);

  const startAt = startOfLocalDayUtc(weekFirst, user.timezone);
  const endAtExclusive = endOfLocalDayUtcExclusive(weekLast, user.timezone);
  const levelUpAt = user.lastLevelUp?.awardedAt ? new Date(user.lastLevelUp.awardedAt).getTime() : null;
  const levelUpOccurred = levelUpAt !== null && levelUpAt >= startAt.getTime() && levelUpAt < endAtExclusive.getTime();
  const blendDays = new Set(blends.map(blend => blendLocalDate(blend, user.timezone)));
  const streakBrokenOnDate = findStreakBreakDate(dayKeys, activeDays);

  return {
    nutrition: buildNutritionFromDiary(history, blends),
    hydration: buildHydration(history),
    supplements,
    gamification: {
      xpEarned,
      currentLevel: calculateLevel(user.totalXP ?? 0).level,
      missionsCompleted,
      blendDaysInWeek: blendDays.size,
      currentStreak: resolveEffectiveStreak(user, now),
      ...(streakBrokenOnDate && { streakBrokenOnDate }),
      levelUpOccurred,
      activeDaysInWeek: dayKeys.filter(day => activeDays.has(day)).length,
    },
  };
}

/** Margem antes do TTL de 90 dias do XPLog e do DailyMission. */
const SOURCE_TTL_MARGIN_DAYS = 5;

/**
 * CP-N1.4c — Junta o relatório refeito com o que já estava gravado.
 *
 * • currentLevel, currentStreak e levelUpOccurred são uma FOTO do momento da
 *   geração (como isProAtGeneration): refazer semanas depois não pode trocar
 *   pelo nível/streak de hoje. Ficam os gravados.
 * • xpEarned e missionsCompleted vêm de coleções com TTL de 90 dias (XPLog e
 *   DailyMission): semana mais antiga que isso já perdeu os registros, então
 *   fica o valor gravado em vez de um zero falso.
 */
export function mergeRegeneratedReportData(
  previous: WeeklyReportData,
  fresh: WeeklyReportData,
  weekStartDate: string,
  now: Date
): WeeklyReportData {
  const weekEndMs = Date.parse(`${weekStartDate}T00:00:00.000Z`) + (DAYS_IN_WEEK - 1) * MILLISECONDS_PER_DAY;
  const ageDays = (now.getTime() - weekEndMs) / MILLISECONDS_PER_DAY;
  const xpExpired = ageDays >= XP_LOG_TTL_SECONDS / 86_400 - SOURCE_TTL_MARGIN_DAYS;
  const missionsExpired = ageDays >= DAILY_MISSION_TTL_SECONDS / 86_400 - SOURCE_TTL_MARGIN_DAYS;

  // A foto GRAVADA no relatório (não o streak da conta — esse só sai de
  // resolveEffectiveStreak, como pede a guarda do streak).
  const { currentLevel, currentStreak, levelUpOccurred, xpEarned, missionsCompleted } = previous.gamification;
  return {
    ...fresh,
    gamification: {
      ...fresh.gamification,
      currentLevel,
      currentStreak,
      levelUpOccurred,
      ...(xpExpired && { xpEarned }),
      ...(missionsExpired && { missionsCompleted }),
    },
  };
}
