// CP-N3.1 — Schemas de /user-foods, /saved-meals e /diet-plan: limites da
// decisão 7 nos dois lados da borda e integridade da dieta. Bordas com
// números LITERAIS conferidos à mão (pegam regressão se um limite mudar).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DIET_PLAN_BODY_MAX_BYTES,
  buildDietItemResponse,
  buildLargestDietPlanInput,
  computeOptionTotals,
  createSavedMealSchema,
  createUserFoodSchema,
  dietItemResponseSchema,
  dietPlanQuerySchema,
  normalizeFoodName,
  putDietPlanSchema,
  savedMealListQuerySchema,
  updateSavedMealSchema,
  updateUserFoodSchema,
  userFoodConsistencyIssues,
  userFoodListQuerySchema,
  type PutDietPlanInput,
} from '../index';

const FOOD_ID = 'a'.repeat(24);
const REQUEST_ID = '3f2a1c9e-1b2c-4d3e-8f90-1234567890ab';

const RICE = { name: 'Arroz  <b>branco</b>', base: 'per_100g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };

function paths(result: { success: boolean; error?: { issues: Array<{ path: Array<string | number> }> } }): string[] {
  // Sem repetir: o teto do campo e o teto da base podem apontar o mesmo caminho.
  return result.success ? [] : [...new Set((result.error?.issues ?? []).map(issue => issue.path.join('.')))];
}

function messages(result: { success: boolean; error?: { issues: Array<{ message: string }> } }): string[] {
  return result.success ? [] : (result.error?.issues ?? []).map(issue => issue.message);
}

const servings = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `s${index}`, label: `Porção ${index}`, grams: 10 }));

describe('CP-N3.1 — createUserFoodSchema', () => {
  it('aceita o mínimo, saneia o nome e põe os padrões', () => {
    const result = createUserFoodSchema.parse(RICE);
    assert.equal(result.name, 'Arroz branco');
    assert.equal(result.origin, 'manual');
    assert.deepEqual(result.servings, []);
  });

  it('porções: até 10, ids e rótulos sem repetir, grams OU ml', () => {
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, servings: servings(10) }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: servings(11) })), ['servings']);
    const dupId = [
      { id: 's', label: 'A', grams: 1 },
      { id: 's', label: 'B', grams: 1 },
    ];
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: dupId })), ['servings.1.id']);
    const dupLabel = [
      { id: 's1', label: 'Xícara', grams: 1 },
      { id: 's2', label: 'xicara', grams: 2 },
    ];
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: dupLabel })), ['servings.1.label']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: [{ id: 's', label: 'A', grams: 1, ml: 1 }] })), [
      'servings.0.grams',
    ]);
    // Sem nenhum dos dois: também não dá conta.
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: [{ id: 's', label: 'A' }] })), [
      'servings.0.grams',
      'servings.0',
    ]);
  });

  it('porção que não dá conta: ml em per_100g sem densidade', () => {
    const glass = [{ id: 'glass', label: 'Copo', ml: 200 }];
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: glass })), ['servings.0']);
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, densityGPerMl: 0.8, servings: glass }).success);
  });

  it('macros por 100 g: cada um ≤ 100, kcal ≤ 900, P + C + G ≤ 102', () => {
    const per100 = { name: 'X', base: 'per_100g', calories: 900, protein: 0, carbs: 0, fat: 100 };
    assert.ok(createUserFoodSchema.safeParse(per100).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...per100, calories: 901 })), ['calories']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...per100, fat: 101 })), ['fat']);
    assert.ok(createUserFoodSchema.safeParse({ ...per100, protein: 50, carbs: 50, fat: 2 }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...per100, protein: 50, carbs: 50, fat: 2.1 })), ['protein']);
  });

  it('per_100ml: teto × densidade máxima; com densidade, P + C + G ≤ 100 × densidade + 2', () => {
    const honey = { name: 'Mel', base: 'per_100ml', calories: 430, protein: 0, carbs: 115, fat: 0 };
    assert.ok(createUserFoodSchema.safeParse(honey).success);
    assert.ok(createUserFoodSchema.safeParse({ ...honey, densityGPerMl: 1.42 }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...honey, densityGPerMl: 1 })), ['protein']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...honey, carbs: 301 })), ['carbs']);
  });

  it('per_unit: tetos de um item do FoodLog (5000 kcal, 500 g)', () => {
    const pizza = { name: 'Pizza', base: 'per_unit', calories: 5000, protein: 500, carbs: 500, fat: 500 };
    assert.ok(createUserFoodSchema.safeParse(pizza).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...pizza, calories: 5001 })), ['calories']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...pizza, protein: 501 })), ['protein']);
  });

  it('densidade 0,1–3, peso da unidade (0, 5000], textos no teto', () => {
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, densityGPerMl: 0.1, unitWeightGrams: 5000 }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, densityGPerMl: 0.09 })), ['densityGPerMl']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, densityGPerMl: 3.01 })), ['densityGPerMl']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, unitWeightGrams: 0 })), ['unitWeightGrams']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, unitWeightGrams: 5001 })), ['unitWeightGrams']);
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, name: 'n'.repeat(80), brand: 'b'.repeat(60) }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, name: 'n'.repeat(81) })), ['name']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, brand: 'b'.repeat(61) })), ['brand']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, name: '<b></b>' })), ['name']);
    assert.equal(createUserFoodSchema.parse({ ...RICE, brand: '   ' }).brand, null);
  });

  it('clientRequestId opcional, minúsculo', () => {
    assert.equal(createUserFoodSchema.parse({ ...RICE, clientRequestId: REQUEST_ID.toUpperCase() }).clientRequestId, REQUEST_ID);
  });

  it('mensagens só com chaves errors.validation.*', () => {
    for (const message of messages(createUserFoodSchema.safeParse({ ...RICE, base: 'x', calories: -1, servings: servings(11) }))) {
      assert.match(message, /errors\.validation\./);
    }
  });
});

describe('CP-N3.1 — updateUserFoodSchema', () => {
  it('parcial; null apaga; base e origin não mudam; vazio recusa', () => {
    assert.ok(updateUserFoodSchema.safeParse({ calories: 120 }).success);
    assert.deepEqual(updateUserFoodSchema.parse({ densityGPerMl: null, brand: null }), { densityGPerMl: null, brand: null });
    assert.equal(updateUserFoodSchema.safeParse({ base: 'per_unit' }).success, false);
    assert.equal(updateUserFoodSchema.safeParse({ origin: 'ai', name: 'X' }).success, false);
    assert.equal(updateUserFoodSchema.safeParse({}).success, false);
  });

  it('coerência do documento mesclado (a API chama depois do merge)', () => {
    const merged = { base: 'per_100g' as const, calories: 100, protein: 1, carbs: 1, fat: 1, servings: [{ id: 'g', ml: 100 }] };
    assert.deepEqual(userFoodConsistencyIssues(merged), [{ path: ['servings', 0], message: 'errors.validation.invalid_option' }]);
    assert.deepEqual(userFoodConsistencyIssues({ ...merged, densityGPerMl: 1 }), []);
  });
});

describe('CP-N3.1 — GET /user-foods e /saved-meals (query)', () => {
  it('search normalizado, página e tamanho com padrão', () => {
    assert.deepEqual(userFoodListQuerySchema.parse({}), { page: 1, limit: 20 });
    assert.deepEqual(userFoodListQuerySchema.parse({ search: '  Pão-de-Açúcar ', page: '2', limit: '50' }), {
      search: 'pao de acucar',
      page: 2,
      limit: 50,
    });
    assert.equal(userFoodListQuerySchema.parse({ search: '  ' }).search, undefined);
    assert.ok(userFoodListQuerySchema.safeParse({ search: 'x'.repeat(80) }).success);
    for (const query of [{ search: 'x'.repeat(81) }, { search: ['a', 'b'] }, { limit: '51' }, { limit: '0' }, { page: '0' }, { page: 'x' }]) {
      assert.equal(userFoodListQuerySchema.safeParse(query).success, false, JSON.stringify(query));
    }
    assert.deepEqual(savedMealListQuerySchema.parse({ page: '3' }), { page: 3, limit: 20 });
  });

  it('normalizeFoodName: sem acento, minúsculas, espaços colapsados', () => {
    assert.equal(normalizeFoodName('  Requeijão   CREMOSO '), 'requeijao cremoso');
  });
});

const FOOD_ITEM = { kind: 'food', userFoodId: FOOD_ID, quantity: 100, unit: 'g' };
const TOTAL_ITEM = { kind: 'total', name: 'Frango', calories: 300, protein: 40, carbs: 0, fat: 10 };

describe('CP-N3.1 — refeições salvas', () => {
  it('itens: alimento OU total; porção exige servingId; até 30', () => {
    assert.ok(createSavedMealSchema.safeParse({ name: 'Café', items: [FOOD_ITEM, TOTAL_ITEM] }).success);
    assert.ok(createSavedMealSchema.safeParse({ name: 'Café', items: Array(30).fill(FOOD_ITEM) }).success);
    assert.deepEqual(paths(createSavedMealSchema.safeParse({ name: 'Café', items: Array(31).fill(FOOD_ITEM) })), ['items']);
    assert.deepEqual(paths(createSavedMealSchema.safeParse({ name: 'Café', items: [] })), ['items']);
    for (const item of [
      { ...FOOD_ITEM, calories: 10 },
      { ...TOTAL_ITEM, userFoodId: FOOD_ID },
      { ...FOOD_ITEM, kind: 'other' },
      { ...FOOD_ITEM, unit: 'serving' },
      { ...FOOD_ITEM, servingId: 's1' },
      { ...FOOD_ITEM, userFoodId: 'x' },
      { ...FOOD_ITEM, quantity: 0 },
      { ...FOOD_ITEM, quantity: 10_001 },
    ]) {
      assert.equal(createSavedMealSchema.safeParse({ name: 'C', items: [item] }).success, false, JSON.stringify(item));
    }
    assert.ok(createSavedMealSchema.safeParse({ name: 'C', items: [{ ...FOOD_ITEM, unit: 'serving', servingId: 's1' }] }).success);
    assert.ok(createSavedMealSchema.safeParse({ name: 'C', items: [{ ...FOOD_ITEM, quantity: 10_000 }] }).success);
  });

  it('nome até 60; PATCH parcial; mealSlot null apaga', () => {
    assert.ok(createSavedMealSchema.safeParse({ name: 'n'.repeat(60), items: [TOTAL_ITEM] }).success);
    assert.equal(createSavedMealSchema.safeParse({ name: 'n'.repeat(61), items: [TOTAL_ITEM] }).success, false);
    assert.deepEqual(updateSavedMealSchema.parse({ mealSlot: null }), { mealSlot: null });
    assert.equal(updateSavedMealSchema.safeParse({}).success, false);
  });

  it('resposta do item a partir da conta', () => {
    const food = { name: 'Arroz', base: 'per_100g' as const, calories: 130, protein: 2.7, carbs: 28, fat: 0.3, archivedAt: '2026-12-01T00:00:00.000Z' };
    const item = { kind: 'food' as const, userFoodId: FOOD_ID, quantity: 100, unit: 'g' as const };
    const [evaluation] = computeOptionTotals({ items: [item] }, new Map([[FOOD_ID, food]])).items;
    const response = buildDietItemResponse(item, evaluation, food);
    assert.ok(dietItemResponseSchema.safeParse(response).success);
    assert.deepEqual(response, {
      kind: 'food',
      id: null,
      userFoodId: FOOD_ID,
      quantity: 100,
      unit: 'g',
      servingId: null,
      food: { name: 'Arroz', brand: null, base: 'per_100g', archived: true },
      nutrients: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
      resolvedGrams: 100,
      resolvedMl: null,
      unresolved: null,
    });
    const [missing] = computeOptionTotals({ items: [item] }, new Map()).items;
    const missingResponse = buildDietItemResponse(item, missing, undefined);
    assert.equal(missingResponse.kind, 'food');
    if (missingResponse.kind === 'food') assert.deepEqual([missingResponse.food, missingResponse.unresolved], [null, 'food_missing']);
  });
});

// ─── Dieta ────────────────────────────────────────────────────────────────────

const TARGETS = { calories: 2000, protein: 150, carbs: 200, fat: 60 };

function option(id: string, label: string, extra: Record<string, unknown> = {}) {
  return { id, label, ...extra };
}

function meal(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: `Refeição ${id}`,
    referenceOptionId: `${id}-a`,
    options: [option(`${id}-a`, 'a', { items: [{ id: `${id}-i`, ...TOTAL_ITEM }] })],
    ...extra,
  };
}

function plan(extra: Partial<Record<keyof PutDietPlanInput, unknown>> = {}): Record<string, unknown> {
  return {
    author: 'self',
    source: 'manual',
    dayTypes: [{ id: 'all_days', name: 'Todos os dias' }],
    meals: [meal('m1')],
    ...extra,
  };
}

const ok = (body: unknown) => assert.ok(putDietPlanSchema.safeParse(body).success, JSON.stringify(putDietPlanSchema.safeParse(body).error?.issues));
const failsAt = (body: unknown, expected: string[]) => assert.deepEqual(paths(putDietPlanSchema.safeParse(body)), expected);

describe('CP-N3.1 — putDietPlanSchema: limites da decisão 7', () => {
  it('refeições: 12 sim, 13 não', () => {
    ok(plan({ meals: Array.from({ length: 12 }, (_, index) => meal(`m${index}`)) }));
    failsAt(plan({ meals: Array.from({ length: 13 }, (_, index) => meal(`m${index}`)) }), ['meals']);
  });

  it('opções: 3 sim (a, b, c), 4 não (PROVISÓRIO até a decisão do 5)', () => {
    const three = ['a', 'b', 'c'].map(label => option(`o${label}`, label));
    ok(plan({ meals: [meal('m', { options: three, referenceOptionId: 'oa' })], declaredTargets: TARGETS }));
    const four = [...three, option('od', 'a')];
    // A 4ª opção repete um rótulo (só há a, b, c) e passa do teto.
    failsAt(plan({ meals: [meal('m', { options: four, referenceOptionId: 'oa' })], declaredTargets: TARGETS }), [
      'meals.0.options',
      'meals.0.options.3.label',
    ]);
  });

  it('itens por opção: 30 sim, 31 não', () => {
    const items = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `i${index}`, ...TOTAL_ITEM }));
    ok(plan({ meals: [meal('m', { options: [option('m-a', 'a', { items: items(30) })] })] }));
    failsAt(plan({ meals: [meal('m', { options: [option('m-a', 'a', { items: items(31) })] })] }), ['meals.0.options.0.items']);
  });

  it('tipos de dia: 4 sim, 5 não', () => {
    const types = (count: number) => [
      { id: 'all_days', name: 'Todos' },
      ...Array.from({ length: count - 1 }, (_, index) => ({ id: `t${index}`, name: `Tipo ${index}`, weekdays: [index + 1] })),
    ];
    ok(plan({ dayTypes: types(4) }));
    failsAt(plan({ dayTypes: types(5) }), ['dayTypes']);
  });

  it('a dieta máxima passa e cabe no corpo de DIET_PLAN_BODY_MAX_BYTES', () => {
    const largest = buildLargestDietPlanInput();
    ok(largest);
    const body = JSON.stringify(largest);
    // Só ASCII: 1 caractere = 1 byte (o shared não tem os tipos do Node para Buffer).
    assert.match(body, /^[\x20-\x7e]*$/);
    const bytes = body.length;
    assert.ok(bytes <= DIET_PLAN_BODY_MAX_BYTES, `${bytes} > ${DIET_PLAN_BODY_MAX_BYTES}`);
    // Não cabe no limite padrão de 50 kb da API: a rota precisa do limite próprio.
    assert.ok(bytes > 50 * 1024, String(bytes));
  });
});

describe('CP-N3.1 — putDietPlanSchema: integridade', () => {
  it('ids repetidos (tipo de dia, refeição, opção, item)', () => {
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'A' }, { id: 'all_days', name: 'B', weekdays: [1] }] }), [
      'dayTypes.1.id',
      'dayTypes.1.weekdays',
    ]);
    failsAt(plan({ meals: [meal('m'), meal('m')] }), ['meals.1.id']);
    const sameOptionId = [option('o', 'a'), option('o', 'b')];
    failsAt(plan({ declaredTargets: TARGETS, meals: [meal('m', { options: sameOptionId, referenceOptionId: 'o' })] }), [
      'meals.0.options.1.id',
    ]);
    const sameItemId = [option('m-a', 'a', { items: [{ id: 'i', ...TOTAL_ITEM }, { id: 'i', ...TOTAL_ITEM }] })];
    failsAt(plan({ meals: [meal('m', { options: sameItemId })] }), ['meals.0.options.0.items.1.id']);
  });

  it('rótulo repetido, referência inexistente, tipo de dia inexistente', () => {
    const sameLabel = [option('o1', 'a'), option('o2', 'a')];
    failsAt(plan({ declaredTargets: TARGETS, meals: [meal('m', { options: sameLabel, referenceOptionId: 'o1' })] }), [
      'meals.0.options.1.label',
    ]);
    failsAt(plan({ meals: [meal('m', { referenceOptionId: 'nope' })] }), ['meals.0.referenceOptionId']);
    failsAt(plan({ meals: [meal('m', { dayTypeIds: ['nope'] })] }), ['meals.0.dayTypeIds.0']);
    failsAt(plan({ meals: [meal('m', { dayTypeIds: ['all_days', 'all_days'] })] }), ['meals.0.dayTypeIds.1']);
    failsAt(plan({ meals: [meal('m', { options: [option('m-a', 'other')] })], declaredTargets: TARGETS }), [
      'meals.0.options.0.label',
    ]);
  });

  it('tipos de dia: padrão obrigatório e sem dias; os outros com dias, sem sobrepor', () => {
    failsAt(plan({ dayTypes: [{ id: 'train', name: 'Treino', weekdays: [1] }] }), ['dayTypes']);
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Todos', weekdays: [1] }] }), ['dayTypes.0.weekdays']);
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Todos' }, { id: 't', name: 'T' }] }), ['dayTypes.1.weekdays']);
    failsAt(
      plan({
        dayTypes: [
          { id: 'all_days', name: 'Todos' },
          { id: 't1', name: 'T1', weekdays: [1, 2] },
          { id: 't2', name: 'T2', weekdays: [2, 3] },
        ],
      }),
      ['dayTypes.2.weekdays.0']
    );
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Todos' }, { id: 't', name: 'T', weekdays: [1, 1] }] }), [
      'dayTypes.1.weekdays.1',
    ]);
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Todos' }, { id: 't', name: 'T', weekdays: [0] }] }), ['dayTypes.1.weekdays.0']);
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Todos' }, { id: 't', name: 'T', weekdays: [8] }] }), ['dayTypes.1.weekdays.0']);
    failsAt(plan({ dayTypes: [{ id: 'all_days', name: 'Treino' }, { id: 't', name: 'treino', weekdays: [7] }] }), [
      'dayTypes.1.name',
    ]);
    ok(plan({ dayTypes: [{ id: 'all_days', name: 'Todos' }, { id: 't', name: 'Fim de semana', weekdays: [6, 7] }] }));
  });

  it('hora HH:MM', () => {
    ok(plan({ meals: [meal('m', { time: '00:00' })] }));
    ok(plan({ meals: [meal('m', { time: '23:59' })] }));
    for (const time of ['24:00', '7:30', '12:60', '12h30']) failsAt(plan({ meals: [meal('m', { time })] }), ['meals.0.time']);
  });

  it('opção com itens E totais: não; dieta sem metas nem conteúdo: não', () => {
    const both = [option('m-a', 'a', { items: [{ id: 'i', ...TOTAL_ITEM }], totals: { calories: 1, protein: 1, carbs: 1, fat: 1 } })];
    failsAt(plan({ meals: [meal('m', { options: both })] }), ['meals.0.options.0.totals']);
    failsAt(plan({ meals: [meal('m', { options: [option('m-a', 'a')] })] }), ['meals']);
    ok(plan({ meals: [], declaredTargets: TARGETS }));
    ok(plan({ meals: [], dayTypes: [{ id: 'all_days', name: 'Todos', declaredTargets: TARGETS }] }));
  });

  it('metas declaradas nas faixas do perfil; baseRevision inteiro ≥ 0; mealSlot', () => {
    failsAt(plan({ declaredTargets: { ...TARGETS, calories: 299 } }), ['declaredTargets.calories']);
    ok(plan({ baseRevision: 0 }));
    failsAt(plan({ baseRevision: 1.5 }), ['baseRevision']);
    failsAt(plan({ baseRevision: -1 }), ['baseRevision']);
    ok(plan({ meals: [meal('m', { mealSlot: 'lunch' })] }));
    failsAt(plan({ meals: [meal('m', { mealSlot: 'brunch' })] }), ['meals.0.mealSlot']);
  });

  it('refeição não aceita weekdays (só dayTypeIds) — campo descartado', () => {
    const parsed = putDietPlanSchema.parse(plan({ meals: [meal('m', { weekdays: [1] })] }));
    assert.equal('weekdays' in parsed.meals[0], false);
  });

  it('GET ?date=', () => {
    assert.ok(dietPlanQuerySchema.safeParse({ date: '2026-12-16' }).success);
    assert.equal(dietPlanQuerySchema.safeParse({ date: '16/12/2026' }).success, false);
  });
});
