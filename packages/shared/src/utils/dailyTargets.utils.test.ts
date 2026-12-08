// CP-N1.3 — Função única das metas diárias.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAILY_CARB_TARGET_MAX } from '../schemas/user';
import {
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  deriveCarbTarget,
  deriveFatTarget,
  resolveDailyTargets,
} from './dailyTargets.utils';

describe('CP-N1.3 — resolveDailyTargets', () => {
  it('água padrão é 2500 ml (fonte única)', () => {
    assert.equal(DEFAULT_DAILY_HYDRATION_TARGET_ML, 2500);
  });

  it('gordura derivada: 30% das kcal ÷ 9, arredondada', () => {
    assert.equal(deriveFatTarget(2000), 67);
    assert.equal(deriveFatTarget(1800), 60);
    assert.equal(deriveFatTarget(15000), 500);
  });

  it('carbo derivado: o que sobra das kcal depois de proteína e gordura', () => {
    // (2000 − 150×4 − 67×9) ÷ 4 = 199,25 → 199
    assert.equal(deriveCarbTarget(2000, 150, 67), 199);
    // (2500 − 180×4 − 70×9) ÷ 4 = 287,5 → 288
    assert.equal(deriveCarbTarget(2500, 180, 70), 288);
  });

  it('carbo que daria negativo vira 0 (nunca negativo, sem -0)', () => {
    // 1200 − 300×4 − 40×9 = −360
    const carbs = deriveCarbTarget(1200, 300, 40);
    assert.equal(carbs, 0);
    assert.ok(Object.is(carbs, 0));
    // resto que arredonda para −0
    assert.ok(Object.is(deriveCarbTarget(1000, 250, 0.1), 0));
  });

  it('carbo derivado fica dentro do teto do schema', () => {
    assert.equal(deriveCarbTarget(15000, 10, 0), DAILY_CARB_TARGET_MAX);
  });

  it('conta sem carbo, gordura e água: tudo derivado, gordura antes do carbo', () => {
    const resolved = resolveDailyTargets({ dailyCalorieTarget: 2000, dailyProteinTarget: 150 });
    assert.deepEqual(resolved, {
      calories: 2000,
      protein: 150,
      carbs: 199,
      fat: 67,
      hydrationMl: 2500,
      derived: { carbs: true, fat: true, hydration: true },
    });
  });

  it('carbo derivado usa a gordura SALVA quando existe', () => {
    const resolved = resolveDailyTargets({ dailyCalorieTarget: 2000, dailyProteinTarget: 150, dailyFatTarget: 40 });
    // (2000 − 600 − 360) ÷ 4 = 260
    assert.equal(resolved.carbs, 260);
    assert.equal(resolved.fat, 40);
    assert.deepEqual(resolved.derived, { carbs: true, fat: false, hydration: true });
  });

  it('valores salvos ficam intactos (inclusive 0)', () => {
    const resolved = resolveDailyTargets({
      dailyCalorieTarget: 2200,
      dailyProteinTarget: 160,
      dailyCarbTarget: 0,
      dailyFatTarget: 80,
      dailyHydrationTarget: 3000,
    });
    assert.deepEqual(resolved, {
      calories: 2200,
      protein: 160,
      carbs: 0,
      fat: 80,
      hydrationMl: 3000,
      derived: { carbs: false, fat: false, hydration: false },
    });
  });

  it('null conta como ausente (documento lido sem o campo)', () => {
    const resolved = resolveDailyTargets({
      dailyCalorieTarget: 2000,
      dailyProteinTarget: 150,
      dailyCarbTarget: null,
      dailyFatTarget: null,
      dailyHydrationTarget: null,
    });
    assert.deepEqual(resolved.derived, { carbs: true, fat: true, hydration: true });
    assert.equal(resolved.carbs, 199);
  });
});
