// CP-N1.1 — Formatos do contador de calorias: limites, unidades, datas,
// clientRequestId, roundNutrient/sumNutrients e o aviso de macros.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FOOD_LOG_STATUSES, FOOD_UNITS, MEAL_SLOTS } from '../calorieCounter';
import {
  NUTRIENT_LIMITS,
  createFoodLogSchema,
  foodLogItemSchema,
  foodLogSchema,
  hasMacroCalorieMismatch,
  nutritionDaySchema,
  roundNutrient,
  sumNutrients,
  updateFoodLogSchema,
  stripFloatNoise,
} from './nutrition';

const UUID = '3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const ITEM = { name: 'Arroz', quantity: 100, unit: 'g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };
const VALID = { localDate: '2026-12-08', mealSlot: 'lunch', clientRequestId: UUID, items: [ITEM] };

function issuesOf(result: { success: boolean; error?: { issues: Array<{ path: Array<string | number>; message: string }> } }) {
  return result.success ? [] : (result.error?.issues ?? []).map(issue => issue.path.join('.'));
}

describe('CP-N1.1 — listas', () => {
  it('refeições, status e unidades fechados', () => {
    assert.deepEqual([...MEAL_SLOTS], ['breakfast', 'morning_snack', 'lunch', 'afternoon_snack', 'dinner', 'supper', 'other']);
    assert.deepEqual([...FOOD_LOG_STATUSES], ['eaten', 'skipped', 'deviated']);
    assert.deepEqual([...FOOD_UNITS], ['g', 'ml', 'oz', 'fl_oz', 'cup', 'tbsp', 'tsp', 'unit', 'slice', 'serving']);
  });
});

describe('CP-N1.1 — roundNutrient e sumNutrients', () => {
  it('1 casa decimal, sem erro de ponto flutuante', () => {
    assert.equal(roundNutrient(0.1 + 0.2), 0.3);
    assert.equal(roundNutrient(1.45), 1.5);
    assert.equal(roundNutrient(2.25), 2.3);
    assert.equal(roundNutrient(1.04), 1);
    assert.equal(roundNutrient(130), 130);
    assert.equal(roundNutrient(4999.96), 5000);
  });

  it('sem -0 e simétrico nos negativos (o "quanto falta" pode passar da meta)', () => {
    assert.ok(Object.is(roundNutrient(-0), 0));
    assert.ok(Object.is(roundNutrient(-0.04), 0));
    assert.equal(roundNutrient(-1.45), -1.5);
    assert.equal(roundNutrient(-12.34), -12.3);
  });

  it('valor não finito lança', () => {
    assert.throws(() => roundNutrient(Number.NaN), RangeError);
    assert.throws(() => roundNutrient(Number.POSITIVE_INFINITY), RangeError);
  });

  it('totais = soma dos itens arredondada (0,1 + 0,2 = 0,3)', () => {
    const totals = sumNutrients([
      { calories: 0.1, protein: 0.1, carbs: 0.1, fat: 0.1 },
      { calories: 0.2, protein: 0.2, carbs: 0.2, fat: 0.2 },
    ]);
    assert.deepEqual(totals, { calories: 0.3, protein: 0.3, carbs: 0.3, fat: 0.3 });
    assert.deepEqual(sumNutrients([]), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('CP-N3.3 (auditoria) — stripFloatNoise (regra única do lixo binário)', () => {
  it('tira o lixo de ponto flutuante sem mudar valores exatos', () => {
    assert.equal(stripFloatNoise(0.1 + 0.2), 0.3);
    assert.equal(stripFloatNoise(1.45 * 10), 14.5);
    assert.equal(stripFloatNoise(150), 150);
  });
});

describe('CP-N1.1 — hasMacroCalorieMismatch (±15%, aviso)', () => {
  it('dentro da tolerância → false', () => {
    // 10×4 + 20×4 + 5×9 = 165
    assert.equal(hasMacroCalorieMismatch({ calories: 165, protein: 10, carbs: 20, fat: 5 }), false);
    assert.equal(hasMacroCalorieMismatch({ calories: 190, protein: 10, carbs: 20, fat: 5 }), false); // 13%
  });

  it('fora da tolerância → true', () => {
    assert.equal(hasMacroCalorieMismatch({ calories: 300, protein: 10, carbs: 20, fat: 5 }), true);
    assert.equal(hasMacroCalorieMismatch({ calories: 100, protein: 10, carbs: 20, fat: 5 }), true);
  });

  it('item pequeno: diferença de até 10 kcal nunca avisa; tudo zero → false', () => {
    assert.equal(hasMacroCalorieMismatch({ calories: 2, protein: 0.3, carbs: 0, fat: 0 }), false);
    assert.equal(hasMacroCalorieMismatch({ calories: 0, protein: 0, carbs: 0, fat: 0 }), false);
  });

  it('CP-N2.2: só calorias (três macros em zero) → false; com qualquer macro a regra vale', () => {
    assert.equal(hasMacroCalorieMismatch({ calories: 800, protein: 0, carbs: 0, fat: 0 }), false);
    assert.equal(hasMacroCalorieMismatch({ calories: 800, protein: 1, carbs: 0, fat: 0 }), true);
    assert.equal(hasMacroCalorieMismatch({ calories: 800, protein: 0, carbs: 1, fat: 0 }), true);
    assert.equal(hasMacroCalorieMismatch({ calories: 800, protein: 0, carbs: 0, fat: 1 }), true);
    assert.equal(hasMacroCalorieMismatch({ calories: 0, protein: 20, carbs: 0, fat: 0 }), true);
  });
});

describe('CP-N1.1 — createFoodLogSchema', () => {
  it('registro válido; clientRequestId sai em minúsculas', () => {
    const parsed = createFoodLogSchema.safeParse({ ...VALID, clientRequestId: UUID.toUpperCase() });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.equal(parsed.data.clientRequestId, UUID);
  });

  it('totais, source, status e nota enviados pelo app são descartados', () => {
    const parsed = createFoodLogSchema.safeParse({
      ...VALID,
      totals: { calories: 9999, protein: 0, carbs: 0, fat: 0 },
      source: 'photo_ai',
      status: 'skipped',
      note: 'texto livre',
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.deepEqual(Object.keys(parsed.data).sort(), ['clientRequestId', 'items', 'localDate', 'mealSlot']);
    }
  });

  it('clientRequestId que não é UUID → recusa', () => {
    for (const clientRequestId of ['', 'abc', '123', undefined]) {
      assert.deepEqual(issuesOf(createFoodLogSchema.safeParse({ ...VALID, clientRequestId })), ['clientRequestId']);
    }
  });

  it('datas: só YYYY-MM-DD de dia que existe', () => {
    for (const localDate of ['2026-02-31', '2026-13-01', '2026-1-5', '2026-12-08T00:00:00Z', '', undefined]) {
      assert.deepEqual(issuesOf(createFoodLogSchema.safeParse({ ...VALID, localDate })), ['localDate'], String(localDate));
    }
    assert.equal(createFoodLogSchema.safeParse({ ...VALID, localDate: '2028-02-29' }).success, true);
  });

  it('mealSlot fora da lista → recusa', () => {
    assert.deepEqual(issuesOf(createFoodLogSchema.safeParse({ ...VALID, mealSlot: 'brunch' })), ['mealSlot']);
  });

  it('itens: de 1 a 50', () => {
    assert.deepEqual(issuesOf(createFoodLogSchema.safeParse({ ...VALID, items: [] })), ['items']);
    const max = Array.from({ length: NUTRIENT_LIMITS.itemsPerLogMax }, () => ITEM);
    assert.equal(createFoodLogSchema.safeParse({ ...VALID, items: max }).success, true);
    assert.deepEqual(issuesOf(createFoodLogSchema.safeParse({ ...VALID, items: [...max, ITEM] })), ['items']);
  });
});

describe('CP-N1.1 — foodLogItemSchema (limites)', () => {
  const ok = (patch: Record<string, unknown>) => foodLogItemSchema.safeParse({ ...ITEM, ...patch }).success;

  it('kcal 0–5000; proteína/carbo/gordura 0–500 g', () => {
    assert.equal(ok({ calories: 0 }), true);
    assert.equal(ok({ calories: 5000 }), true);
    assert.equal(ok({ calories: 5000.1 }), false);
    assert.equal(ok({ calories: -1 }), false);
    for (const key of ['protein', 'carbs', 'fat']) {
      assert.equal(ok({ [key]: 500 }), true, key);
      assert.equal(ok({ [key]: 500.1 }), false, key);
      assert.equal(ok({ [key]: -0.1 }), false, key);
    }
  });

  it('número não finito, texto ou ausente → recusa', () => {
    assert.equal(ok({ calories: Number.POSITIVE_INFINITY }), false);
    assert.equal(ok({ calories: Number.NaN }), false);
    assert.equal(ok({ calories: '130' }), false);
    assert.equal(foodLogItemSchema.safeParse({ name: 'X', protein: 1, carbs: 1, fat: 1 }).success, false);
  });

  it('nome: 1–80 caracteres depois do trim; controle/marcação viram espaço', () => {
    assert.equal(ok({ name: 'a'.repeat(80) }), true);
    assert.equal(ok({ name: 'a'.repeat(81) }), false);
    assert.equal(ok({ name: '   ' }), false);
    assert.equal(ok({ name: '' }), false);
    const parsed = foodLogItemSchema.safeParse({ ...ITEM, name: '  Pão\tde <b>queijo</b>  ' });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.equal(parsed.data.name, 'Pão de queijo');
  });

  it('quantidade > 0 e ≤ 10000; unidade da lista', () => {
    assert.equal(ok({ quantity: 10_000 }), true);
    assert.equal(ok({ quantity: 10_000.1 }), false);
    assert.equal(ok({ quantity: 0 }), false);
    assert.equal(ok({ quantity: undefined, unit: undefined }), true);
    for (const unit of FOOD_UNITS) assert.equal(ok({ unit }), true, unit);
    assert.equal(ok({ unit: 'kg' }), false);
  });

  it('ids reservados: userFoodId é ObjectId; ids da dieta sem texto livre', () => {
    assert.equal(ok({ userFoodId: '665f1b2c3d4e5f6a7b8c9d0e' }), true);
    assert.equal(ok({ userFoodId: 'abc' }), false);
    assert.equal(ok({ dietMealId: 'meal_1', dietOptionId: 'a' }), true);
    assert.equal(ok({ dietMealId: 'café da manhã' }), false);
  });
});

describe('CP-N1.1 — updateFoodLogSchema', () => {
  it('pelo menos um campo; source/status/totais descartados', () => {
    assert.equal(updateFoodLogSchema.safeParse({}).success, false);
    assert.equal(updateFoodLogSchema.safeParse({ source: 'manual', totals: {} }).success, false);
    const parsed = updateFoodLogSchema.safeParse({ mealSlot: 'dinner', status: 'skipped' });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.deepEqual(parsed.data, { mealSlot: 'dinner' });
  });

  it('items, se vier, segue as mesmas regras', () => {
    assert.equal(updateFoodLogSchema.safeParse({ items: [] }).success, false);
    assert.equal(updateFoodLogSchema.safeParse({ items: [ITEM] }).success, true);
  });
});

describe('CP-N1.1 — formatos de resposta', () => {
  const LOG = {
    id: '665f1b2c3d4e5f6a7b8c9d0e',
    localDate: '2026-12-08',
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ ...ITEM, id: '665f1b2c3d4e5f6a7b8c9d0f' }],
    totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    clientRequestId: UUID,
    blendLogId: null,
    macroMismatch: false,
    createdAt: '2026-12-08T15:00:00.000Z',
    updatedAt: '2026-12-08T15:00:00.000Z',
  };
  const TARGETS = {
    localDate: '2026-12-08',
    calories: 2000,
    protein: 150,
    carbs: 200.3,
    fat: 66.7,
    hydrationMl: 2500,
    goal: 'WeightLoss',
    source: 'user_profile',
    resolution: 'day',
  };

  it('foodLogSchema aceita o registro e recusa status/source fora da lista', () => {
    assert.equal(foodLogSchema.safeParse(LOG).success, true);
    assert.equal(foodLogSchema.safeParse({ ...LOG, status: 'eaten-ish' }).success, false);
  });

  it('nutritionDaySchema (CP-N1.3): carbo sempre número, com água e suplementos do dia', () => {
    const day = {
      localDate: '2026-12-08',
      logs: [LOG],
      totals: LOG.totals,
      targets: TARGETS,
      remaining: { calories: 1870, protein: 147.3, carbs: 172.3, fat: 66.4 },
      calorieGoal: { hit: false, range: { min: 1800, max: 2000 } },
      hydration: { totalMl: 750, targetMl: 2500, remainingMl: 1750, goalHit: false },
      supplements: { taken: 2, planned: 3 },
    };
    assert.equal(nutritionDaySchema.safeParse(day).success, true);
    // carbo null deixou de ser aceito (o servidor sempre preenche).
    assert.equal(nutritionDaySchema.safeParse({ ...day, targets: { ...TARGETS, carbs: null } }).success, false);
    assert.equal(nutritionDaySchema.safeParse({ ...day, remaining: { ...day.remaining, carbs: null } }).success, false);
    // água e suplementos são obrigatórios na resposta.
    const { hydration: _hydration, ...withoutHydration } = day;
    assert.equal(nutritionDaySchema.safeParse(withoutHydration).success, false);
  });
});
