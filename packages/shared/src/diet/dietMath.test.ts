// CP-N3.1 — Contas de unidade e de macros da dieta (tabela).
// Os esperados são LITERAIS conferidos à mão (não recalculados com as
// constantes): pegam regressão se uma conversão mudar.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  computeDayTotalsByDayType,
  computeDietPlanTotals,
  computeItemNutrients,
  computeMealTotals,
  computeOptionTotals,
  deriveDietFormat,
  localDateWeekday,
  parseLocalDate,
  resolveAmount,
  resolveDayType,
  resolveDayTypeIdForWeekday,
  resolveDayTypeWeekdays,
  type DietFood,
  type DietMealLike,
  type DietPlanLike,
  type FoodUnit,
} from '../index';

const SERVINGS = [
  { id: 'cup_cooked', grams: 160 },
  { id: 'glass', ml: 100 },
];

/** per_100g sem densidade nem peso. */
const G: DietFood = { base: 'per_100g', calories: 100, protein: 10, carbs: 20, fat: 5, servings: SERVINGS };
/** per_100g com densidade 0,5 g/ml e unidade de 25 g. */
const G_D: DietFood = { ...G, densityGPerMl: 0.5, unitWeightGrams: 25 };
/** per_100ml sem densidade nem peso. */
const M: DietFood = { base: 'per_100ml', calories: 50, protein: 3, carbs: 5, fat: 2, servings: SERVINGS };
/** per_100ml com densidade 1,03 e unidade (caixinha) de 200 g. */
const M_D: DietFood = { ...M, densityGPerMl: 1.03, unitWeightGrams: 200 };
/** per_unit sem peso. */
const U: DietFood = { base: 'per_unit', calories: 70, protein: 6, carbs: 0.5, fat: 5, servings: SERVINGS };
/** per_unit com peso de 50 g. */
const U_W: DietFood = { ...U, unitWeightGrams: 50 };
/** per_unit com peso de 50 g e densidade 0,8. */
const U_WD: DietFood = { ...U_W, densityGPerMl: 0.8 };

type Row = [string, number, FoodUnit, DietFood, string | undefined, Record<string, number> | string];

const close = (actual: number | undefined, expected: number, label: string) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-9, `${label}: ${actual} ≠ ${expected}`);

const TABLE: Row[] = [
  // per_100g, sem densidade nem peso
  ['g', 150, 'g', G, undefined, { grams: 150 }],
  ['oz', 2, 'oz', G, undefined, { grams: 56.699 }],
  ['ml sem densidade', 100, 'ml', G, undefined, 'needs_density'],
  ['fl oz sem densidade', 1, 'fl_oz', G, undefined, 'needs_density'],
  ['xícara sem densidade', 1, 'cup', G, undefined, 'needs_density'],
  ['colher de sopa sem densidade', 1, 'tbsp', G, undefined, 'needs_density'],
  ['colher de chá sem densidade', 1, 'tsp', G, undefined, 'needs_density'],
  ['unidade sem peso', 2, 'unit', G, undefined, 'needs_unit_weight'],
  ['fatia sem peso', 2, 'slice', G, undefined, 'needs_unit_weight'],
  ['porção em g', 1.5, 'serving', G, 'cup_cooked', { grams: 240 }],
  ['porção em ml sem densidade', 1, 'serving', G, 'glass', 'needs_density'],
  ['porção inexistente', 1, 'serving', G, 'nope', 'serving_not_found'],
  ['porção sem id', 1, 'serving', G, undefined, 'serving_not_found'],
  // per_100g, com densidade 0,5 e unidade 25 g
  ['ml com densidade', 100, 'ml', G_D, undefined, { ml: 100, grams: 50 }],
  ['xícara = 240 ml', 1, 'cup', G_D, undefined, { ml: 240, grams: 120 }],
  ['colher de sopa = 15 ml', 1, 'tbsp', G_D, undefined, { ml: 15, grams: 7.5 }],
  ['colher de chá = 5 ml', 1, 'tsp', G_D, undefined, { ml: 5, grams: 2.5 }],
  ['fl oz = 29,5735 ml', 1, 'fl_oz', G_D, undefined, { ml: 29.5735, grams: 14.78675 }],
  ['fatia com peso', 2, 'slice', G_D, undefined, { grams: 50 }],
  ['unidade com peso', 3, 'unit', G_D, undefined, { grams: 75 }],
  ['porção em ml com densidade', 1, 'serving', G_D, 'glass', { ml: 100, grams: 50 }],
  // per_100ml, sem densidade nem peso
  ['ml', 250, 'ml', M, undefined, { ml: 250 }],
  ['xícara', 1, 'cup', M, undefined, { ml: 240 }],
  ['fl oz', 2, 'fl_oz', M, undefined, { ml: 59.147 }],
  ['g sem densidade', 100, 'g', M, undefined, 'needs_density'],
  ['oz sem densidade', 1, 'oz', M, undefined, 'needs_density'],
  ['unidade sem peso', 1, 'unit', M, undefined, 'needs_unit_weight'],
  ['porção em g sem densidade', 1, 'serving', M, 'cup_cooked', 'needs_density'],
  ['porção em ml', 2, 'serving', M, 'glass', { ml: 200 }],
  ['unidade com peso e sem densidade', 1, 'unit', { ...M, unitWeightGrams: 200 }, undefined, 'needs_density'],
  // per_100ml, com densidade 1,03 e unidade 200 g
  ['g com densidade', 103, 'g', M_D, undefined, { grams: 103, ml: 100 }],
  ['unidade com peso e densidade', 1, 'unit', M_D, undefined, { grams: 200, ml: 194.17475728155338 }],
  // per_unit
  ['unidade (contagem)', 2, 'unit', U, undefined, { units: 2 }],
  ['fatia (contagem)', 2, 'slice', U, undefined, { units: 2 }],
  ['g sem peso', 100, 'g', U, undefined, 'needs_unit_weight'],
  ['ml sem peso', 100, 'ml', U, undefined, 'needs_unit_weight'],
  ['porção sem peso', 1, 'serving', U, 'cup_cooked', 'needs_unit_weight'],
  ['unidade com peso', 2, 'unit', U_W, undefined, { units: 2, grams: 100 }],
  ['g com peso', 75, 'g', U_W, undefined, { grams: 75, units: 1.5 }],
  ['ml com peso sem densidade', 100, 'ml', U_W, undefined, 'needs_density'],
  ['ml com peso e densidade', 100, 'ml', U_WD, undefined, { ml: 100, grams: 80, units: 1.6 }],
  // Quantidade, unidade e alimento inválidos
  ['quantidade 0', 0, 'g', G, undefined, 'invalid_quantity'],
  ['quantidade negativa', -1, 'g', G, undefined, 'invalid_quantity'],
  ['quantidade NaN', Number.NaN, 'g', G, undefined, 'invalid_quantity'],
  ['quantidade infinita', Number.POSITIVE_INFINITY, 'g', G, undefined, 'invalid_quantity'],
  ['quantidade acima do teto', 10_001, 'g', G, undefined, 'invalid_quantity'],
  ['quantidade no teto', 10_000, 'g', G, undefined, { grams: 10_000 }],
  ['unidade desconhecida', 1, 'kg' as FoodUnit, G, undefined, 'unit_not_applicable'],
  ['densidade 0 = sem densidade', 100, 'ml', { ...G, densityGPerMl: 0 }, undefined, 'needs_density'],
  ['densidade NaN = sem densidade', 100, 'ml', { ...G, densityGPerMl: Number.NaN }, undefined, 'needs_density'],
  ['peso 0 = sem peso', 1, 'unit', { ...G, unitWeightGrams: 0 }, undefined, 'needs_unit_weight'],
  ['macro NaN', 100, 'g', { ...G, protein: Number.NaN }, undefined, 'invalid_food'],
  ['macro negativo', 100, 'g', { ...G, fat: -1 }, undefined, 'invalid_food'],
  ['base desconhecida', 100, 'g', { ...G, base: 'per_kg' as DietFood['base'] }, undefined, 'invalid_food'],
  ['acima de 100 000 ml', 10_000, 'cup', M, undefined, 'amount_out_of_range'],
  ['abaixo de 0,1 g (arredonda para 0)', 0.04, 'g', G, undefined, 'amount_out_of_range'],
  ['0,06 g (arredonda para 0,1)', 0.06, 'g', G, undefined, { grams: 0.06 }],
];

describe('CP-N3.1 — resolveAmount (cada unidade × cada base)', () => {
  for (const [label, quantity, unit, food, servingId, expected] of TABLE) {
    it(`${food.base} · ${label}`, () => {
      const result = resolveAmount(quantity, unit, food, servingId);
      if (typeof expected === 'string') {
        assert.deepEqual(result, { ok: false, error: expected });
        return;
      }
      assert.equal(result.ok, true, JSON.stringify(result));
      if (!result.ok) return;
      const { ok: _ok, ...values } = result;
      assert.deepEqual(Object.keys(values).sort(), Object.keys(expected).sort());
      for (const [key, value] of Object.entries(expected)) close(values[key as keyof typeof values], value, key);
    });
  }
});

describe('CP-N3.1 — per_unit contado: gramas derivados são só informação', () => {
  const sweetener = { base: 'per_unit', calories: 0.4, protein: 0, carbs: 0.1, fat: 0, unitWeightGrams: 0.03 } as const;
  it('peso da unidade minúsculo não recusa "1 unidade" (gramas omitidos)', () => {
    assert.deepEqual(resolveAmount(1, 'unit', sweetener), { ok: true, units: 1 });
    const item = computeItemNutrients(sweetener, 1, 'unit');
    assert.equal(item.ok, true);
    if (item.ok) assert.equal(item.resolvedGrams, undefined);
  });
  it('gramas derivados acima do teto também são omitidos, a contagem vale', () => {
    const brick = { base: 'per_unit', calories: 1, protein: 0, carbs: 0, fat: 0, unitWeightGrams: 5000 } as const;
    assert.deepEqual(resolveAmount(100, 'unit', brick), { ok: true, units: 100 });
  });
});

describe('CP-N3.1 — computeItemNutrients (arredondamento por item)', () => {
  it('xícara com densidade: 240 ml = 120 g', () => {
    assert.deepEqual(computeItemNutrients(G_D, 1, 'cup'), {
      ok: true,
      calories: 120,
      protein: 12,
      carbs: 24,
      fat: 6,
      resolvedGrams: 120,
      resolvedMl: 240,
    });
  });

  it('2 oz: cada valor com 1 casa (56,699 g)', () => {
    assert.deepEqual(computeItemNutrients(G, 2, 'oz'), {
      ok: true,
      calories: 56.7,
      protein: 5.7,
      carbs: 11.3,
      fat: 2.8,
      resolvedGrams: 56.7,
    });
  });

  it('per_unit em contagem: sem gramas resolvidas', () => {
    assert.deepEqual(computeItemNutrients(U, 2, 'unit'), { ok: true, calories: 140, protein: 12, carbs: 1, fat: 10 });
  });

  it('per_unit em gramas: 75 g de unidade de 50 g = 1,5 unidade', () => {
    assert.deepEqual(computeItemNutrients(U_W, 75, 'g'), {
      ok: true,
      calories: 105,
      protein: 9,
      carbs: 0.8,
      fat: 7.5,
      resolvedGrams: 75,
    });
  });

  it('per_100ml em ml', () => {
    assert.deepEqual(computeItemNutrients(M, 250, 'ml'), {
      ok: true,
      calories: 125,
      protein: 7.5,
      carbs: 12.5,
      fat: 5,
      resolvedMl: 250,
    });
  });

  it('erro da conta passa adiante', () => {
    assert.deepEqual(computeItemNutrients(G, 1, 'cup'), { ok: false, error: 'needs_density' });
  });

  it('item acima do teto do FoodLog: exceeds_item_limits', () => {
    const oil: DietFood = { base: 'per_100g', calories: 900, protein: 0, carbs: 0, fat: 100 };
    assert.deepEqual(computeItemNutrients(oil, 556, 'g'), { ok: false, error: 'exceeds_item_limits' });
    assert.equal(computeItemNutrients(oil, 500, 'g').ok, true);
  });
});

const lookup = (entries: Record<string, DietFood>) => new Map(Object.entries(entries));

const FOOD_A = 'a'.repeat(24);
const FOOD_HALF_FAT = 'b'.repeat(24);
const FOOD_ARCHIVED = 'c'.repeat(24);
const FOOD_MISSING = 'd'.repeat(24);
const FOODS = lookup({
  [FOOD_A]: G,
  [FOOD_HALF_FAT]: { base: 'per_100g', calories: 0, protein: 0, carbs: 0, fat: 0.5 },
  [FOOD_ARCHIVED]: { ...U, archivedAt: '2026-12-01T00:00:00.000Z' },
});

describe('CP-N3.1 — totais', () => {
  it('opção com itens: soma os que dão conta, reporta os outros, nunca lança', () => {
    const result = computeOptionTotals(
      {
        items: [
          { kind: 'food', id: 'i1', userFoodId: FOOD_A, quantity: 150, unit: 'g' },
          { kind: 'total', id: 'i2', name: 'Frango', calories: 100, protein: 10, carbs: 10, fat: 2 },
          { kind: 'food', id: 'i3', userFoodId: FOOD_MISSING, quantity: 1, unit: 'g' },
          { kind: 'food', id: 'i4', userFoodId: FOOD_A, quantity: 1, unit: 'cup' },
          { kind: 'food', id: 'i5', userFoodId: FOOD_ARCHIVED, quantity: 1, unit: 'unit' },
        ],
      },
      FOODS
    );
    assert.equal(result.source, 'items');
    assert.deepEqual(result.totals, { calories: 320, protein: 31, carbs: 40.5, fat: 14.5 });
    assert.deepEqual(result.problems, [
      { itemIndex: 2, itemId: 'i3', userFoodId: FOOD_MISSING, unresolved: 'food_missing' },
      { itemIndex: 3, itemId: 'i4', userFoodId: FOOD_A, unresolved: 'needs_density' },
    ]);
    assert.deepEqual(result.archivedFoodIds, [FOOD_ARCHIVED]);
    assert.equal(result.items[4].foodArchived, true);
    assert.equal(result.items[4].ok, true);
  });

  it('arredonda por item, como o FoodLog (0,25 + 0,25 → 0,3 + 0,3 = 0,6)', () => {
    const half = { kind: 'food' as const, userFoodId: FOOD_HALF_FAT, quantity: 50, unit: 'g' as const };
    assert.deepEqual(computeOptionTotals({ items: [half, half] }, FOODS).totals, { calories: 0, protein: 0, carbs: 0, fat: 0.6 });
  });

  it('ObjectId (qualquer coisa com toString) acha o alimento', () => {
    const objectId = { toString: () => FOOD_A };
    const result = computeOptionTotals({ items: [{ kind: 'food', userFoodId: objectId, quantity: 100, unit: 'g' }] }, FOODS);
    assert.deepEqual(result.totals, { calories: 100, protein: 10, carbs: 20, fat: 5 });
  });

  it('opção com totais informados e opção vazia', () => {
    const stated = computeOptionTotals({ totals: { calories: 540, protein: 45, carbs: 60, fat: 15 } }, FOODS);
    assert.deepEqual([stated.source, stated.totals], ['totals', { calories: 540, protein: 45, carbs: 60, fat: 15 }]);
    const empty = computeOptionTotals({}, FOODS);
    assert.deepEqual([empty.source, empty.totals], ['empty', null]);
  });

  it('todos os itens com problema: zeros (não null) e a lista', () => {
    const result = computeOptionTotals({ items: [{ kind: 'food', userFoodId: FOOD_MISSING, quantity: 1, unit: 'g' }] }, FOODS);
    assert.deepEqual(result.totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
    assert.equal(result.problems.length, 1);
  });

  it('refeição: total pela opção de referência', () => {
    const meal: DietMealLike = {
      id: 'lunch',
      referenceOptionId: 'b',
      options: [
        { id: 'a', totals: { calories: 500, protein: 40, carbs: 50, fat: 10 } },
        { id: 'b', totals: { calories: 600, protein: 45, carbs: 60, fat: 15 } },
      ],
    };
    const result = computeMealTotals(meal, FOODS);
    assert.deepEqual(result.totals, { calories: 600, protein: 45, carbs: 60, fat: 15 });
    assert.equal(result.options.length, 2);
    assert.equal(computeMealTotals({ ...meal, referenceOptionId: 'zz' }, FOODS).totals, null);
  });
});

const TARGETS = { calories: 2000, protein: 150, carbs: 200, fat: 60 };
const REST_TARGETS = { calories: 1800, protein: 150, carbs: 150, fat: 60 };

const PLAN: DietPlanLike = {
  declaredTargets: TARGETS,
  dayTypes: [
    { id: 'all_days', weekdays: [] },
    { id: 'training', weekdays: [1, 3, 5] },
    { id: 'rest', weekdays: [7], declaredTargets: REST_TARGETS },
  ],
  meals: [
    {
      id: 'breakfast',
      referenceOptionId: 'a',
      options: [{ id: 'a', totals: { calories: 400, protein: 30, carbs: 40, fat: 10 } }],
    },
    {
      id: 'lunch',
      dayTypeIds: ['training'],
      referenceOptionId: 'a',
      options: [{ id: 'a', items: [{ kind: 'food', id: 'i', userFoodId: FOOD_A, quantity: 200, unit: 'g' }] }],
    },
    { id: 'snack', dayTypeIds: ['rest'], referenceOptionId: 'a', options: [{ id: 'a' }] },
  ],
};

describe('CP-N3.1 — dia por tipo de dia', () => {
  it('soma as refeições do tipo (dayTypeIds vazio = todos); metas ficam ao lado', () => {
    assert.deepEqual(computeDayTotalsByDayType(PLAN, FOODS), [
      {
        dayTypeId: 'all_days',
        mealIds: ['breakfast'],
        mealsTotals: { calories: 400, protein: 30, carbs: 40, fat: 10 },
        mealsComplete: true,
        declaredTargets: TARGETS,
        totals: { calories: 400, protein: 30, carbs: 40, fat: 10 },
        source: 'meals',
      },
      {
        dayTypeId: 'training',
        mealIds: ['breakfast', 'lunch'],
        mealsTotals: { calories: 600, protein: 50, carbs: 80, fat: 20 },
        mealsComplete: true,
        declaredTargets: TARGETS,
        totals: { calories: 600, protein: 50, carbs: 80, fat: 20 },
        source: 'meals',
      },
      {
        dayTypeId: 'rest',
        mealIds: ['breakfast', 'snack'],
        mealsTotals: { calories: 400, protein: 30, carbs: 40, fat: 10 },
        // CP-N3.4 — o lanche do descanso está vazio: a soma não vale como meta.
        mealsComplete: false,
        declaredTargets: REST_TARGETS,
        totals: { calories: 400, protein: 30, carbs: 40, fat: 10 },
        source: 'meals',
      },
    ]);
  });

  it('só metas (formato 1): o total do dia são as metas declaradas', () => {
    const plan: DietPlanLike = {
      declaredTargets: TARGETS,
      dayTypes: [{ id: 'all_days' }, { id: 'rest', weekdays: [6, 7], declaredTargets: REST_TARGETS }],
      meals: [{ id: 'm', referenceOptionId: 'a', options: [{ id: 'a' }] }],
    };
    const days = computeDayTotalsByDayType(plan, FOODS);
    assert.deepEqual(
      days.map(day => [day.dayTypeId, day.source, day.totals]),
      [
        ['all_days', 'declared_targets', TARGETS],
        ['rest', 'declared_targets', REST_TARGETS],
      ]
    );
  });

  it('sem metas e sem conteúdo: none; sem tipos de dia: o padrão', () => {
    const days = computeDayTotalsByDayType({ meals: [] }, FOODS);
    assert.deepEqual(days, [
      {
        dayTypeId: 'all_days',
        mealIds: [],
        mealsTotals: null,
        mealsComplete: false,
        declaredTargets: null,
        totals: null,
        source: 'none',
      },
    ]);
  });

  // CP-N3.4 (decisão 6) — a soma calculada só vale como meta com TODAS as
  // refeições do tipo de dia preenchidas e sem item fora da conta.
  describe('CP-N3.4 — mealsComplete', () => {
    const totalsOption = (calories: number) => ({ id: 'a', totals: { calories, protein: 10, carbs: 10, fat: 5 } });
    const complete = (plan: DietPlanLike) =>
      computeDayTotalsByDayType(plan, FOODS).map(day => [day.dayTypeId, day.mealsComplete] as const);

    it('todas as refeições com conteúdo: true', () => {
      const plan: DietPlanLike = {
        meals: [
          { id: 'm1', referenceOptionId: 'a', options: [totalsOption(300)] },
          {
            id: 'm2',
            referenceOptionId: 'a',
            options: [{ id: 'a', items: [{ kind: 'food', id: 'i', userFoodId: FOOD_A, quantity: 100, unit: 'g' }] }],
          },
        ],
      };
      assert.deepEqual(complete(plan), [['all_days', true]]);
    });

    it('uma refeição vazia: false (mas a soma das outras continua em mealsTotals)', () => {
      const plan: DietPlanLike = {
        meals: [
          { id: 'm1', referenceOptionId: 'a', options: [totalsOption(300)] },
          { id: 'm2', referenceOptionId: 'a', options: [{ id: 'a' }] },
        ],
      };
      const [day] = computeDayTotalsByDayType(plan, FOODS);
      assert.equal(day?.mealsComplete, false);
      assert.deepEqual(day?.mealsTotals, { calories: 300, protein: 10, carbs: 10, fat: 5 });
    });

    it('item com problema na opção de referência: false; problema só em outra opção: true', () => {
      const broken = { id: 'b', items: [{ kind: 'food' as const, id: 'x', userFoodId: FOOD_MISSING, quantity: 1, unit: 'g' as const }] };
      const withProblemInReference: DietPlanLike = {
        meals: [{ id: 'm1', referenceOptionId: 'b', options: [totalsOption(300), broken] }],
      };
      assert.deepEqual(complete(withProblemInReference), [['all_days', false]]);
      const withProblemElsewhere: DietPlanLike = {
        meals: [{ id: 'm1', referenceOptionId: 'a', options: [totalsOption(300), broken] }],
      };
      assert.deepEqual(complete(withProblemElsewhere), [['all_days', true]]);
    });

    it('opção de referência que não existe: false', () => {
      const plan: DietPlanLike = { meals: [{ id: 'm1', referenceOptionId: 'zz', options: [totalsOption(300)] }] };
      assert.deepEqual(complete(plan), [['all_days', false]]);
    });

    it('tipo de dia sem refeições: false (mesmo com metas declaradas)', () => {
      const plan: DietPlanLike = {
        declaredTargets: TARGETS,
        dayTypes: [{ id: 'all_days' }, { id: 'rest', weekdays: [7] }],
        meals: [{ id: 'm1', dayTypeIds: ['all_days'], referenceOptionId: 'a', options: [totalsOption(300)] }],
      };
      assert.deepEqual(complete(plan), [
        ['all_days', true],
        ['rest', false],
      ]);
    });
  });

  it('dia da semana ISO (1 = segunda … 7 = domingo) e tipo de dia da data', () => {
    assert.equal(localDateWeekday(parseLocalDate('1970-01-01')), 4);
    assert.equal(localDateWeekday(parseLocalDate('2026-12-14')), 1);
    assert.equal(localDateWeekday(parseLocalDate('2026-12-13')), 7);
    assert.equal(localDateWeekday(parseLocalDate('2026-12-19')), 6);
    assert.equal(resolveDayType(PLAN, parseLocalDate('2026-12-14')), 'training');
    assert.equal(resolveDayType(PLAN, parseLocalDate('2026-12-13')), 'rest');
    assert.equal(resolveDayType(PLAN, parseLocalDate('2026-12-15')), 'all_days');
    assert.equal(resolveDayTypeIdForWeekday([], 3), 'all_days');
    assert.deepEqual(resolveDayTypeWeekdays(PLAN.dayTypes), { all_days: [2, 4, 6], training: [1, 3, 5], rest: [7] });
  });
});

describe('CP-N3.1 — formato derivado', () => {
  const totalsOption = { id: 'a', totals: { calories: 1, protein: 1, carbs: 1, fat: 1 } };
  const itemsOption = { id: 'a', items: [{ kind: 'total' as const, calories: 1, protein: 1, carbs: 1, fat: 1 }] };
  const meal = (option: DietMealLike['options'][number]): DietMealLike => ({ id: 'm', referenceOptionId: 'a', options: [option] });

  it('cada formato e a mistura', () => {
    assert.equal(deriveDietFormat({ declaredTargets: TARGETS, meals: [meal({ id: 'a' })] }), 'goals_only');
    assert.equal(deriveDietFormat({ dayTypes: [{ id: 'all_days', declaredTargets: TARGETS }] }), 'goals_only');
    assert.equal(deriveDietFormat({ meals: [meal(totalsOption)] }), 'meal_totals');
    assert.equal(deriveDietFormat({ meals: [meal(itemsOption)] }), 'foods');
    assert.equal(deriveDietFormat({ declaredTargets: TARGETS, meals: [meal(itemsOption)] }), 'mixed');
    assert.equal(deriveDietFormat({ meals: [meal(totalsOption), meal(itemsOption)] }), 'mixed');
    assert.equal(deriveDietFormat({}), 'goals_only');
  });

  it('computeDietPlanTotals junta tudo', () => {
    const plan: DietPlanLike = {
      ...PLAN,
      meals: [
        ...(PLAN.meals ?? []),
        {
          id: 'dinner',
          referenceOptionId: 'a',
          options: [{ id: 'a', items: [{ kind: 'food', id: 'x', userFoodId: FOOD_MISSING, quantity: 1, unit: 'g' }] }],
        },
      ],
    };
    const result = computeDietPlanTotals(plan, FOODS);
    assert.equal(result.format, 'mixed');
    assert.equal(result.meals.length, 4);
    assert.deepEqual(result.problems, [
      { itemIndex: 0, itemId: 'x', userFoodId: FOOD_MISSING, unresolved: 'food_missing', optionId: 'a', mealId: 'dinner' },
    ]);
  });
});
