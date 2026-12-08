// apps/api/src/services/nutrition.service.ts
// CP-N1.1 — Serviço ÚNICO de leitura do contador de calorias: dia, histórico
// e metas. Fonte única de calorias e macros: o FoodLog (blends entram no
// CP-N1.2; água e suplementos no CP-N1.3).
//
// • Tudo por localDate GRAVADO no registro (índice userId+localDate), nunca
//   por createdAt nem $dateToString.
// • Registros com status 'skipped' (refeição da dieta pulada, blocos
//   seguintes) aparecem na lista do dia mas NÃO somam nos totais.
// • Sem limite de plano aqui (o limite do grátis é do CP-N7.2).

import {
  getCalorieGoalXpRange,
  isWithinCalorieGoalXpRange,
  localDateRange,
  roundNutrient,
  sumNutrients,
  type LocalDate,
  type NutrientTotals,
  type NutritionDayResponse,
  type NutritionHistoryResponse,
  type NutritionTargets,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { FoodLogModel, type IFoodLog } from '../models/FoodLog';
import { getTargetsForDate, getTargetsForDates, type TargetUser } from './dailyTarget.service';
import { serializeFoodLog } from './foodLog.service';

/** Status que não somam nas calorias do dia. */
const NOT_COUNTED_STATUSES: ReadonlyArray<IFoodLog['status']> = ['skipped'];

const ZERO_TOTALS: NutrientTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };

function toObjectId(id: TargetUser['_id']): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

function calorieGoalFor(targets: NutritionTargets, user: TargetUser, totalCalories: number) {
  // Goal do próprio dia (gravado na meta); meta antiga sem goal usa o atual.
  const range = getCalorieGoalXpRange(targets.goal ?? user.goal, targets.calories);
  return { hit: isWithinCalorieGoalXpRange(totalCalories, range), range };
}

export async function getTargets(user: TargetUser, localDate: LocalDate): Promise<NutritionTargets> {
  return getTargetsForDate(user, localDate);
}

export async function getDay(user: TargetUser, localDate: LocalDate): Promise<NutritionDayResponse> {
  const [logs, targets] = await Promise.all([
    FoodLogModel.find({ userId: user._id, localDate })
      .sort({ createdAt: 1, _id: 1 })
      .lean<Array<IFoodLog & { _id: mongoose.Types.ObjectId }>>(),
    getTargetsForDate(user, localDate),
  ]);

  const totals = sumNutrients(logs.filter(log => !NOT_COUNTED_STATUSES.includes(log.status)).map(log => log.totals));
  const remainingOf = (target: number | null, total: number) => (target === null ? null : roundNutrient(target - total));

  return {
    localDate,
    logs: logs.map(serializeFoodLog),
    totals,
    targets,
    remaining: {
      calories: roundNutrient(targets.calories - totals.calories),
      protein: roundNutrient(targets.protein - totals.protein),
      carbs: remainingOf(targets.carbs, totals.carbs),
      fat: roundNutrient(targets.fat - totals.fat),
    },
    calorieGoal: calorieGoalFor(targets, user, totals.calories),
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

  const [aggregates, targetsByDay] = await Promise.all([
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
  ]);

  const byDay = new Map(aggregates.map(row => [row._id, row]));

  const items = days.map(localDate => {
    const row = byDay.get(localDate);
    const totals = row ? sumNutrients([row]) : ZERO_TOTALS;
    const targets = targetsByDay.get(localDate);
    if (!targets) throw new Error('getHistory: missing targets for a day of the range');
    return {
      localDate,
      logCount: row?.logCount ?? 0,
      totals: { ...totals },
      targets,
      calorieGoal: { hit: calorieGoalFor(targets, user, totals.calories).hit },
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
    },
  };
}
