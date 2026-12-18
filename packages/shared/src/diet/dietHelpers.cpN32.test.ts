// CP-N3.2 — O que o app das telas da dieta usa do shared: normalização
// Unicode do nome (D9), códigos de erro e data.limit movidos da API,
// kcal pelos macros, unidades que resolvem por alimento, diferença em %,
// mapeadores resposta → entrada (B3) e o lookup híbrido dos totais ao vivo
// (B1). Valores LITERAIS conferidos à mão.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DIET_DEFAULT_UNITS_BY_SYSTEM,
  DIET_PLAN_ERROR_CODES,
  DIET_QUOTA_LIMITS,
  DIET_QUOTA_LIMIT_KEYS,
  DIET_SYNTHETIC_FOOD_PREFIX,
  FOOD_UNITS,
  PERCENT_SCALE,
  SAVED_MEAL_ERROR_CODES,
  USER_FOOD_ERROR_CODES,
  USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE,
  buildDietItemResponse,
  buildHybridDietTotalsInput,
  buildLargestDietPlanInput,
  buildUserFoodPatch,
  caloriesFromMacros,
  completePartialTargets,
  computeDietPlanTotals,
  createSavedMealSchema,
  createUserFoodSchema,
  defaultUnitFor,
  deriveDietFormat,
  dietPlanResponseSchema,
  dietPlanResponseToInput,
  dietQuotaErrorDataSchema,
  evaluateDietItem,
  listResolvableUnits,
  normalizeFoodName,
  normalizeMatchText,
  percentDifference,
  putDietPlanSchema,
  readDietQuotaErrorData,
  resolveDayTypeWeekdays,
  savedMealResponseToInput,
  savedMealSchema,
  updateSavedMealSchema,
  updateUserFoodSchema,
  userFoodListQuerySchema,
  userFoodResponseToInput,
  userFoodSchema,
  type DietDeclaredTargetsInput,
  type DietFood,
  type DietFoodWithLabel,
  type DietItemLike,
  type DietPlanResponse,
  type LocalDate,
  type NutrientTotals,
  type PutDietPlanData,
  type PutDietPlanInput,
  type SavedMealResponse,
  type UserFoodResponse,
} from '../index';

function paths(result: { success: boolean; error?: { issues: Array<{ path: Array<string | number> }> } }): string[] {
  return result.success ? [] : [...new Set((result.error?.issues ?? []).map(issue => issue.path.join('.')))];
}

function messages(result: { success: boolean; error?: { issues: Array<{ message: string }> } }): string[] {
  return result.success ? [] : (result.error?.issues ?? []).map(issue => issue.message);
}

// ─── D9: normalização Unicode ────────────────────────────────────────────────

describe('CP-N3.2 — normalizeFoodName (D9, Unicode)', () => {
  it('acentos e caixa continuam iguais ("Pão" == "pao")', () => {
    assert.equal(normalizeFoodName('Pão'), normalizeFoodName('pao'));
    assert.equal(normalizeFoodName('  Requeijão   CREMOSO '), 'requeijao cremoso');
    assert.equal(normalizeFoodName('Pão-de-Açúcar'), 'pao de acucar');
  });

  it('mantém letras e números de qualquer escrita (CJK, cirílico, árabe)', () => {
    assert.equal(normalizeFoodName('一杯'), '一杯');
    assert.equal(normalizeFoodName('Кофе'), 'кофе');
    assert.equal(normalizeFoodName('قهوة'), 'قهوة');
    assert.equal(normalizeFoodName('训练 / 休息'), '训练 休息');
  });

  it('emoji e pontuação viram espaço; só emoji/pontuação dá vazio', () => {
    assert.equal(normalizeFoodName('😀 bolo'), 'bolo');
    assert.equal(normalizeFoodName('bolo🎂de🎂fubá'), 'bolo de fuba');
    assert.equal(normalizeFoodName('😀'), '');
    assert.equal(normalizeFoodName('🏋️'), '');
    assert.equal(normalizeFoodName('... !!'), '');
  });

  it('compatibilidade (NFKD): "½ xícara" ≠ "xícara"; ligaduras, sobrescritos e largura total', () => {
    assert.equal(normalizeFoodName('½ xícara'), '1 2 xicara');
    assert.notEqual(normalizeFoodName('½ xícara'), normalizeFoodName('xícara'));
    assert.notEqual(normalizeFoodName('¼ xícara'), normalizeFoodName('½ xícara'));
    assert.equal(normalizeFoodName('ﬁlé'), 'file');
    assert.equal(normalizeFoodName('H₂O'), 'h2o');
    assert.equal(normalizeFoodName('ＡＢＣ'), 'abc');
    assert.equal(normalizeFoodName('İstanbul'), 'istanbul');
    assert.equal(normalizeFoodName('ℌ'), 'h');
  });

  it('não mexe em normalizeMatchText (receitas e alergias continuam só [a-z0-9])', () => {
    assert.equal(normalizeMatchText('一杯 Pão'), 'pao');
    assert.equal(normalizeMatchText('½ xícara'), 'xicara');
  });

  it('só letras, números e espaço: nenhum metacaractere de regex sobra', () => {
    for (const value of ['(.*)', 'a+b?', '[x]{2}', '^$|\\', '一.杯*']) {
      assert.match(normalizeFoodName(value), /^[\p{L}\p{N} ]*$/u, value);
    }
  });

  it('busca: termo Unicode normalizado; só emoji = sem busca', () => {
    assert.equal(userFoodListQuerySchema.parse({ search: ' 一 ' }).search, '一');
    assert.equal(userFoodListQuerySchema.parse({ search: '😀' }).search, undefined);
  });
});

const RICE = { name: 'Arroz', base: 'per_100g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };

describe('CP-N3.2 — schemas com a normalização Unicode', () => {
  it('nome que normaliza vazio é recusado no campo name com mensagem própria (POST e PATCH)', () => {
    for (const name of ['😀', '🏋️', '...', '½']) {
      const result = createUserFoodSchema.safeParse({ ...RICE, name });
      // "½" normaliza para "1 2": é nome válido (tem número).
      if (name === '½') {
        assert.ok(result.success, name);
        continue;
      }
      assert.deepEqual(paths(result), ['name'], name);
      assert.deepEqual(messages(result), [USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE], name);
    }
    assert.deepEqual(messages(updateUserFoodSchema.safeParse({ name: '😀' })), [USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE]);
    assert.equal(USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE, 'errors.validation.name_not_searchable');
    // Vazio continua "obrigatório" (não a mensagem nova).
    assert.deepEqual(messages(createUserFoodSchema.safeParse({ ...RICE, name: '  ' })), ['errors.validation.required']);
  });

  it('nomes não latinos e com emoji são aceitos', () => {
    for (const name of ['一杯', '😀 bolo', 'Кофе', 'قهوة']) {
      assert.ok(createUserFoodSchema.safeParse({ ...RICE, name }).success, name);
      assert.ok(updateUserFoodSchema.safeParse({ name }).success, name);
    }
  });

  it('rótulos de porção: "xícara" e "½ xícara" são diferentes; acento/caixa continuam repetidos', () => {
    const servings = (labels: string[]) => labels.map((label, index) => ({ id: `s${index}`, label, grams: index + 1 }));
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, servings: servings(['xícara', '½ xícara', '¼ xícara']) }).success);
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, servings: servings(['一杯', '半杯']) }).success);
    // Só emoji: comparados como escritos (não viram "repetidos" à toa).
    assert.ok(createUserFoodSchema.safeParse({ ...RICE, servings: servings(['🥣', '🍚']) }).success);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: servings(['🥣', '🥣']) })), ['servings.1.label']);
    assert.deepEqual(paths(createUserFoodSchema.safeParse({ ...RICE, servings: servings(['Xícara', 'xicara']) })), ['servings.1.label']);
  });

  it('nomes de tipo de dia: "训练" × "休息" e "🏋️" × "😴" são diferentes', () => {
    const body = (names: string[]) => ({
      author: 'self',
      source: 'manual',
      declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
      dayTypes: [
        { id: 'all_days', name: names[0] },
        { id: 't1', name: names[1], weekdays: [1] },
      ],
    });
    assert.ok(putDietPlanSchema.safeParse(body(['训练', '休息'])).success);
    assert.ok(putDietPlanSchema.safeParse(body(['🏋️', '😴'])).success);
    assert.deepEqual(paths(putDietPlanSchema.safeParse(body(['Treino', 'treino']))), ['dayTypes.1.name']);
    assert.deepEqual(paths(putDietPlanSchema.safeParse(body(['训练', '训练']))), ['dayTypes.1.name']);
  });
});

// ─── Risco d: códigos de erro e data.limit ───────────────────────────────────

describe('CP-N3.2 — códigos de erro da dieta no shared (mesmos valores da API)', () => {
  it('valores', () => {
    assert.deepEqual(USER_FOOD_ERROR_CODES, {
      invalidId: 'userFood/invalid-id',
      notFound: 'userFood/not-found',
      totalLimit: 'userFood/total-limit',
      conflict: 'userFood/conflict',
    });
    assert.deepEqual(SAVED_MEAL_ERROR_CODES, {
      invalidId: 'savedMeal/invalid-id',
      notFound: 'savedMeal/not-found',
      totalLimit: 'savedMeal/total-limit',
      conflict: 'savedMeal/conflict',
    });
    assert.deepEqual(DIET_PLAN_ERROR_CODES, {
      notFound: 'dietPlan/not-found',
      revisionConflict: 'dietPlan/revision-conflict',
      conflict: 'dietPlan/conflict',
      dateOutOfWindow: 'dietPlan/date-out-of-window',
      // CP-N3.3 — marcar refeição.
      mealNotFound: 'dietPlan/meal-not-found',
      optionNotFound: 'dietPlan/option-not-found',
      optionEmpty: 'dietPlan/option-empty',
    });
    assert.deepEqual(DIET_QUOTA_LIMIT_KEYS, { userFoods: 'user_foods', savedMeals: 'saved_meals' });
    assert.deepEqual([...DIET_QUOTA_LIMITS], ['user_foods', 'saved_meals']);
  });

  it('data do 403 de cota: lê { limit, max }, ignora campo a mais, recusa o resto', () => {
    assert.deepEqual(readDietQuotaErrorData({ limit: 'user_foods', max: 50 }), { limit: 'user_foods', max: 50 });
    assert.deepEqual(readDietQuotaErrorData({ limit: 'saved_meals', max: 5, extra: true }), { limit: 'saved_meals', max: 5 });
    for (const data of [undefined, null, {}, { limit: 'x', max: 5 }, { limit: 'user_foods' }, { limit: 'user_foods', max: -1 }, 'user_foods']) {
      assert.equal(readDietQuotaErrorData(data), null, JSON.stringify(data));
    }
    assert.ok(dietQuotaErrorDataSchema.safeParse({ limit: 'saved_meals', max: 0 }).success);
  });
});

// ─── Helpers de número ───────────────────────────────────────────────────────

describe('CP-N3.2 — caloriesFromMacros e percentDifference', () => {
  it('4/4/9 inteiro, como o registro rápido', () => {
    assert.equal(caloriesFromMacros(10, 20, 5), 165);
    assert.equal(caloriesFromMacros(2.7, 28, 0.3), 126);
    assert.equal(caloriesFromMacros(0.1, 0.1, 0.1), 2);
    assert.equal(caloriesFromMacros(0, 0, 0), 0);
    assert.equal(caloriesFromMacros(Number.NaN, -5, 1), 9);
  });

  it('diferença em % com sinal; sem meta (≤ 0) ou não finito → null', () => {
    assert.equal(PERCENT_SCALE, 100);
    assert.equal(percentDifference(2160, 2000), 8);
    assert.equal(percentDifference(1800, 2000), -10);
    assert.equal(percentDifference(2000, 2000), 0);
    assert.equal(percentDifference(100, 0), null);
    assert.equal(percentDifference(100, -1), null);
    assert.equal(percentDifference(Number.NaN, 2000), null);
    assert.equal(percentDifference(100, Number.POSITIVE_INFINITY), null);
  });
});

// ─── Unidades que resolvem ───────────────────────────────────────────────────

const labeled = (food: Partial<UserFoodResponse> & Pick<DietFood, 'base'>) => ({
  calories: 100,
  protein: 1,
  carbs: 1,
  fat: 1,
  ...food,
});

describe('CP-N3.2 — listResolvableUnits e defaultUnitFor (decisão 4)', () => {
  it('per_100g sem densidade nem peso: só massa', () => {
    const food = labeled({ base: 'per_100g' });
    assert.deepEqual(listResolvableUnits(food), { units: ['g', 'oz'], servings: [] });
    assert.deepEqual(defaultUnitFor('metric', food), { unit: 'g' });
    assert.deepEqual(defaultUnitFor('imperial', food), { unit: 'oz' });
  });

  it('per_100g com densidade e peso da unidade: tudo; porções à parte (só as que dão conta)', () => {
    const food = labeled({
      base: 'per_100g',
      densityGPerMl: 0.8,
      unitWeightGrams: 25,
      servings: [
        { id: 'cup', label: '1 xícara', grams: 160, ml: null },
        { id: 'ladle', label: 'Concha', grams: null, ml: 100 },
      ],
    });
    const result = listResolvableUnits(food);
    assert.deepEqual(result.units, ['g', 'ml', 'oz', 'fl_oz', 'cup', 'tbsp', 'tsp', 'unit', 'slice']);
    assert.deepEqual(result.servings.map(serving => [serving.id, serving.label]), [
      ['cup', '1 xícara'],
      ['ladle', 'Concha'],
    ]);
    // Sem densidade, a porção em ml (e as medidas de volume) somem.
    const noDensity = listResolvableUnits({ ...food, densityGPerMl: null });
    assert.deepEqual(noDensity.units, ['g', 'oz', 'unit', 'slice']);
    assert.deepEqual(noDensity.servings.map(serving => serving.id), ['cup']);
  });

  it('per_100ml sem densidade: só volume; o padrão cai para ml / fl oz', () => {
    const food = labeled({ base: 'per_100ml' });
    assert.deepEqual(listResolvableUnits(food).units, ['ml', 'fl_oz', 'cup', 'tbsp', 'tsp']);
    assert.deepEqual(defaultUnitFor('metric', food), { unit: 'ml' });
    assert.deepEqual(defaultUnitFor('imperial', food), { unit: 'fl_oz' });
  });

  it('per_unit sem peso: unidade/fatia; com peso: massa também', () => {
    const egg = labeled({ base: 'per_unit', calories: 70 });
    assert.deepEqual(listResolvableUnits(egg).units, ['unit', 'slice']);
    assert.deepEqual(defaultUnitFor('metric', egg), { unit: 'unit' });
    assert.deepEqual(listResolvableUnits({ ...egg, unitWeightGrams: 50 }).units, ['g', 'oz', 'unit', 'slice']);
    // Adoçante de 0,03 g por unidade: "1 g" passa da faixa, mas g continua listado (depende da quantidade).
    assert.ok(listResolvableUnits({ ...egg, unitWeightGrams: 0.03 }).units.includes('g'));
  });

  it('só porções; nada resolve; lista limitada; serving nunca em units', () => {
    const onlyServing = labeled({ base: 'per_unit', unitWeightGrams: null, servings: [{ id: 'p', label: 'Pote', grams: null, ml: 200 }] });
    // Porção em ml num per_unit sem peso nem densidade não dá conta.
    assert.deepEqual(listResolvableUnits(onlyServing).servings, []);
    const invalid = labeled({ base: 'per_100g', calories: Number.NaN });
    assert.deepEqual(listResolvableUnits(invalid), { units: [], servings: [] });
    assert.equal(defaultUnitFor('metric', invalid), null);
    assert.deepEqual(listResolvableUnits(labeled({ base: 'per_100g' }), ['oz', 'serving', 'cup']).units, ['oz']);
    assert.ok(!listResolvableUnits(labeled({ base: 'per_100g', densityGPerMl: 1 }), FOOD_UNITS).units.includes('serving'));
  });

  it('padrão por sistema vem da constante', () => {
    assert.deepEqual(DIET_DEFAULT_UNITS_BY_SYSTEM, { metric: ['g', 'ml'], imperial: ['oz', 'fl_oz'] });
  });
});

// ─── B3: mapeadores resposta → entrada ───────────────────────────────────────

const FOOD_ID = 'a'.repeat(24);
const MILK_ID = 'b'.repeat(24);
const EGG_ID = 'c'.repeat(24);
const STAMP = '2026-12-16T12:00:00.000Z';

const FOODS = new Map<string, DietFoodWithLabel>([
  [
    FOOD_ID,
    {
      name: 'Arroz',
      base: 'per_100g',
      calories: 130,
      protein: 2.7,
      carbs: 28,
      fat: 0.3,
      densityGPerMl: 0.8,
      servings: [{ id: 'cup', grams: 160 }],
    },
  ],
  [MILK_ID, { name: 'Leite', base: 'per_100ml', calories: 61, protein: 3.2, carbs: 4.7, fat: 3.3, archivedAt: STAMP }],
  [EGG_ID, { name: 'Ovo', base: 'per_unit', calories: 72, protein: 6.3, carbs: 0.4, fat: 4.8, unitWeightGrams: 50 }],
]);

/** Espelha buildDietPlanResponse da API (dietPlan.service.ts) sobre o corpo validado. */
function toResponse(input: PutDietPlanInput, foods: ReadonlyMap<string, DietFoodWithLabel> = FOODS, revision = 7): DietPlanResponse {
  const data: PutDietPlanData = putDietPlanSchema.parse(input);
  // CP-N3.4 — metas declaradas podem ser parciais; a resposta traz as 4 completadas.
  const pick = (value: DietDeclaredTargetsInput | undefined | null): NutrientTotals | null => {
    const completed = value ? completePartialTargets(value, 0) : null;
    return completed ? { calories: completed.calories, protein: completed.protein, carbs: completed.carbs, fat: completed.fat } : null;
  };
  const like = {
    declaredTargets: pick(data.declaredTargets),
    dayTypes: data.dayTypes.map(type => ({ id: type.id, weekdays: type.weekdays, declaredTargets: pick(type.declaredTargets) })),
    meals: data.meals.map(meal => ({
      id: meal.id,
      dayTypeIds: meal.dayTypeIds,
      referenceOptionId: meal.referenceOptionId,
      options: meal.options.map(option => ({ id: option.id, items: (option.items ?? []) as DietItemLike[], totals: option.totals ?? null })),
    })),
  };
  const totals = computeDietPlanTotals(like, foods);
  const effective = resolveDayTypeWeekdays(like.dayTypes);
  const response: DietPlanResponse = {
    id: 'd'.repeat(24),
    version: 1,
    revision,
    activeFrom: '2026-12-16' as LocalDate,
    activeTo: null,
    status: 'active',
    author: data.author,
    source: data.source,
    format: deriveDietFormat(like),
    declaredTargets: pick(data.declaredTargets),
    dayTypes: data.dayTypes.map(type => ({
      id: type.id,
      name: type.name,
      weekdays: [...type.weekdays],
      effectiveWeekdays: effective[type.id] ?? [],
      declaredTargets: pick(type.declaredTargets),
    })),
    meals: data.meals.map((meal, mealIndex) => ({
      id: meal.id,
      name: meal.name,
      time: meal.time ?? null,
      mealSlot: meal.mealSlot ?? null,
      dayTypeIds: [...meal.dayTypeIds],
      referenceOptionId: meal.referenceOptionId,
      options: meal.options.map((option, optionIndex) => {
        const optionTotals = totals.meals[mealIndex].options[optionIndex];
        const items = like.meals[mealIndex].options[optionIndex].items;
        return {
          id: option.id,
          label: option.label,
          items:
            items.length > 0
              ? items.map((item, itemIndex) =>
                  buildDietItemResponse(
                    item,
                    optionTotals.items[itemIndex] ?? evaluateDietItem(item, foods),
                    item.kind === 'food' ? foods.get(String(item.userFoodId)) : undefined
                  )
                )
              : null,
          declaredTotals: pick(option.totals),
          totals: optionTotals.totals,
          totalsSource: optionTotals.source,
        };
      }),
      totals: totals.meals[mealIndex].totals,
    })),
    dayTotals: totals.dayTypes.map(day => ({ ...day })),
    unresolvedItems: totals.problems.map(problem => ({
      mealId: problem.mealId,
      optionId: problem.optionId,
      itemIndex: problem.itemIndex,
      itemId: problem.itemId,
      userFoodId: problem.userFoodId,
      unresolved: problem.unresolved,
    })),
    hasArchivedFood: totals.archivedFoodIds.length > 0,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
  // A resposta montada está no contrato.
  const parsed = dietPlanResponseSchema.safeParse({ dietPlan: response });
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 3)));
  return response;
}

/** Dieta com tudo que o mapeador não pode perder. */
function richPlan(): PutDietPlanInput {
  return {
    author: 'nutritionist',
    source: 'import',
    declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
    dayTypes: [
      { id: 'all_days', name: 'Todos os dias', weekdays: [] },
      { id: 'treino', name: 'Treino', weekdays: [1, 3, 5], declaredTargets: { calories: 2400, protein: 170, carbs: 260, fat: 70 } },
    ],
    meals: [
      {
        id: 'cafe',
        name: 'Café da manhã',
        time: '07:30',
        mealSlot: 'breakfast',
        dayTypeIds: [],
        referenceOptionId: 'cafe-b',
        options: [
          {
            id: 'cafe-a',
            label: 'a',
            items: [
              { id: 'i1', kind: 'food', userFoodId: FOOD_ID, quantity: 1, unit: 'serving', servingId: 'cup' },
              { id: 'i2', kind: 'food', userFoodId: MILK_ID, quantity: 1, unit: 'cup' },
              { id: 'i3', kind: 'food', userFoodId: EGG_ID, quantity: 2, unit: 'unit' },
              { id: 'i4', kind: 'food', userFoodId: FOOD_ID, quantity: 123.4, unit: 'g' },
              { id: 'i5', kind: 'total', name: 'Café preto', calories: 2, protein: 0.3, carbs: 0, fat: 0 },
            ],
          },
          { id: 'cafe-b', label: 'b', totals: { calories: 450, protein: 25, carbs: 50, fat: 15 } },
          // Opção vazia (só existe): sem items e sem totals.
          { id: 'cafe-c', label: 'c' },
        ],
      },
      {
        id: 'pre',
        name: 'Pré-treino',
        dayTypeIds: ['treino'],
        referenceOptionId: 'pre-a',
        options: [{ id: 'pre-a', label: 'a', items: [{ id: 'p1', kind: 'food', userFoodId: EGG_ID, quantity: 100, unit: 'g' }] }],
      },
    ],
  };
}

describe('CP-N3.2 — dietPlanResponseToInput (B3)', () => {
  it('a resposta crua NÃO passa no PUT (por isso o mapeador existe)', () => {
    const response = toResponse(richPlan());
    assert.equal(putDietPlanSchema.safeParse(response).success, false);
  });

  it('propriedade: o mapeado passa no PUT e dá o MESMO corpo validado (ida e volta pela resposta)', () => {
    const fixtures: PutDietPlanInput[] = [
      richPlan(),
      buildLargestDietPlanInput(),
      { author: 'self', source: 'manual', declaredTargets: { calories: 1800, protein: 120, carbs: 180, fat: 50 }, dayTypes: [{ id: 'all_days', name: 'Todos' }] },
    ];
    for (const fixture of fixtures) {
      const mapped = dietPlanResponseToInput(toResponse(fixture));
      const parsed = putDietPlanSchema.safeParse(mapped);
      assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 3)));
      const { baseRevision: _ignored, ...expected } = putDietPlanSchema.parse(fixture);
      assert.deepEqual(parsed.data, expected);
      assert.equal('baseRevision' in mapped, false);
      // Ida e volta de novo: estável.
      assert.deepEqual(dietPlanResponseToInput(toResponse(mapped)), mapped);
    }
  });

  it('preserva author, source, mealSlot, time, dayTypeIds, ids e servingId; null → ausente; opção vazia sem items/totals', () => {
    const mapped = dietPlanResponseToInput(toResponse(richPlan()));
    assert.equal(mapped.author, 'nutritionist');
    assert.equal(mapped.source, 'import');
    const [cafe, pre] = mapped.meals ?? [];
    assert.deepEqual([cafe.time, cafe.mealSlot, cafe.referenceOptionId], ['07:30', 'breakfast', 'cafe-b']);
    assert.equal('time' in pre, false);
    assert.equal('mealSlot' in pre, false);
    assert.deepEqual(pre.dayTypeIds, ['treino']);
    assert.deepEqual(cafe.options[2], { id: 'cafe-c', label: 'c' });
    assert.deepEqual(cafe.options[1], { id: 'cafe-b', label: 'b', totals: { calories: 450, protein: 25, carbs: 50, fat: 15 } });
    assert.deepEqual(cafe.options[0].items?.[0], { id: 'i1', kind: 'food', userFoodId: FOOD_ID, quantity: 1, unit: 'serving', servingId: 'cup' });
    assert.equal('servingId' in (cafe.options[0].items?.[1] ?? {}), false);
    assert.equal('declaredTargets' in mapped.dayTypes[0], false);
    assert.deepEqual(mapped.dayTypes[1].declaredTargets, { calories: 2400, protein: 170, carbs: 260, fat: 70 });
    // Nada calculado pelo servidor volta.
    const text = JSON.stringify(mapped);
    for (const key of ['nutrients', 'resolvedGrams', 'unresolved', 'effectiveWeekdays', 'totalsSource', 'declaredTotals', 'dayTotals', 'revision']) {
      assert.ok(!text.includes(`"${key}"`), key);
    }
  });

  it('dieta sem metas: declaredTargets ausente', () => {
    const body = { ...richPlan(), declaredTargets: undefined };
    const mapped = dietPlanResponseToInput(toResponse(body));
    assert.equal('declaredTargets' in mapped, false);
  });
});

const USER_FOOD: UserFoodResponse = {
  id: FOOD_ID,
  name: 'Arroz',
  brand: null,
  base: 'per_100g',
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
  unitWeightGrams: null,
  densityGPerMl: 0.8,
  servings: [
    { id: 'cup', label: '1 xícara', grams: 160, ml: null },
    { id: 'ladle', label: 'Concha', grams: null, ml: 100 },
  ],
  state: 'cooked',
  origin: 'label',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

describe('CP-N3.2 — userFoodResponseToInput e buildUserFoodPatch (B3)', () => {
  it('a resposta crua NÃO passa no PATCH; o mapeado passa (sem base/origin, null → ausente)', () => {
    assert.ok(userFoodSchema.safeParse(USER_FOOD).success);
    assert.equal(updateUserFoodSchema.safeParse(USER_FOOD).success, false);
    const input = userFoodResponseToInput(USER_FOOD);
    assert.ok(updateUserFoodSchema.safeParse(input).success, JSON.stringify(updateUserFoodSchema.safeParse(input).error?.issues));
    assert.deepEqual(input, {
      name: 'Arroz',
      calories: 130,
      protein: 2.7,
      carbs: 28,
      fat: 0.3,
      densityGPerMl: 0.8,
      servings: [
        { id: 'cup', label: '1 xícara', grams: 160 },
        { id: 'ladle', label: 'Concha', ml: 100 },
      ],
      state: 'cooked',
    });
    // Com a base de volta, também serve de corpo de POST (duplicar).
    assert.ok(createUserFoodSchema.safeParse({ ...input, base: USER_FOOD.base }).success);
  });

  it('patch só com o que mudou; campo opcional esvaziado → null; nada mudou → null', () => {
    const form = userFoodResponseToInput(USER_FOOD);
    assert.equal(buildUserFoodPatch(USER_FOOD, form), null);
    assert.deepEqual(buildUserFoodPatch(USER_FOOD, { ...form, calories: 131, brand: 'Tio' }), { calories: 131, brand: 'Tio' });
    const { densityGPerMl: _density, ...withoutDensity } = form;
    assert.deepEqual(buildUserFoodPatch(USER_FOOD, { ...withoutDensity, state: '' as never }), { densityGPerMl: null, state: null });
    const servings = [{ id: 'cup', label: '1 xícara', grams: 150 }];
    const patch = buildUserFoodPatch(USER_FOOD, { ...form, servings });
    assert.deepEqual(patch, { servings });
    assert.ok(updateUserFoodSchema.safeParse(patch).success);
  });
});

describe('CP-N3.2 — savedMealResponseToInput (B3)', () => {
  it('itens sem id e sem o calculado; mealSlot null → ausente; passa no POST e no PATCH', () => {
    const items = [
      { kind: 'food' as const, userFoodId: FOOD_ID, quantity: 1, unit: 'serving' as const, servingId: 'cup' },
      { kind: 'total' as const, name: 'Suco', calories: 90, protein: 1, carbs: 20, fat: 0 },
    ];
    const totals = computeDietPlanTotals(
      { meals: [{ id: 'm', referenceOptionId: 'o', options: [{ id: 'o', items }] }] },
      FOODS
    ).meals[0].options[0];
    const response: SavedMealResponse = {
      id: 'e'.repeat(24),
      name: 'Almoço de sempre',
      mealSlot: null,
      items: items.map((item, index) => buildDietItemResponse(item, totals.items[index], item.kind === 'food' ? FOODS.get(item.userFoodId) : undefined)),
      totals: totals.totals ?? { calories: 0, protein: 0, carbs: 0, fat: 0 },
      unresolvedCount: 0,
      hasArchivedFood: false,
      createdAt: STAMP,
      updatedAt: STAMP,
    };
    assert.ok(savedMealSchema.safeParse(response).success);
    assert.equal(createSavedMealSchema.safeParse(response).success, false);
    const input = savedMealResponseToInput(response);
    assert.deepEqual(input, { name: 'Almoço de sempre', items });
    assert.ok(createSavedMealSchema.safeParse(input).success);
    assert.ok(updateSavedMealSchema.safeParse(input).success);
    assert.deepEqual(savedMealResponseToInput({ ...response, mealSlot: 'lunch' }).mealSlot, 'lunch');
  });
});

// ─── B1: lookup híbrido ──────────────────────────────────────────────────────

describe('CP-N3.2 — buildHybridDietTotalsInput (totais ao vivo sem os alimentos)', () => {
  it('sem nenhum alimento carregado, os totais saem IGUAIS aos do servidor', () => {
    for (const fixture of [richPlan(), buildLargestDietPlanInput()]) {
      const response = toResponse(fixture);
      const draft = dietPlanResponseToInput(response);
      const hybrid = buildHybridDietTotalsInput(draft, response, new Map());
      const live = computeDietPlanTotals(hybrid.plan, hybrid.foods);
      assert.deepEqual(
        live.meals.map(meal => meal.totals),
        response.meals.map(meal => meal.totals)
      );
      assert.deepEqual(
        live.meals.map(meal => meal.options.map(option => [option.source, option.totals])),
        response.meals.map(meal => meal.options.map(option => [option.totalsSource, option.totals]))
      );
      assert.deepEqual(live.dayTypes, response.dayTotals);
      assert.deepEqual(live.problems, []);
      assert.equal(live.archivedFoodIds.length > 0, response.hasArchivedFood);
      for (const id of live.archivedFoodIds) assert.equal(hybrid.syntheticFoodIds.get(id), MILK_ID);
    }
  });

  it('item mexido usa o alimento carregado (sem ele: food_missing); os não mexidos seguem sintéticos', () => {
    const response = toResponse(richPlan());
    const draft = dietPlanResponseToInput(response);
    const items = draft.meals?.[0].options[0].items ?? [];
    const changed = items.map(item => (item.id === 'i4' && item.kind === 'food' ? { ...item, quantity: 200 } : item));
    draft.meals![0].options[0].items = changed;

    const missing = buildHybridDietTotalsInput(draft, response, new Map());
    const withoutFood = computeDietPlanTotals(missing.plan, missing.foods);
    assert.deepEqual(withoutFood.problems.map(problem => [problem.itemId, problem.unresolved]), [['i4', 'food_missing']]);

    const loaded = buildHybridDietTotalsInput(draft, response, new Map([[FOOD_ID, FOODS.get(FOOD_ID)!]]));
    const live = computeDietPlanTotals(loaded.plan, loaded.foods);
    // O esperado é o que o servidor daria para o rascunho com os alimentos reais.
    const expected = toResponse(draft);
    assert.deepEqual(live.meals.map(meal => meal.options.map(option => option.totals)), expected.meals.map(meal => meal.options.map(option => option.totals)));
    assert.deepEqual(live.dayTypes, expected.dayTotals);
    // i4 não é sintético; i1 (porção, não mexido) é.
    const option = loaded.plan.meals?.[0].options[0].items ?? [];
    const byId = new Map(option.map(item => [item.id, item]));
    const i4 = byId.get('i4');
    const i1 = byId.get('i1');
    assert.ok(i4?.kind === 'food' && i4.userFoodId === FOOD_ID);
    assert.ok(i1?.kind === 'food' && String(i1.userFoodId).startsWith(DIET_SYNTHETIC_FOOD_PREFIX));
  });

  it('dieta nova (sem resposta): só os alimentos carregados', () => {
    const draft = richPlan();
    const hybrid = buildHybridDietTotalsInput(draft, null, FOODS);
    assert.equal(hybrid.syntheticFoodIds.size, 0);
    const live = computeDietPlanTotals(hybrid.plan, hybrid.foods);
    assert.deepEqual(live.dayTypes, toResponse(draft).dayTotals);
  });
});
