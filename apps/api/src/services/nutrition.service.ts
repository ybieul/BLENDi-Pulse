// apps/api/src/services/nutrition.service.ts
// CP-N1.1 — Serviço ÚNICO de leitura do contador de calorias: dia, histórico
// e metas. Fonte única de calorias e macros: o FoodLog (blends entram no
// CP-N1.2; água e suplementos no CP-N1.3).
//
// CP-N1.3 — Água (HydrationLog, pelo localDate gravado) e suplementos
// (SupplementLog, pelo logDate) no dia e no histórico. Histórico: uma
// consulta agregada por coleção para o intervalo inteiro, nunca uma por dia.
//
// • Tudo por localDate GRAVADO no registro (índice userId+localDate), nunca
//   por createdAt nem $dateToString.
// • Registros com status 'skipped' (refeição da dieta pulada, blocos
//   seguintes) aparecem na lista do dia mas NÃO somam nos totais.
// • CP-N4.1 — limite do grátis: getHistory e getDay NÃO cortam (o relatório
//   semanal e o seed usam); quem corta é getPlanHistory (rota /history) e o
//   controller (rota /day).
// • CP-N2.1: /day leva também os registros de água do dia (hydration.entries).
// • CP-N4.2 — /history (getPlanHistory) leva também Minha dieta (aderência
//   pela versão e pelo tipo de dia de cada dia), a parte das kcal que veio de
//   blends e a série de cada suplemento (pelo histórico do stack). Número
//   FIXO de consultas, qualquer que seja o período (nenhuma por dia): um find
//   do FoodLog (ritmo + blends + marcações), um das versões da dieta, um do
//   User (stack + histórico) e um do SupplementLog.

import {
  SUPPLEMENT_STREAK_LOOKBACK_DAYS,
  addDays,
  blendCaloriesShare,
  buildMealRhythm,
  calorieFloorFor,
  dietAdherenceSummary,
  dietDayPlan,
  dietVersionOn,
  effectiveLoggedAt,
  hydrationGoalHit,
  localMinutesOfDay,
  supplementDaySeries,
  type DietAdherenceDayInput,
  type DietAdherenceMarkLike,
  type SupplementDoseLog,
  completenessLevel,
  getCalorieGoalXpRange,
  isBelowFloorKcal,
  isWithinCalorieGoalXpRange,
  sexForFloor,
  localDateRange,
  roundNutrient,
  sumNutrients,
  type LocalDate,
  type MealRhythm,
  type MealRhythmEntry,
  type NutrientTotals,
  type NutritionDayResponse,
  type NutritionHistoryResponse,
  type NutritionTargets,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { DietPlanModel, type IDietPlan } from '../models/DietPlan';
import { FoodLogModel, type IFoodLog } from '../models/FoodLog';
import { HydrationLogModel } from '../models/HydrationLog';
import { SupplementLogModel, type ISupplementLog } from '../models/SupplementLog';
import { UserModel, type IUserSupplement, type IUserSupplementPeriod } from '../models/User';
import { getEntitlement } from '../utils/entitlement.utils';
import {
  getRemovedSupplementDailyTargetCount,
  getSupplementConsumedCount,
  getSupplementDailyTargetCount,
} from '../utils/supplementProgress.utils';
import { planHistoryWindow } from '../utils/planHistory.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { getTargetsForDate, getTargetsForDates, type TargetUser } from './dailyTarget.service';
import { serializeFoodLog } from './foodLog.service';
import { findHydrationEntriesForDay, sumHydrationByDay } from './hydration.service';
import { ensureStackAddedAt, stackPeriods } from './supplementStackHistory.service';

/** Status que não somam nas calorias do dia. */
const NOT_COUNTED_STATUSES: ReadonlyArray<IFoodLog['status']> = ['skipped'];

const ZERO_TOTALS: NutrientTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };

function toObjectId(id: TargetUser['_id']): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/**
 * CP-N1.5 — A regra ÚNICA de "meta de calorias batida" (dia, histórico, XP e
 * relatório): faixa do goal DO DIA (gravado na meta; meta antiga sem goal
 * usa o atual — WeightLoss: 90–100%) e meta 0 (conta sem meta) NUNCA conta.
 *
 * CP-N3.4 (Tarefa 3, decisão 3) — consumo do dia ABAIXO DO PISO de calorias
 * nunca conta (sem XP, missão ou comemoração), mesmo dentro da faixa (ex.:
 * WeightLoss 90–100% de uma meta abaixo do piso). O piso é o GRAVADO no dia
 * (calorieFloor, B4: trocar o sexo depois não muda o dia); dia antigo sem
 * ele usa o piso atual pelo sexo informado (sexForFloor).
 */
export function calorieGoalFor(
  targets: NutritionTargets,
  user: Pick<TargetUser, 'goal' | 'biologicalSex' | 'hasRealBodyProfile'>,
  totalCalories: number
) {
  const range = getCalorieGoalXpRange(targets.goal ?? user.goal, targets.calories);
  const floor = targets.calorieFloor ?? calorieFloorFor(sexForFloor(user));
  return {
    hit: targets.calories > 0 && isWithinCalorieGoalXpRange(totalCalories, range) && !isBelowFloorKcal(totalCalories, floor),
    range,
  };
}

export async function getTargets(user: TargetUser, localDate: LocalDate): Promise<NutritionTargets> {
  return getTargetsForDate(user, localDate);
}

/**
 * Doses marcadas por dia (soma de consumedCount; registro antigo sem o campo
 * conta 1, como getSupplementConsumedCount) de `from` a `to`, numa consulta.
 */
async function sumSupplementsByDay(user: TargetUser, from: LocalDate, to: LocalDate): Promise<Map<string, number>> {
  const rows = await SupplementLogModel.aggregate<{ _id: string; taken: number }>([
    { $match: { userId: toObjectId(user._id), logDate: { $gte: from, $lte: to } } },
    { $group: { _id: '$logDate', taken: { $sum: { $ifNull: ['$consumedCount', 1] } } } },
  ]);
  return new Map(rows.map(row => [row._id, row.taken]));
}

/**
 * Doses planejadas no dia: o stack ATIVO de hoje (o stack não guarda
 * histórico) mais, CP-N1.5, cada suplemento que tem registro NO DIA e não
 * está mais no stack ativo (removido ou desativado), com a dose do snapshot
 * do registro — o histórico dele continua contando, e ele só sai do
 * planejado dos dias em que não foi registrado.
 */
async function plannedSupplementsOn(user: TargetUser, localDate: LocalDate): Promise<number> {
  const [doc, dayLogs] = await Promise.all([
    UserModel.findById(user._id).select({ supplementStack: 1 }).lean<{ supplementStack?: IUserSupplement[] }>(),
    SupplementLogModel.find({ userId: toObjectId(user._id), logDate: localDate })
      .select({ supplementId: 1, snapshotDosage: 1, snapshotDailyTargetCount: 1 })
      .lean<Array<Pick<ISupplementLog, 'supplementId' | 'snapshotDosage' | 'snapshotDailyTargetCount'>>>(),
  ]);
  const active = (doc?.supplementStack ?? []).filter(item => item.isActive);
  const activeIds = new Set(active.map(item => item.supplementId));
  const fromStack = active.reduce((sum, item) => sum + getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount), 0);
  const fromRemoved = dayLogs
    .filter(log => !activeIds.has(log.supplementId))
    .reduce((sum, log) => sum + (getRemovedSupplementDailyTargetCount(log) ?? 0), 0);
  return fromStack + fromRemoved;
}

/** CP-N4.5 — pela hora que vale (effectiveLoggedAt); empate: _id (ordem de gravação). */
function byLoggedAt(a: Pick<IFoodLog, 'createdAt' | 'loggedAt' | 'clientMarkedAt'> & { _id: unknown }, b: typeof a): number {
  return effectiveLoggedAt(a).getTime() - effectiveLoggedAt(b).getTime() || String(a._id).localeCompare(String(b._id));
}

export async function getDay(user: TargetUser, localDate: LocalDate): Promise<NutritionDayResponse> {
  const [logs, targets, hydrationEntries, supplementsByDay, planned] = await Promise.all([
    FoodLogModel.find({ userId: user._id, localDate })
      .sort({ createdAt: 1, _id: 1 })
      .lean<Array<IFoodLog & { _id: mongoose.Types.ObjectId }>>(),
    getTargetsForDate(user, localDate),
    // CP-N2.1 — os registros do dia (o Diário lista e apaga); o total é a
    // soma deles, a mesma do aggregate do histórico.
    findHydrationEntriesForDay(user._id, localDate),
    sumSupplementsByDay(user, localDate, localDate),
    plannedSupplementsOn(user, localDate),
  ]);

  // CP-N4.5 — na ordem da hora que VALE (toque, marcação ou fim do blend), não na do envio.
  logs.sort(byLoggedAt);
  const totals = sumNutrients(logs.filter(log => !NOT_COUNTED_STATUSES.includes(log.status)).map(log => log.totals));
  const hydrationTotalMl = hydrationEntries.reduce(
    (sum, entry) => sum + (typeof entry.amountMl === 'number' ? entry.amountMl : 0),
    0
  );

  return {
    localDate,
    logs: logs.map(serializeFoodLog),
    totals,
    targets,
    remaining: {
      calories: roundNutrient(targets.calories - totals.calories),
      protein: roundNutrient(targets.protein - totals.protein),
      carbs: roundNutrient(targets.carbs - totals.carbs),
      fat: roundNutrient(targets.fat - totals.fat),
    },
    calorieGoal: calorieGoalFor(targets, user, totals.calories),
    hydration: {
      totalMl: hydrationTotalMl,
      targetMl: targets.hydrationMl,
      remainingMl: roundNutrient(targets.hydrationMl - hydrationTotalMl),
      // CP-N2.1: meta 0 nunca conta (a mesma regra do XP — dayGoals — e do
      // relatório). Antes, 0 ml com meta 0 dava "batida" só aqui.
      goalHit: hydrationGoalHit(hydrationTotalMl, targets.hydrationMl),
      entries: hydrationEntries.map(entry => ({
        id: String(entry._id),
        amountMl: entry.amountMl,
        createdAt: new Date(entry.createdAt).toISOString(),
        loggedAt: effectiveLoggedAt(entry).toISOString(),
        // CP-N2.3: o Diário não mostra duas vezes um copo da fila que já chegou.
        ...(typeof entry.clientRequestId === 'string' && { clientRequestId: entry.clientRequestId }),
      })),
    },
    supplements: {
      taken: supplementsByDay.get(localDate) ?? 0,
      planned,
    },
  };
}

/** CP-N1.4b — registro sem o campo (anterior ao CP-N1.4a) conta como elegível. */
const ELIGIBLE = { streakEligible: { $ne: false } } as const;

export interface EligibleDayTotals {
  /** Metas do DailyTarget do dia (as mesmas do getDay). */
  targets: NutritionTargets;
  /** Comida elegível que soma (sem 'skipped'); blend pela parte bebida. */
  totals: NutrientTotals;
  /** Faixa de calorias com o goal do DIA (WeightLoss: 90–100%). */
  calorieGoalHit: boolean;
  /** Água elegível do dia, em ml. */
  hydrationTotalMl: number;
}

/**
 * CP-N1.4b — O dia para XP e missões (decisão do Gabriel, 08/12): as MESMAS
 * regras e metas do getDay, mas somando só os registros que contam para o
 * streak (streakEligible). Registro atrasado aparece no diário e no getDay,
 * mas não dá nem tira XP — nem agora, nem quando outro registro do dia for
 * apagado depois.
 */
export async function getEligibleDayTotals(user: TargetUser, localDate: LocalDate): Promise<EligibleDayTotals> {
  const userId = toObjectId(user._id);
  const [foodLogs, hydrationLogs, targets] = await Promise.all([
    FoodLogModel.find({ userId, localDate, status: { $nin: NOT_COUNTED_STATUSES }, ...ELIGIBLE })
      .select({ totals: 1 })
      .lean<Array<Pick<IFoodLog, 'totals'>>>(),
    HydrationLogModel.find({ userId, localDate, ...ELIGIBLE })
      .select({ amountMl: 1 })
      .lean<Array<{ amountMl?: number }>>(),
    getTargetsForDate(user, localDate),
  ]);
  const totals = foodLogs.length === 0 ? ZERO_TOTALS : sumNutrients(foodLogs.map(log => log.totals));
  return {
    targets,
    totals: { ...totals },
    calorieGoalHit: calorieGoalFor(targets, user, totals.calories).hit,
    hydrationTotalMl: hydrationLogs.reduce((sum, log) => sum + (typeof log.amountMl === 'number' ? log.amountMl : 0), 0),
  };
}

/** Água do período: total e média só dos dias com água registrada (null sem nenhum). */
function summarizeHydration(dailyTotals: readonly number[]) {
  const loggedDays = dailyTotals.filter(total => total > 0).length;
  const totalMl = dailyTotals.reduce((sum, total) => sum + total, 0);
  return {
    loggedDays,
    totalMl,
    averageDailyMl: loggedDays === 0 ? null : roundNutrient(totalMl / loggedDays),
  };
}

interface DayAggregate {
  _id: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  logCount: number;
}

/**
 * Um item por dia de `from` a `to` (inclusive; dias sem registro com 0) e o
 * resumo do período. Lança RangeError se from > to ou se passar de
 * LOCAL_DATE_RANGE_MAX_DAYS (o controller valida antes e responde 400).
 */
export async function getHistory(user: TargetUser, from: LocalDate, to: LocalDate): Promise<NutritionHistoryResponse> {
  const days = localDateRange(from, to);

  const [aggregates, targetsByDay, hydrationByDay, supplementsByDay] = await Promise.all([
    FoodLogModel.aggregate<DayAggregate>([
      {
        $match: {
          userId: toObjectId(user._id),
          localDate: { $gte: from, $lte: to },
          status: { $nin: NOT_COUNTED_STATUSES },
        },
      },
      {
        $group: {
          _id: '$localDate',
          calories: { $sum: '$totals.calories' },
          protein: { $sum: '$totals.protein' },
          carbs: { $sum: '$totals.carbs' },
          fat: { $sum: '$totals.fat' },
          logCount: { $sum: 1 },
        },
      },
    ]),
    getTargetsForDates(user, days),
    sumHydrationByDay(user._id, from, to),
    sumSupplementsByDay(user, from, to),
  ]);

  const byDay = new Map(aggregates.map(row => [row._id, row]));

  const items = days.map(localDate => {
    const row = byDay.get(localDate);
    const totals = row ? sumNutrients([row]) : ZERO_TOTALS;
    const targets = targetsByDay.get(localDate);
    if (!targets) throw new Error('getHistory: missing targets for a day of the range');
    const logCount = row?.logCount ?? 0;
    const hit = calorieGoalFor(targets, user, totals.calories).hit;
    const hydrationTotalMl = hydrationByDay.get(localDate) ?? 0;
    const supplementsTaken = supplementsByDay.get(localDate) ?? 0;
    return {
      localDate,
      logCount,
      totals: { ...totals },
      targets,
      calorieGoal: { hit },
      hydrationTotalMl,
      supplementsTaken,
      // CP-N4.1 — só aqui: o app não tem o piso nem o objetivo do dia.
      completenessLevel: completenessLevel({
        foodLogCount: logCount,
        hydrationMl: hydrationTotalMl,
        supplementsTaken,
        calorieGoalHit: hit,
        protein: totals.protein,
        proteinTarget: targets.protein,
        hydrationTargetMl: targets.hydrationMl,
      }),
    };
  });

  const logged = items.filter(day => day.logCount > 0);
  const periodTotals = sumNutrients(items.map(day => day.totals));
  const averages =
    logged.length === 0
      ? null
      : {
          calories: roundNutrient(periodTotals.calories / logged.length),
          protein: roundNutrient(periodTotals.protein / logged.length),
          carbs: roundNutrient(periodTotals.carbs / logged.length),
          fat: roundNutrient(periodTotals.fat / logged.length),
        };

  return {
    from,
    to,
    days: items,
    summary: {
      loggedDays: logged.length,
      goalHitDays: items.filter(day => day.calorieGoal.hit).length,
      totals: periodTotals,
      averages,
      hydration: summarizeHydration(items.map(day => day.hydrationTotalMl)),
    },
  };
}

// ─── CP-N4.1 — Progresso ─────────────────────────────────────────────────────

/** O que sai do FoodLog para o Progresso: ritmo, blends e marcações da dieta. Nada de itens. */
type ProgressFoodLog = Pick<
  IFoodLog,
  'createdAt' | 'clientMarkedAt' | 'loggedAt' | 'status' | 'source' | 'dietMealId' | 'portionFraction'
> & {
  localDate: LocalDate;
  totals?: { calories?: number };
};

/** UMA consulta para o ritmo, a parte dos blends e a aderência. */
function progressFoodLogsBetween(user: TargetUser, from: LocalDate, to: LocalDate): Promise<ProgressFoodLog[]> {
  return FoodLogModel.find({ userId: toObjectId(user._id), localDate: { $gte: from, $lte: to } })
    .select({
      localDate: 1,
      createdAt: 1,
      clientMarkedAt: 1,
      // CP-N4.5 — o Ritmo lê a hora que vale (effectiveLoggedAt, em buildMealRhythm).
      loggedAt: 1,
      status: 1,
      source: 1,
      dietMealId: 1,
      portionFraction: 1,
      'totals.calories': 1,
    })
    .lean<ProgressFoodLog[]>();
}

type ProgressDietVersion = Pick<IDietPlan, 'activeFrom' | 'activeTo' | 'dayTypes' | 'meals'>;

/** As versões da dieta que valeram em algum dia do intervalo (qualquer status), numa consulta. */
async function dietVersionsBetween(user: TargetUser, from: LocalDate, to: LocalDate): Promise<ProgressDietVersion[]> {
  const versions = await DietPlanModel.find({ userId: toObjectId(user._id), activeFrom: { $lte: to } })
    .select({ activeFrom: 1, activeTo: 1, dayTypes: 1, meals: 1 })
    .sort({ activeFrom: 1 })
    .lean<ProgressDietVersion[]>();
  return versions.filter(version => !version.activeTo || version.activeTo > from);
}

interface StackDoc {
  supplementStack?: IUserSupplement[];
  supplementStackHistory?: IUserSupplementPeriod[];
}

type ProgressSupplementLog = Pick<
  ISupplementLog,
  'supplementId' | 'supplementName' | 'logDate' | 'consumedCount' | 'snapshotDosage' | 'snapshotDailyTargetCount'
>;

/** Meta de doses de um registro: a do snapshot; sem snapshot, a do stack atual; sem nada, 1. */
function doseTargetOf(log: ProgressSupplementLog, stack: ReadonlyMap<string, IUserSupplement>): number {
  const fromSnapshot = getRemovedSupplementDailyTargetCount(log);
  if (fromSnapshot !== null) return fromSnapshot;
  const item = stack.get(log.supplementId);
  return item ? getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount) : 1;
}

export interface ProgressExtras {
  mealRhythm: MealRhythm;
  dietAdherence: ReturnType<typeof dietAdherenceSummary> | null;
  blendCaloriesShare: number | null;
  supplements: { stackSize: number; items: ReturnType<typeof supplementDaySeries> };
  /** CP-N4.4 — o plano da dieta e as marcações de CADA dia com dieta (o Mapa da dieta do relatório). */
  dietDays: DietAdherenceDayInput[];
}

/**
 * CP-N4.2 — O que o Progresso precisa além do getHistory, de `from` a `to`
 * (já cortado pelo plano). CP-N4.4: exportada para o relatório semanal (as
 * MESMAS regras do Progresso, sem corte: `oldestReadable` null). A sequência de cada suplemento olha até
 * SUPPLEMENT_STREAK_LOOKBACK_DAYS para trás, mas nunca antes do que o plano
 * deixa ver (`oldestReadable`).
 */
export async function progressExtrasBetween(
  user: TargetUser,
  from: LocalDate,
  to: LocalDate,
  today: LocalDate,
  oldestReadable: LocalDate | null,
  now: Date
): Promise<ProgressExtras> {
  const lookback = addDays(today, 1 - SUPPLEMENT_STREAK_LOOKBACK_DAYS);
  const streakFrom = oldestReadable && oldestReadable > lookback ? oldestReadable : lookback;
  const logsFrom = streakFrom < from ? streakFrom : from;

  const [foodLogs, versions, stackDoc, supplementLogs] = await Promise.all([
    progressFoodLogsBetween(user, from, to),
    dietVersionsBetween(user, from, to),
    UserModel.findById(user._id).select({ supplementStack: 1, supplementStackHistory: 1 }).lean<StackDoc>(),
    SupplementLogModel.find({ userId: toObjectId(user._id), logDate: { $gte: logsFrom, $lte: to } })
      .select({ supplementId: 1, supplementName: 1, logDate: 1, consumedCount: 1, snapshotDosage: 1, snapshotDailyTargetCount: 1 })
      .lean<ProgressSupplementLog[]>(),
  ]);

  // Ritmo: as mesmas entradas de antes (sem 'skipped').
  const counted = foodLogs.filter(log => !NOT_COUNTED_STATUSES.includes(log.status));
  const mealRhythm = buildMealRhythm(counted satisfies MealRhythmEntry[], user.timezone, today);

  // Blends: kcal por origem dos registros que somam.
  const caloriesBySource: Record<string, number> = {};
  for (const log of counted) {
    caloriesBySource[log.source] = (caloriesBySource[log.source] ?? 0) + (log.totals?.calories ?? 0);
  }

  // Minha dieta: a versão e o tipo de dia de CADA dia (grátis: all_days).
  const isPro = getEntitlement(user).isPro;
  const logsByDay = new Map<string, DietAdherenceMarkLike[]>();
  for (const log of foodLogs) {
    const list = logsByDay.get(log.localDate) ?? [];
    list.push(log as DietAdherenceMarkLike);
    logsByDay.set(log.localDate, list);
  }
  const dietDays: DietAdherenceDayInput[] = [];
  if (versions.length > 0) {
    for (const localDate of localDateRange(from, to)) {
      const version = dietVersionOn(versions, localDate);
      if (!version) continue;
      dietDays.push({ localDate, ...dietDayPlan(version, localDate, isPro), logs: logsByDay.get(localDate) ?? [] });
    }
  }
  const dietAdherence =
    dietDays.length === 0 ? null : dietAdherenceSummary(dietDays, { today, nowMinutes: localMinutesOfDay(now, user.timezone) });

  // Suplementos: período no stack (histórico) + registros.
  const stack = await ensureStackAddedAt(toObjectId(user._id), stackDoc?.supplementStack ?? [], today);
  const stackById = new Map(stack.map(item => [item.supplementId, item]));
  const doses: SupplementDoseLog[] = supplementLogs.map(log => ({
    supplementId: log.supplementId,
    logDate: log.logDate as LocalDate,
    consumedCount: getSupplementConsumedCount(log),
    targetCount: doseTargetOf(log, stackById),
    name: log.supplementName,
  }));
  const items = supplementDaySeries({
    periods: stackPeriods(stack, stackDoc?.supplementStackHistory ?? []),
    logs: doses,
    span: { from, to },
    today,
    streakFrom,
  });

  return {
    mealRhythm,
    dietAdherence,
    blendCaloriesShare: blendCaloriesShare(caloriesBySource),
    supplements: { stackSize: stack.filter(item => item.isActive).length, items },
    dietDays,
  };
}

/** A aderência do período sem a lista por dia (ela vai em cada `days[i]`). */
function adherenceForResponse(summary: NonNullable<ProgressExtras['dietAdherence']>) {
  const { days: _days, ...rest } = summary;
  return rest;
}

/**
 * GET /nutrition/history — o histórico que o PLANO deixa ver, com o ritmo das
 * refeições. O grátis recebe só os últimos FREE_HISTORY_DAYS dias (contando
 * hoje, no fuso da conta): o pedido é CORTADO, não recusado, e `lockedBefore`
 * diz a partir de onde há dados. Pedido inteiro fora do limite → `days` vazio.
 * CP-N4.2: + dietAdherence, blendCaloriesShare e supplements (todos opcionais
 * no contrato; o pedido inteiro bloqueado não leva nenhum).
 */
export async function getPlanHistory(
  user: TargetUser,
  from: LocalDate,
  to: LocalDate,
  now: Date
): Promise<NutritionHistoryResponse> {
  const today = todayLocalDateKey(user.timezone, now);
  const window = planHistoryWindow(user, from, now);
  const lockedBefore = window.lockedBefore;

  if (lockedBefore && to < lockedBefore) {
    return {
      from,
      to,
      days: [],
      summary: {
        loggedDays: 0,
        goalHitDays: 0,
        totals: { ...ZERO_TOTALS },
        averages: null,
        hydration: summarizeHydration([]),
        mealRhythm: buildMealRhythm([], user.timezone, today),
      },
      lockedBefore,
    };
  }

  const [history, extras] = await Promise.all([
    getHistory(user, window.from, to),
    progressExtrasBetween(user, window.from, to, today, window.oldestReadable, now),
  ]);
  const adherenceByDay = new Map((extras.dietAdherence?.days ?? []).map(day => [day.localDate, day]));
  return {
    ...history,
    days: history.days.map(day => {
      const adherence = adherenceByDay.get(day.localDate);
      return adherence ? { ...day, dietAdherence: { planned: adherence.planned, followed: adherence.followed } } : day;
    }),
    summary: {
      ...history.summary,
      mealRhythm: extras.mealRhythm,
      ...(extras.dietAdherence && { dietAdherence: adherenceForResponse(extras.dietAdherence) }),
      blendCaloriesShare: extras.blendCaloriesShare,
      supplements: extras.supplements,
    },
    ...(lockedBefore && { lockedBefore }),
  };
}
