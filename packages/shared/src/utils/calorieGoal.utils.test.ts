// CP-N1.1 — getCalorieGoalXpRange movida da API para o shared sem mudar a
// lógica: mesmos resultados de antes (os testes da API em
// weightLossGoal.utils.test.ts continuam rodando pela reexportação).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { USER_GOAL_VALUES } from '../schemas/user';
import {
  WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO,
  WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO,
  getCalorieGoalXpRange,
  isWithinCalorieGoalXpRange,
} from './calorieGoal.utils';

describe('CP-N1.1 — regra de "meta de calorias batida" no shared', () => {
  it('WeightLoss: faixa 90–100% da meta', () => {
    assert.equal(WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO, 0.9);
    assert.equal(WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO, 1);
    const range = getCalorieGoalXpRange('WeightLoss', 1500);
    assert.deepEqual(range, { min: 1350, max: 1500 });
    assert.equal(isWithinCalorieGoalXpRange(1349, range), false);
    assert.equal(isWithinCalorieGoalXpRange(1350, range), true);
    assert.equal(isWithinCalorieGoalXpRange(1500, range), true);
    assert.equal(isWithinCalorieGoalXpRange(1501, range), false);
  });

  it('outros goals (e goal ausente): chegar à meta, sem teto', () => {
    for (const goal of [...USER_GOAL_VALUES.filter(value => value !== 'WeightLoss'), null, undefined]) {
      const range = getCalorieGoalXpRange(goal, 1500);
      assert.deepEqual(range, { min: 1500 }, String(goal));
      assert.equal(isWithinCalorieGoalXpRange(1499, range), false);
      assert.equal(isWithinCalorieGoalXpRange(1500, range), true);
      assert.equal(isWithinCalorieGoalXpRange(9000, range), true);
    }
  });
});
