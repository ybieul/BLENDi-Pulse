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

import {
  buildMealRhythm,
  calorieFloorFor,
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

import { FoodLogModel, type IFoodLog } from '../models/FoodLog';
import { HydrationLogModel } from '../models/HydrationLog';
import { SupplementLogModel, type ISupplementLog } from '../models/SupplementLog';
import { UserModel, type IUserSupplement } from '../models/User';
import { getRemovedSupplementDailyTargetCount, getSupplementDailyTargetCount } from '../utils/supplementProgress.utils';
import { planHistoryWindow } from '../utils/planHistory.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { getTargetsForDate, getTargetsForDates, type TargetUser } from './dailyTarget.service';
import { serializeFoodLog } from './foodLog.service';
import { findHydrationEntriesForDay, sumHydrationByDay } from './hydration.service';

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
      goalHit: targets.hydrationMl > 0 && hydrationTotalMl >= targets.hydrationMl,
      entries: hydrationEntries.map(entry => ({
        id: String(entry._id),
        amountMl: entry.amountMl,
        createdAt: new Date(entry.createdAt).toISOString(),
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

/** Ritmo das refeições do intervalo. Só data, hora e status saem do banco. */
async function mealRhythmBetween(user: TargetUser, from: LocalDate, to: LocalDate, today: LocalDate): Promise<MealRhythm> {
  const logs = await FoodLogModel.find({
    userId: toObjectId(user._id),
    localDate: { $gte: from, $lte: to },
    status: { $nin: NOT_COUNTED_STATUSES },
  })
    .select({ localDate: 1, createdAt: 1, clientMarkedAt: 1, status: 1 })
    .lean<MealRhythmEntry[]>();
  return buildMealRhythm(logs, user.timezone, today);
}

/**
 * GET /nutrition/history — o histórico que o PLANO deixa ver, com o ritmo das
 * refeições. O grátis recebe só os últimos FREE_HISTORY_DAYS dias (contando
 * hoje, no fuso da conta): o pedido é CORTADO, não recusado, e `lockedBefore`
 * diz a partir de onde há dados. Pedido inteiro fora do limite → `days` vazio.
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

  const [history, mealRhythm] = await Promise.all([
    getHistory(user, window.from, to),
    mealRhythmBetween(user, window.from, to, today),
  ]);
  return {
    ...history,
    summary: { ...history.summary, mealRhythm },
    ...(lockedBefore && { lockedBefore }),
  };
}
