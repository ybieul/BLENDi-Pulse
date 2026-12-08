// packages/shared/src/utils/calorieGoal.utils.ts
// CP-N1.1 — Regra de "meta de calorias batida", movida da API
// (apps/api/src/utils/weightLossGoal.utils.ts, que a reexporta) sem mudar a
// lógica: o XP do blend, as missões e o contador de calorias usam a mesma.
//
// Regra antiga (todos os goals): vale quando o total do dia chega à meta — e
// também quando passa dela, sem teto. Para quem está em déficit (WeightLoss)
// isso premiava passar da meta. Para WeightLoss vale só com o total entre 90%
// e 100% da meta; os outros goals não mudam.

import { WEIGHT_LOSS_GOAL, type UserGoal } from '../schemas/user';

export const WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO = 0.9;
export const WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO = 1;

export interface CalorieGoalXpRange {
  min: number;
  /** Sem teto quando ausente. */
  max?: number;
}

export function getCalorieGoalXpRange(goal: UserGoal | null | undefined, dailyCalorieTarget: number): CalorieGoalXpRange {
  if (goal === WEIGHT_LOSS_GOAL) {
    return {
      min: dailyCalorieTarget * WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO,
      max: dailyCalorieTarget * WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO,
    };
  }

  return { min: dailyCalorieTarget };
}

export function isWithinCalorieGoalXpRange(total: number, range: CalorieGoalXpRange): boolean {
  return total >= range.min && (range.max === undefined || total <= range.max);
}
