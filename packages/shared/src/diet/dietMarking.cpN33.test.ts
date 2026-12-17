// CP-N3.3 — O que o shared entrega para marcar refeição da dieta: constantes
// (valores FIXOS), porções = as do blend, opção marcável do grátis (G2),
// opção do toque (decisão 2), snapshot do registro × porção (S4: soma dos
// itens = total, nenhuma quantidade 0), "pulei", fontes (dieta, refeição
// salva, comi diferente), volta de "comi diferente" (G3), refeição do Diário,
// "no horário" (decisão 7), clientMarkedAt (S2), ordem e card "Hoje", schemas
// de entrada/saída e leitores de erro. Valores LITERAIS conferidos à mão.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BLEND_PORTION_FRACTIONS,
  DIET_DEVIATION_ITEMS_MAX,
  DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES,
  DIET_MARK_REQUEST_IDS_MAX,
  DIET_MARK_STATUSES,
  DIET_PLAN_ERROR_CODES,
  DIET_PORTION_FRACTIONS,
  DIET_PORTION_FULL,
  DIET_PRO_FEATURE_KEYS,
  FOOD_LOG_STATUSES,
  HOME_TODAY_CARD_MAX_MEALS,
  MEAL_ON_TIME_WINDOW_MINUTES,
  buildDietMealLogSnapshot,
  buildSkippedDietMealLogItems,
  dietDayResponseSchema,
  dietItemsToLogSource,
  dietMealLogResponseSchema,
  dietOptionResponseToLogSource,
  freeMarkableOption,
  freeMarkableOptionIds,
  isDietPortionFraction,
  isMealMarkedOnTime,
  isOptionMarkable,
  isUserFoodLogBody,
  localMinutesOfDay,
  logSavedMealSchema,
  loggedItemsToDeviationItems,
  markDietMealSchema,
  orderDietMealsByTime,
  parseDietMealTime,
  readDietFieldIssues,
  readDietPlanNotFoundRevision,
  readDietProFeatureErrorData,
  resolveClientMarkedAt,
  resolveDietMealSlot,
  resolveTapOption,
  savedMealResponseToLogSource,
  selectTodayCardMeals,
  sumNutrients,
  userFoodLogSchema,
  wallMinutesFromLocalDate,
  type DietItemResponse,
  type DietOptionLabel,
  type DietMealLogItem,
  type DietNamedFood,
  type LocalDate,
  DIET_MEAL_TIME_PATTERN,
} from '../index';

const ID = '7d444840-9dc0-11d1-b245-5ffdce74fad2';
const SP = 'America/Sao_Paulo'; // UTC−3, sem horário de verão

describe('CP-N3.3 — constantes (valores fixos)', () => {
  it('card Hoje 4, janela do "no horário" 60 min, ids de marcação 20, folga do relógio 5 min, comi diferente 30 itens', () => {
    assert.equal(HOME_TODAY_CARD_MAX_MEALS, 4);
    assert.equal(MEAL_ON_TIME_WINDOW_MINUTES, 60);
    assert.equal(DIET_MARK_REQUEST_IDS_MAX, 20);
    assert.equal(DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES, 5);
    assert.equal(DIET_DEVIATION_ITEMS_MAX, 30);
    assert.equal(DIET_PORTION_FULL, 1);
  });

  it('porções da dieta = as do blend (o mesmo objeto); status da marcação = os do FoodLog', () => {
    assert.equal(DIET_PORTION_FRACTIONS, BLEND_PORTION_FRACTIONS);
    assert.deepEqual([...DIET_PORTION_FRACTIONS], [0.25, 0.5, 0.75, 1]);
    assert.equal(DIET_MARK_STATUSES, FOOD_LOG_STATUSES);
    for (const value of DIET_PORTION_FRACTIONS) assert.equal(isDietPortionFraction(value), true);
    for (const value of [0, 0.3, 2, '0.5', null, undefined, Number.NaN]) assert.equal(isDietPortionFraction(value), false);
  });

  it('códigos novos de erro e a chave do recurso Pro', () => {
    assert.equal(DIET_PLAN_ERROR_CODES.mealNotFound, 'dietPlan/meal-not-found');
    assert.equal(DIET_PLAN_ERROR_CODES.optionNotFound, 'dietPlan/option-not-found');
    assert.equal(DIET_PLAN_ERROR_CODES.optionEmpty, 'dietPlan/option-empty');
    assert.equal(DIET_PRO_FEATURE_KEYS.dietOption, 'diet_option');
  });
});

describe('CP-N3.3 — opção marcável (G2) e opção do toque (decisão 2)', () => {
  const meal = (labels: DietOptionLabel[], referenceOptionId: string) => ({
    referenceOptionId,
    options: labels.map(label => ({ id: `opt_${label}`, label })),
  });

  it('grátis: a de MENOR rótulo, não a primeira da lista nem a de referência', () => {
    const onlyBC = meal(['c', 'b'], 'opt_c');
    assert.deepEqual(freeMarkableOptionIds(onlyBC), ['opt_b']);
    assert.equal(freeMarkableOption(onlyBC)?.id, 'opt_b');
    assert.equal(isOptionMarkable(onlyBC, 'opt_b', false), true);
    assert.equal(isOptionMarkable(onlyBC, 'opt_c', false), false);
    assert.equal(isOptionMarkable(onlyBC, 'opt_c', true), true);
    assert.equal(freeMarkableOption({ options: [] }), null);
  });

  it('toque: grátis → a marcável (ex-Pro com referência B marca A); Pro → última comida, senão referência', () => {
    const ab = meal(['a', 'b'], 'opt_b');
    assert.equal(resolveTapOption(ab, 'opt_b', false)?.id, 'opt_a');
    assert.equal(resolveTapOption(ab, null, true)?.id, 'opt_b');
    assert.equal(resolveTapOption(ab, 'opt_a', true)?.id, 'opt_a');
    // Última que não existe mais na versão: ignorada.
    assert.equal(resolveTapOption(ab, 'opt_z', true)?.id, 'opt_b');
    assert.equal(resolveTapOption({ referenceOptionId: 'opt_x', options: ab.options }, null, true)?.id, 'opt_a');
  });
});

describe('CP-N3.3 — snapshot do registro (S4)', () => {
  const oats: DietNamedFood = { name: 'Aveia', base: 'per_100g', calories: 380, protein: 14, carbs: 60, fat: 7, servings: [{ id: 'scoop', label: 'Scoop', grams: 100 }] };
  const foods = new Map([['food1', oats]]);
  const source = {
    items: dietItemsToLogSource(
      [
        { kind: 'food', userFoodId: 'food1', quantity: 50, unit: 'g' },
        { kind: 'food', userFoodId: 'food1', quantity: 0.01, unit: 'serving', servingId: 'scoop' },
        { kind: 'total', name: 'Fruta', calories: 60, protein: 1, carbs: 15, fat: 0 },
      ],
      foods
    ),
    totals: null,
  };

  it('inteira: quantidade do plano, valores do item, vínculo em cada item, total = soma', () => {
    const snapshot = buildDietMealLogSnapshot({ mealName: 'Café', source, dietMealId: 'breakfast', dietOptionId: 'opt_a' });
    assert.ok(snapshot.ok);
    const [first, second, third] = snapshot.items;
    assert.deepEqual(first, {
      name: 'Aveia',
      quantity: 50,
      unit: 'g',
      resolvedGrams: 50,
      calories: 190,
      protein: 7,
      carbs: 30,
      fat: 3.5,
      userFoodId: 'food1',
      dietMealId: 'breakfast',
      dietOptionId: 'opt_a',
    });
    assert.equal(second?.servingId, 'scoop');
    assert.equal(second?.resolvedGrams, 1);
    assert.deepEqual(third, { name: 'Fruta', calories: 60, protein: 1, carbs: 15, fat: 0, dietMealId: 'breakfast', dietOptionId: 'opt_a' });
    assert.deepEqual(snapshot.totals, sumNutrients(snapshot.items));
  });

  it('cada porção: valores × fração, quantidade nunca 0, total = soma dos itens', () => {
    for (const fraction of DIET_PORTION_FRACTIONS) {
      const snapshot = buildDietMealLogSnapshot({ mealName: 'Café', source, fraction });
      assert.ok(snapshot.ok, String(fraction));
      assert.deepEqual(snapshot.totals, sumNutrients(snapshot.items));
      for (const item of snapshot.items) if (item.quantity !== undefined) assert.ok(item.quantity > 0);
      // resolvedGrams que arredonda a 0 sai (o FoodLog exige > 0).
      for (const item of snapshot.items) if (item.resolvedGrams !== undefined) assert.ok(item.resolvedGrams > 0);
    }
    const half = buildDietMealLogSnapshot({ mealName: 'Café', source, fraction: 0.5 });
    assert.ok(half.ok);
    assert.equal(half.items[0]?.quantity, 25);
    assert.equal(half.items[0]?.calories, 95);
    assert.equal(half.items[1]?.quantity, 0.01);
    assert.equal(half.items[2]?.calories, 30);
    const quarter = buildDietMealLogSnapshot({ mealName: 'Café', source, fraction: 0.25 });
    assert.ok(quarter.ok);
    assert.equal(quarter.items[1]?.quantity, 0.01);
  });

  it('opção só com totais → 1 item com o nome da refeição; vazia → option_empty; sem conta → unresolved com motivo', () => {
    const declared = buildDietMealLogSnapshot({ mealName: 'Jantar', source: { items: null, totals: { calories: 400, protein: 30, carbs: 40, fat: 10 } }, fraction: 0.75 });
    assert.ok(declared.ok);
    assert.deepEqual(declared.items, [{ name: 'Jantar', calories: 300, protein: 22.5, carbs: 30, fat: 7.5 }]);
    assert.deepEqual(buildDietMealLogSnapshot({ mealName: 'X', source: { items: [], totals: null } }), { ok: false, error: 'option_empty' });

    const missing = dietItemsToLogSource(
      [
        { kind: 'total', name: 'Ok', calories: 1, protein: 0, carbs: 0, fat: 0 },
        { kind: 'food', userFoodId: 'gone', quantity: 1, unit: 'g' },
        { kind: 'food', userFoodId: 'food1', quantity: 100, unit: 'ml' },
      ],
      foods
    );
    assert.deepEqual(buildDietMealLogSnapshot({ mealName: 'X', source: { items: missing, totals: null } }), {
      ok: false,
      error: 'unresolved',
      problems: [
        { itemIndex: 1, reason: 'food_missing' },
        { itemIndex: 2, reason: 'needs_density' },
      ],
    });
  });

  it('pulei: 1 item zerado com o nome da refeição', () => {
    assert.deepEqual(buildSkippedDietMealLogItems('Almoço', 'lunch'), [
      { name: 'Almoço', calories: 0, protein: 0, carbs: 0, fat: 0, dietMealId: 'lunch' },
    ]);
  });

  it('fontes da resposta: opção da dieta (item sem alimento → food_missing) e refeição salva com total único → nome atual', () => {
    const foodItem = {
      kind: 'food',
      id: 'oats',
      userFoodId: 'food1',
      quantity: 50,
      unit: 'g',
      servingId: null,
      food: null,
      nutrients: null,
      resolvedGrams: null,
      resolvedMl: null,
      unresolved: null,
    } as unknown as DietItemResponse;
    const fromOption = dietOptionResponseToLogSource({ items: [foodItem], declaredTotals: null });
    assert.equal(fromOption.items?.[0]?.unresolved, 'food_missing');
    assert.deepEqual(dietOptionResponseToLogSource({ items: [], declaredTotals: null }), { items: null, totals: null });

    const total = { kind: 'total', id: null, name: 'Antigo', calories: 500, protein: 30, carbs: 50, fat: 15, unresolved: null } as unknown as DietItemResponse;
    const saved = savedMealResponseToLogSource({ name: 'Marmita nova', items: [total] });
    assert.equal(saved.items?.[0]?.name, 'Marmita nova');
    const two = savedMealResponseToLogSource({ name: 'Marmita', items: [total, total] });
    assert.equal(two.items?.[0]?.name, 'Antigo');
  });

  it('G3: itens gravados de "comi diferente" voltam como entrada (alimento ou só total)', () => {
    const items: DietMealLogItem[] = [
      { name: 'Aveia', quantity: 30, unit: 'g', userFoodId: 'food1', calories: 114, protein: 4.2, carbs: 18, fat: 2.1 },
      { name: 'Scoop', quantity: 1, unit: 'serving', userFoodId: 'food1', servingId: 'scoop', calories: 380, protein: 14, carbs: 60, fat: 7 },
      { name: 'Scoop sem id', quantity: 1, unit: 'serving', userFoodId: 'food1', calories: 1, protein: 0, carbs: 0, fat: 0 },
      { name: 'Pão', calories: 150, protein: 5, carbs: 28, fat: 2 },
    ];
    assert.deepEqual(loggedItemsToDeviationItems(items), [
      { kind: 'food', userFoodId: 'food1', quantity: 30, unit: 'g' },
      { kind: 'food', userFoodId: 'food1', quantity: 1, unit: 'serving', servingId: 'scoop' },
      { kind: 'total', name: 'Scoop sem id', calories: 1, protein: 0, carbs: 0, fat: 0 },
      { kind: 'total', name: 'Pão', calories: 150, protein: 5, carbs: 28, fat: 2 },
    ]);
  });
});

describe('CP-N3.3 — horário, refeição do Diário, "no horário" e clientMarkedAt', () => {
  it('parseDietMealTime e resolveDietMealSlot (mealSlot → hora → fallback → other)', () => {
    assert.equal(parseDietMealTime('07:30'), 450);
    assert.equal(parseDietMealTime('7:30'), null);
    assert.equal(parseDietMealTime(null), null);
    // Auditoria: o mesmo formato que o schema aceita (DIET_MEAL_TIME_PATTERN).
    for (const time of ['00:00', '23:59', '24:00', '12:60', '1230', '12:3', ' 12:30']) {
      assert.equal(parseDietMealTime(time) !== null, DIET_MEAL_TIME_PATTERN.test(time), time);
    }
    assert.equal(parseDietMealTime('23:59'), 1439);
    assert.equal(resolveDietMealSlot({ mealSlot: 'dinner', time: '07:00' }), 'dinner');
    assert.equal(resolveDietMealSlot({ time: '12:45' }), 'lunch');
    assert.equal(resolveDietMealSlot({ time: null }, 16), 'afternoon_snack');
    assert.equal(resolveDietMealSlot({ time: null }), 'other');
  });

  it('localMinutesOfDay e wallMinutesFromLocalDate (dia seguinte soma 24 h)', () => {
    const at = new Date('2026-12-08T11:15:00-03:00');
    assert.equal(localMinutesOfDay(at, SP), 675);
    assert.equal(wallMinutesFromLocalDate('2026-12-08' as LocalDate, at, SP), 675);
    assert.equal(wallMinutesFromLocalDate('2026-12-07' as LocalDate, at, SP), 675 + 1440);
  });

  it('no horário: até 60 min depois (antes também conta); dia seguinte não; sem horário = no próprio dia', () => {
    const day = '2026-12-08' as LocalDate;
    const at = (iso: string) => new Date(`${iso}-03:00`);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: '12:00', markedAt: at('2026-12-08T11:00:00'), timeZone: SP }), true);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: '12:00', markedAt: at('2026-12-08T13:00:00'), timeZone: SP }), true);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: '12:00', markedAt: at('2026-12-08T13:01:00'), timeZone: SP }), false);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: '23:30', markedAt: at('2026-12-09T00:20:00'), timeZone: SP }), true);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: '12:00', markedAt: at('2026-12-09T08:00:00'), timeZone: SP }), false);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: null, markedAt: at('2026-12-08T23:59:00'), timeZone: SP }), true);
    assert.equal(isMealMarkedOnTime({ localDate: day, mealTime: null, markedAt: at('2026-12-09T00:01:00'), timeZone: SP }), false);
  });

  it('clientMarkedAt: válido e até agora + 5 min vale; ausente, inválido ou além → agora', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    assert.equal(resolveClientMarkedAt('2026-12-08T11:00:00Z', now).toISOString(), '2026-12-08T11:00:00.000Z');
    assert.equal(resolveClientMarkedAt('2026-12-08T12:05:00Z', now).toISOString(), '2026-12-08T12:05:00.000Z');
    assert.equal(resolveClientMarkedAt('2026-12-08T12:05:01Z', now), now);
    assert.equal(resolveClientMarkedAt('ontem', now), now);
    assert.equal(resolveClientMarkedAt(undefined, now), now);
  });
});

describe('CP-N3.3 — ordem e card "Hoje"', () => {
  const meals = [
    { id: 'snack', time: null, mark: null },
    { id: 'dinner', time: '19:00', mark: null },
    { id: 'breakfast', time: '07:30', mark: { status: 'eaten' } },
    { id: 'lunch', time: '12:00', mark: null },
    { id: 'supper', time: null, mark: { status: 'skipped' } },
    { id: 'morning', time: '10:00', mark: null },
  ];

  it('por horário; sem horário no fim na ordem da dieta', () => {
    assert.deepEqual(orderDietMealsByTime(meals).map(meal => meal.id), ['breakfast', 'morning', 'lunch', 'dinner', 'snack', 'supper']);
  });

  it('card: pendentes primeiro (por horário), depois marcadas; no máximo 4', () => {
    assert.deepEqual(selectTodayCardMeals(meals).map(meal => meal.id), ['morning', 'lunch', 'dinner', 'snack']);
    assert.deepEqual(selectTodayCardMeals(meals, 6).map(meal => meal.id), ['morning', 'lunch', 'dinner', 'snack', 'breakfast', 'supper']);
    assert.deepEqual(selectTodayCardMeals(meals, -1), []);
  });
});

describe('CP-N3.3 — schemas', () => {
  const base = { localDate: '2026-12-08', clientRequestId: ID };

  it('marcar: status padrão eaten; regras de combinação', () => {
    const parsed = markDietMealSchema.safeParse(base);
    assert.ok(parsed.success);
    assert.equal(parsed.data.status, 'eaten');
    const total = { kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 };
    for (const ok of [
      { ...base, optionId: 'opt_a', portionFraction: 0.5, clientMarkedAt: '2026-12-08T12:00:00-03:00' },
      { ...base, status: 'skipped' },
      { ...base, status: 'deviated', optionId: 'opt_a', items: [total] },
    ]) {
      assert.ok(markDietMealSchema.safeParse(ok).success, JSON.stringify(ok));
    }
    for (const bad of [
      { ...base, status: 'deviated' },
      { ...base, items: [total] },
      { ...base, status: 'skipped', portionFraction: 1 },
      { ...base, status: 'deviated', portionFraction: 1, items: [total] },
      { ...base, status: 'skipped', optionId: 'opt_a' },
      { ...base, portionFraction: 0.3 },
      { ...base, status: 'deviated', items: [] },
      { ...base, status: 'deviated', items: Array.from({ length: DIET_DEVIATION_ITEMS_MAX + 1 }, () => total) },
      { ...base, clientMarkedAt: 'ontem' },
      { ...base, status: 'cooked' },
      { localDate: '2026-12-08' },
    ]) {
      assert.equal(markDietMealSchema.safeParse(bad).success, false, JSON.stringify(bad));
    }
  });

  it('registrar alimento: servingId só com serving (e obrigatório nela); isUserFoodLogBody', () => {
    const body = { ...base, userFoodId: 'a'.repeat(24), quantity: 1, unit: 'g', mealSlot: 'lunch' };
    assert.ok(userFoodLogSchema.safeParse(body).success);
    assert.ok(userFoodLogSchema.safeParse({ ...body, unit: 'serving', servingId: 'cup' }).success);
    assert.equal(userFoodLogSchema.safeParse({ ...body, unit: 'serving' }).success, false);
    assert.equal(userFoodLogSchema.safeParse({ ...body, servingId: 'cup' }).success, false);
    assert.equal(userFoodLogSchema.safeParse({ ...body, quantity: 0 }).success, false);
    assert.equal(isUserFoodLogBody(body), true);
    assert.equal(isUserFoodLogBody({ items: [] }), false);
    assert.equal(isUserFoodLogBody(null), false);
    assert.equal(isUserFoodLogBody([]), false);
  });

  it('registrar refeição salva: porção opcional da lista', () => {
    assert.ok(logSavedMealSchema.safeParse({ ...base, mealSlot: 'lunch' }).success);
    assert.ok(logSavedMealSchema.safeParse({ ...base, mealSlot: 'lunch', portionFraction: 0.75 }).success);
    assert.equal(logSavedMealSchema.safeParse({ ...base, mealSlot: 'lunch', portionFraction: 0.1 }).success, false);
  });

  it('respostas: marcação e dia da dieta', () => {
    const foodLog = {
      id: 'a'.repeat(24),
      localDate: '2026-12-08',
      mealSlot: 'lunch',
      source: 'diet_plan',
      status: 'eaten',
      items: [{ id: 'b'.repeat(24), name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }],
      totals: { calories: 1, protein: 0, carbs: 0, fat: 0 },
      clientRequestId: ID,
      blendLogId: null,
      macroMismatch: false,
      dietPlanId: 'c'.repeat(24),
      dietPlanVersion: 1,
      dietPlanRevision: 2,
      dietMealId: 'lunch',
      dietOptionId: 'opt_a',
      portionFraction: 1,
      createdAt: '2026-12-08T12:00:00.000Z',
      updatedAt: '2026-12-08T12:00:00.000Z',
    };
    const marked = dietMealLogResponseSchema.safeParse({ foodLog, outcome: 'created', previous: null });
    assert.ok(marked.success, JSON.stringify(marked.success ? null : marked.error.issues));
    assert.equal(dietMealLogResponseSchema.safeParse({ foodLog, outcome: 'merged', previous: null }).success, false);

    const mark = {
      foodLogId: foodLog.id,
      status: 'eaten',
      optionId: 'opt_a',
      portionFraction: 1,
      totals: foodLog.totals,
      mealSlot: 'lunch',
      clientRequestId: ID,
      updatedAt: foodLog.updatedAt,
    };
    const day = {
      localDate: '2026-12-08',
      dietPlan: { id: 'c'.repeat(24), version: 1, revision: 2, activeFrom: '2026-12-01', activeTo: null, status: 'active' },
      dayTypeId: 'default',
      isPro: false,
      meals: [
        {
          id: 'lunch',
          name: 'Almoço',
          time: '12:00',
          mealSlot: 'lunch',
          inDayType: true,
          referenceOptionId: 'opt_a',
          lastEatenOptionId: null,
          tapOptionId: 'opt_a',
          options: [{ id: 'opt_a', label: 'a', totals: null, totalsSource: 'items', markable: true }],
          mark,
        },
      ],
      unmatchedMarks: [{ ...mark, mealId: 'old' }],
    };
    const parsed = dietDayResponseSchema.safeParse({ day });
    assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  });
});

describe('CP-N3.3 — leitores de erro', () => {
  it('readDietProFeatureErrorData, readDietPlanNotFoundRevision, readDietFieldIssues', () => {
    assert.deepEqual(readDietProFeatureErrorData({ feature: 'diet_option' }), { feature: 'diet_option' });
    assert.equal(readDietProFeatureErrorData({ feature: 'x' }), null);
    assert.equal(readDietProFeatureErrorData(undefined), null);
    assert.equal(readDietPlanNotFoundRevision({ revision: 3 }), 3);
    assert.equal(readDietPlanNotFoundRevision({ revision: -1 }), null);
    assert.equal(readDietPlanNotFoundRevision(undefined), null);
    assert.deepEqual(
      readDietFieldIssues([
        { field: 'items.0', message: 'errors.validation.invalid_option', reason: 'food_missing' },
        { field: 'name', message: 'errors.validation.required' },
        { field: 'items.1', message: 'm', reason: 'nao_existe' },
        'lixo',
      ]),
      [
        { field: 'items.0', message: 'errors.validation.invalid_option', reason: 'food_missing' },
        { field: 'name', message: 'errors.validation.required' },
      ]
    );
    assert.deepEqual(readDietFieldIssues(null), []);
  });
});
