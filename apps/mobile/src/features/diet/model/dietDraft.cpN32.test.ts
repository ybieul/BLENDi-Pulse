// apps/mobile/src/features/diet/model/dietDraft.cpN32.test.ts
// CP-N3.2 — Modelo puro do rascunho da Minha dieta: ids nunca reaproveitados,
// referência sempre única e válida, B4 (a dieta INTEIRA vai no PUT, mesmo no
// grátis), B5 (apagar tipo de dia com decisão explícita), totais híbridos,
// corpo do PUT válido no schema com o baseRevision da D11 e isDirty.

jest.mock('../../../config/storage', () => {
  const values = new Map<string, string>();
  return {
    createAppStorage: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string | number | boolean) => values.set(key, String(value)),
      delete: (key: string) => values.delete(key),
    }),
  };
});
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_MEALS_MAX,
  DIET_OPTIONS_PER_MEAL_MAX,
  caloriesFromMacros,
  putDietPlanSchema,
  type DietPlanResponse,
  type PutDietPlanInput,
  type UserFoodResponse,
} from '@blendi/shared';

import {
  createDietDraft,
  dietDraftReducer,
  draftPlanFromResponse,
  draftToPutInput,
  freshDietId,
  isDietDraftDirty,
  mealsOnlyInDayType,
  rebaseDietDraft,
  resolveDraftTotals,
  sameDietPlanContent,
  type DietDraftAction,
  type DietDraftState,
} from './dietDraft';
import { computeDietDraftTotals } from './dietDraftTotals';
import { validateDietDraft } from './dietDraftValidation';
import {
  clearKnownDietRevision,
  getKnownRevisionAfterDelete,
  rememberDeletedDietRevision,
  resolveDietBaseRevision,
} from './dietRevision';
import { resetDietDraftStore, setDietDraftIdGeneratorForTests, useDietDraftStore } from './dietDraftStore';
import { runDietPlanSave } from './dietSaveFlow';

const FOOD_ID = 'a'.repeat(24);
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 300, protein: 20, carbs: 30, fat: 10 };

/** Dieta do servidor com 3 opções (A/B/C) e 2 tipos de dia — o que o grátis NÃO edita, mas tem de preservar (B4). */
function serverPlanFixture(revision = 4): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 2,
    revision,
    activeFrom: '2026-12-10' as DietPlanResponse['activeFrom'],
    activeTo: null,
    status: 'active',
    author: 'nutritionist',
    source: 'manual',
    format: 'mixed',
    declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
    dayTypes: [
      { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [2, 4, 6, 7], declaredTargets: null },
      { id: 'train', name: 'Treino', weekdays: [1, 3, 5], effectiveWeekdays: [1, 3, 5], declaredTargets: TOTALS },
    ],
    meals: [
      {
        id: 'm1',
        name: 'Café',
        time: '07:30',
        mealSlot: 'breakfast',
        dayTypeIds: [],
        referenceOptionId: 'o1b',
        options: [
          {
            id: 'o1a',
            label: 'a',
            items: [
              {
                kind: 'food',
                id: 'i1',
                userFoodId: FOOD_ID,
                quantity: 100,
                unit: 'g',
                servingId: null,
                food: { name: 'Arroz', brand: null, base: 'per_100g', archived: false },
                nutrients: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
                resolvedGrams: 100,
                resolvedMl: null,
                unresolved: null,
              },
            ],
            declaredTotals: null,
            totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
            totalsSource: 'items',
          },
          { id: 'o1b', label: 'b', items: null, declaredTotals: TOTALS, totals: TOTALS, totalsSource: 'totals' },
          { id: 'o1c', label: 'c', items: null, declaredTotals: null, totals: null, totalsSource: 'empty' },
        ],
        totals: TOTALS,
      },
      {
        id: 'm2',
        name: 'Pré-treino',
        time: null,
        mealSlot: null,
        dayTypeIds: ['train'],
        referenceOptionId: 'o2a',
        options: [{ id: 'o2a', label: 'a', items: null, declaredTotals: TOTALS, totals: TOTALS, totalsSource: 'totals' }],
        totals: TOTALS,
      },
    ],
    dayTotals: [],
    unresolvedItems: [],
    hasArchivedFood: false,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

const RICE: UserFoodResponse = {
  id: FOOD_ID,
  name: 'Arroz',
  brand: null,
  base: 'per_100g',
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
  unitWeightGrams: null,
  densityGPerMl: null,
  servings: [],
  state: 'cooked',
  origin: 'label',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const OPTIONS = { allDaysName: 'Todos os dias' };

function run(state: DietDraftState, ...actions: DietDraftAction[]): DietDraftState {
  return actions.reduce(dietDraftReducer, state);
}

function sequentialIds(prefix = 'n'): () => string {
  let next = 0;
  return () => `${prefix}${(next += 1)}`;
}

describe('CP-N3.2 — criação do rascunho', () => {
  it('sem dieta: rascunho vazio com o tipo padrão (nome do i18n) e baseRevision 0', () => {
    const draft = createDietDraft(null, OPTIONS);
    expect(draft.plan.dayTypes).toEqual([{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], declaredTargets: null }]);
    expect(draft.plan.meals).toEqual([]);
    expect(draft.plan.author).toBeNull();
    expect(draft.baseRevision).toBe(0);
    expect(isDietDraftDirty(draft)).toBe(false);
  });

  it('da dieta do servidor: modos por opção e todos os ids marcados como usados', () => {
    const draft = createDietDraft(serverPlanFixture(), OPTIONS);
    const [m1] = draft.plan.meals;
    expect(m1.options.map(option => option.mode)).toEqual(['foods', 'total', 'foods']);
    expect(m1.referenceOptionId).toBe('o1b');
    expect(draft.baseRevision).toBe(4);
    expect(new Set(draft.usedIds)).toEqual(new Set([DIET_DEFAULT_DAY_TYPE_ID, 'train', 'm1', 'o1a', 'i1', 'o1b', 'o1c', 'm2', 'o2a']));
  });
});

describe('CP-N3.2 — ids nunca reaproveitados', () => {
  it('freshDietId pula ids já usados (mesmo de itens já apagados)', () => {
    let state = createDietDraft(serverPlanFixture(), OPTIONS);
    state = run(state, { type: 'removeMeal', mealId: 'm2' });
    const ids = ['m2', 'o2a', 'i1', 'novo'];
    expect(freshDietId(state, () => ids.shift() ?? 'fim')).toBe('novo');
  });

  it('ações com id já usado são recusadas (mesmo objeto)', () => {
    const state = createDietDraft(serverPlanFixture(), OPTIONS);
    expect(run(state, { type: 'addMeal', mealId: 'm1', optionId: 'x', input: {} })).toBe(state);
    expect(run(state, { type: 'addMeal', mealId: 'x', optionId: 'x', input: {} })).toBe(state);
    expect(run(state, { type: 'addOption', mealId: 'm2', optionId: 'o1a' })).toBe(state);
    expect(
      run(state, { type: 'addItem', mealId: 'm1', optionId: 'o1a', itemId: 'i1', item: { kind: 'food', userFoodId: FOOD_ID, quantity: 1, unit: 'g' } }),
    ).toBe(state);
    expect(run(state, { type: 'addDayType', dayTypeId: 'm1', name: 'X', weekdays: [] })).toBe(state);
  });

  it('o id de um item apagado não volta pelo store', () => {
    setDietDraftIdGeneratorForTests(sequentialIds());
    try {
      const store = useDietDraftStore.getState();
      store.start(null, OPTIONS);
      const mealId = useDietDraftStore.getState().addMeal({ name: 'Almoço' });
      expect(mealId).toBe('n1');
      useDietDraftStore.getState().dispatch({ type: 'removeMeal', mealId: 'n1' });
      // O gerador recomeça em n1: o store pula n1/n2 (já usados) e devolve n3.
      setDietDraftIdGeneratorForTests(sequentialIds());
      expect(useDietDraftStore.getState().addMeal({ name: 'Jantar' })).toBe('n3');
    } finally {
      setDietDraftIdGeneratorForTests(null);
      resetDietDraftStore();
    }
  });
});

describe('CP-N3.2 — referência sempre única e válida', () => {
  it('remover a opção de referência passa a referência para a primeira restante', () => {
    const state = run(createDietDraft(serverPlanFixture(), OPTIONS), { type: 'removeOption', mealId: 'm1', optionId: 'o1b' });
    const [m1] = state.plan.meals;
    expect(m1.options.map(option => option.id)).toEqual(['o1a', 'o1c']);
    expect(m1.referenceOptionId).toBe('o1a');
  });

  it('a última opção nunca sai; referência só para opção existente', () => {
    const state = createDietDraft(serverPlanFixture(), OPTIONS);
    expect(run(state, { type: 'removeOption', mealId: 'm2', optionId: 'o2a' })).toBe(state);
    expect(run(state, { type: 'setReference', mealId: 'm1', optionId: 'o2a' })).toBe(state);
    const next = run(state, { type: 'setReference', mealId: 'm1', optionId: 'o1c' });
    expect(next.plan.meals[0].referenceOptionId).toBe('o1c');
  });

  it('nova opção usa o primeiro rótulo livre e respeita o limite', () => {
    let state = run(createDietDraft(serverPlanFixture(), OPTIONS), { type: 'removeOption', mealId: 'm1', optionId: 'o1a' });
    state = run(state, { type: 'addOption', mealId: 'm1', optionId: 'z1' });
    expect(state.plan.meals[0].options.map(option => option.label)).toEqual(['b', 'c', 'a']);
    expect(state.plan.meals[0].options).toHaveLength(DIET_OPTIONS_PER_MEAL_MAX);
    expect(run(state, { type: 'addOption', mealId: 'm1', optionId: 'z2' })).toBe(state);
  });

  it('limite de refeições vem da constante', () => {
    let state = createDietDraft(null, OPTIONS);
    for (let index = 0; index < DIET_MEALS_MAX; index += 1) {
      state = run(state, { type: 'addMeal', mealId: `m${index}`, optionId: `o${index}`, input: { name: `R${index}` } });
    }
    expect(state.plan.meals).toHaveLength(DIET_MEALS_MAX);
    expect(run(state, { type: 'addMeal', mealId: 'extra', optionId: 'extra-o', input: {} })).toBe(state);
  });
});

describe('CP-N3.2 — B4: a dieta INTEIRA vai no PUT', () => {
  it('editar só a opção A preserva B/C, tipos de dia e metas declaradas', () => {
    const state = run(createDietDraft(serverPlanFixture(), OPTIONS), {
      type: 'updateItem',
      mealId: 'm1',
      optionId: 'o1a',
      itemId: 'i1',
      patch: { quantity: 150 },
    });
    const body = draftToPutInput(state);
    expect(putDietPlanSchema.safeParse(body).success).toBe(true);
    expect(body.dayTypes.map(type => type.id)).toEqual([DIET_DEFAULT_DAY_TYPE_ID, 'train']);
    expect(body.declaredTargets).toEqual({ calories: 2000, protein: 150, carbs: 200, fat: 60 });
    const meal = body.meals?.[0];
    expect(meal?.options.map(option => option.id)).toEqual(['o1a', 'o1b', 'o1c']);
    expect(meal?.options[1]).toEqual({ id: 'o1b', label: 'b', totals: TOTALS });
    // Opção vazia: sem items nem totals (items: [] o schema recusa — B6).
    expect(meal?.options[2]).toEqual({ id: 'o1c', label: 'c' });
    expect(body.meals?.[1].dayTypeIds).toEqual(['train']);
  });

  it('o rascunho sem alteração tem o mesmo conteúdo da resposta (nada se perde)', () => {
    const state = createDietDraft(serverPlanFixture(), OPTIONS);
    expect(isDietDraftDirty(state)).toBe(false);
    const edited = run(state, { type: 'updateMeal', mealId: 'm2', patch: { name: 'Pós-treino' } });
    expect(isDietDraftDirty(edited)).toBe(true);
    expect(isDietDraftDirty(run(edited, { type: 'updateMeal', mealId: 'm2', patch: { name: 'Pré-treino' } }))).toBe(false);
  });
});

describe('CP-N3.2 — B5: apagar tipo de dia com decisão explícita', () => {
  it('mealsOnlyInDayType acha as refeições que só valem no tipo', () => {
    const plan = createDietDraft(serverPlanFixture(), OPTIONS).plan;
    expect(mealsOnlyInDayType(plan, 'train').map(meal => meal.id)).toEqual(['m2']);
  });

  it('deleteMeals apaga as refeições exclusivas (sem virar "todos os dias")', () => {
    const state = run(createDietDraft(serverPlanFixture(), OPTIONS), {
      type: 'removeDayType',
      dayTypeId: 'train',
      resolution: { kind: 'deleteMeals' },
    });
    expect(state.plan.dayTypes.map(type => type.id)).toEqual([DIET_DEFAULT_DAY_TYPE_ID]);
    expect(state.plan.meals.map(meal => meal.id)).toEqual(['m1']);
  });

  it('moveTo leva as refeições exclusivas para o tipo escolhido', () => {
    let state = run(createDietDraft(serverPlanFixture(), OPTIONS), { type: 'addDayType', dayTypeId: 'rest', name: 'Descanso', weekdays: [7] });
    state = run(state, { type: 'removeDayType', dayTypeId: 'train', resolution: { kind: 'moveTo', dayTypeId: 'rest' } });
    expect(state.plan.meals.find(meal => meal.id === 'm2')?.dayTypeIds).toEqual(['rest']);
  });

  it('o tipo padrão não sai, e moveTo para tipo inexistente é recusado', () => {
    const state = createDietDraft(serverPlanFixture(), OPTIONS);
    expect(run(state, { type: 'removeDayType', dayTypeId: DIET_DEFAULT_DAY_TYPE_ID, resolution: { kind: 'deleteMeals' } })).toBe(state);
    expect(run(state, { type: 'removeDayType', dayTypeId: 'train', resolution: { kind: 'moveTo', dayTypeId: 'nope' } })).toBe(state);
  });

  it('all_days fica sempre com weekdays []', () => {
    const state = run(createDietDraft(null, OPTIONS), {
      type: 'updateDayType',
      dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
      patch: { weekdays: [1, 2] },
    });
    expect(state.plan.dayTypes[0].weekdays).toEqual([]);
  });
});

describe('CP-N3.2 — itens, totais e validação', () => {
  it('trocar de "serving" para outra unidade tira o servingId', () => {
    let state = createDietDraft(serverPlanFixture(), OPTIONS);
    state = run(state, { type: 'updateItem', mealId: 'm1', optionId: 'o1a', itemId: 'i1', patch: { unit: 'serving', servingId: 's1' } });
    state = run(state, { type: 'updateItem', mealId: 'm1', optionId: 'o1a', itemId: 'i1', patch: { unit: 'g' } });
    const item = state.plan.meals[0].options[0].items[0];
    expect(item).toEqual({ kind: 'food', id: 'i1', userFoodId: FOOD_ID, quantity: 100, unit: 'g' });
  });

  it('kcal vazio = calculado pelos macros (caloriesFromMacros); macro vazio = 0', () => {
    expect(resolveDraftTotals({ calories: null, protein: 10, carbs: 20, fat: null })).toEqual({
      calories: caloriesFromMacros(10, 20, 0),
      protein: 10,
      carbs: 20,
      fat: 0,
    });
  });

  it('totais híbridos: item intocado usa o do servidor; item mexido precisa do alimento carregado', () => {
    const state = createDietDraft(serverPlanFixture(), OPTIONS);
    // Intocado: soma pelos nutrients do servidor, sem carregar nada.
    const untouched = computeDietDraftTotals(state, new Map());
    expect(untouched.problems).toEqual([]);
    expect(untouched.mealTotals.get('m1')?.options[0].totals?.calories).toBe(130);
    const edited = run(state, { type: 'updateItem', mealId: 'm1', optionId: 'o1a', itemId: 'i1', patch: { quantity: 200 } });
    const loaded = computeDietDraftTotals(edited, new Map([[FOOD_ID, RICE]]));
    expect(loaded.problems).toEqual([]);
    expect(loaded.mealTotals.get('m1')?.options[0].totals?.calories).toBe(260);
    const loading = computeDietDraftTotals(edited, new Map(), { loadingFoodIds: new Set([FOOD_ID]) });
    expect(loading.problems.map(problem => problem.userFoodId)).toEqual([FOOD_ID]);
    expect(loading.problems[0].loading).toBe(true);
  });

  it('dieta nova sem autor não valida; com autor e uma refeição, valida', () => {
    let state = createDietDraft(null, OPTIONS);
    state = run(state, { type: 'addMeal', mealId: 'm', optionId: 'o', input: { name: 'Almoço' } });
    state = run(state, { type: 'setOptionMode', mealId: 'm', optionId: 'o', mode: 'total' });
    state = run(state, { type: 'setOptionTotals', mealId: 'm', optionId: 'o', totals: { calories: null, protein: 30, carbs: 50, fat: 10 } });
    const totals = computeDietDraftTotals(state, new Map());
    expect(validateDietDraft(state, totals).ok).toBe(false);
    const withAuthor = run(state, { type: 'setAuthor', author: 'self' });
    expect(validateDietDraft(withAuthor, computeDietDraftTotals(withAuthor, new Map())).ok).toBe(true);
    expect(putDietPlanSchema.safeParse(draftToPutInput(withAuthor)).success).toBe(true);
  });
});

describe('CP-N3.2 (correções) — rebaseDietDraft (M1/M5)', () => {
  it('mantém o plan atual e troca serverPlan, baseRevision, initial e usedIds', () => {
    const state = createDietDraft(serverPlanFixture(4), OPTIONS);
    const edited = dietDraftReducer(state, { type: 'updateMeal', mealId: 'm1', patch: { name: 'Depois do envio' } });
    const saved = serverPlanFixture(5);
    const rebased = rebaseDietDraft(edited, saved);
    expect(rebased.plan).toBe(edited.plan);
    expect(rebased.serverPlan).toBe(saved);
    expect(rebased.baseRevision).toBe(5);
    expect(rebased.initial).toEqual(draftPlanFromResponse(saved));
    expect(isDietDraftDirty(rebased)).toBe(true);
    for (const id of edited.usedIds) expect(rebased.usedIds).toContain(id);
  });
});

describe('CP-N3.2 — baseRevision (D11) e comparação (C1)', () => {
  afterEach(() => clearKnownDietRevision());

  it('regra da D11: servidor > R+1 do próprio DELETE > 0', () => {
    expect(resolveDietBaseRevision(5, 9)).toBe(5);
    expect(resolveDietBaseRevision(null, 9)).toBe(9);
    expect(resolveDietBaseRevision(null, null)).toBe(0);
    rememberDeletedDietRevision('user-1', 4);
    expect(getKnownRevisionAfterDelete('user-1')).toBe(5);
    const draft = createDietDraft(null, { ...OPTIONS, knownRevisionAfterDelete: getKnownRevisionAfterDelete('user-1') });
    expect(draft.baseRevision).toBe(5);
  });

  it('overwrite manda o PUT sem baseRevision', () => {
    const state = createDietDraft(serverPlanFixture(7), OPTIONS);
    expect(draftToPutInput(state).baseRevision).toBe(7);
    expect('baseRevision' in draftToPutInput(state, { overwrite: true })).toBe(false);
  });

  it('sameDietPlanContent ignora baseRevision e ordem de chaves', () => {
    const state = createDietDraft(serverPlanFixture(7), OPTIONS);
    const a = draftToPutInput(state);
    const b = { ...draftToPutInput(state, { overwrite: true }), baseRevision: 99 };
    expect(sameDietPlanContent(a, b)).toBe(true);
    const changed = draftToPutInput(run(state, { type: 'updateMeal', mealId: 'm1', patch: { name: 'Desjejum' } }));
    expect(sameDietPlanContent(a, changed)).toBe(false);
  });
});

// ─── Fluxo de salvar (model/dietSaveFlow.ts) ─────────────────────────────────

describe('CP-N3.2 — runDietPlanSave: saved, 409, 409 sem servidor, offline e C1', () => {
  const AxiosError = jest.requireActual<typeof import('axios')>('axios').AxiosError;

  function httpError(status: number, code?: string, errors?: unknown): InstanceType<typeof AxiosError> {
    const config = { headers: {} } as never;
    return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
      status,
      statusText: '',
      headers: {},
      config,
      data: { success: false, code, errors },
    });
  }

  function savable(): { state: DietDraftState; body: ReturnType<typeof draftToPutInput>; validation: ReturnType<typeof validateDietDraft> } {
    const state = createDietDraft(serverPlanFixture(4), OPTIONS);
    return {
      state,
      body: draftToPutInput(state),
      validation: validateDietDraft(state, computeDietDraftTotals(state, new Map([[FOOD_ID, RICE]]))),
    };
  }

  function deps(overrides: Partial<Parameters<typeof runDietPlanSave>[0]> = {}): Parameters<typeof runDietPlanSave>[0] {
    return {
      isOffline: () => false,
      put: jest.fn(() => Promise.resolve(serverPlanFixture(5))),
      get: jest.fn(() => Promise.resolve(serverPlanFixture(5))),
      validationFromServer: () => ({ ok: false, issues: [], byKey: {} }),
      ...overrides,
    };
  }

  it('saved: PUT 200 devolve a resposta', async () => {
    const { body, validation } = savable();
    expect(validation.ok).toBe(true);
    const outcome = await runDietPlanSave(deps(), { body, validation });
    expect(outcome).toMatchObject({ status: 'saved', alreadySaved: false });
  });

  it('validação local falha antes de tudo (nem olha a rede)', async () => {
    const { body } = savable();
    const put = jest.fn();
    const invalid = { ok: false, issues: [], byKey: {} };
    const outcome = await runDietPlanSave(deps({ put, isOffline: () => true }), { body, validation: invalid });
    expect(outcome.status).toBe('validationError');
    expect(put).not.toHaveBeenCalled();
  });

  it('offline: sem internet antes, ou PUT sem resposta', async () => {
    const { body, validation } = savable();
    const put = jest.fn();
    expect((await runDietPlanSave(deps({ isOffline: () => true, put }), { body, validation })).status).toBe('offline');
    expect(put).not.toHaveBeenCalled();
    const network = new AxiosError('Network Error', 'ERR_NETWORK', { headers: {} } as never);
    expect((await runDietPlanSave(deps({ put: () => Promise.reject(network) }), { body, validation })).status).toBe('offline');
  });

  it('B5: PUT que passou do tempo → timedOut (não offline); erro que não é do axios → error', async () => {
    const { body, validation } = savable();
    const timeout = new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', { headers: {} } as never);
    expect((await runDietPlanSave(deps({ put: () => Promise.reject(timeout) }), { body, validation })).status).toBe('timedOut');
    const odd = await runDietPlanSave(deps({ put: () => Promise.reject(new Error('boom')) }), { body, validation });
    expect(odd.status).toBe('error');
  });

  it('M5: 409 e o servidor tem o corpo do PUT sem resposta anterior → onRebase + PUT de novo com a revision do servidor', async () => {
    const { state, validation } = savable();
    // O corpo que ficou sem resposta (já gravado no servidor como revision 5)…
    const failedBody = draftToPutInput(state);
    const landed = serverPlanFixture(5);
    // …e o rascunho atual, editado depois.
    const edited = dietDraftReducer(state, { type: 'updateMeal', mealId: 'm1', patch: { name: 'Editado depois' } });
    const body = draftToPutInput(edited);
    const saved = serverPlanFixture(6);
    const put = jest
      .fn<Promise<DietPlanResponse>, [PutDietPlanInput]>()
      .mockRejectedValueOnce(httpError(409, 'dietPlan/revision-conflict'))
      .mockResolvedValueOnce(saved);
    const onRebase = jest.fn();
    const outcome = await runDietPlanSave(deps({ put, get: () => Promise.resolve(landed), onRebase }), {
      body,
      validation,
      lastNetworkFailedBody: failedBody,
    });
    expect(outcome).toEqual({ status: 'saved', plan: saved, alreadySaved: false });
    expect(onRebase).toHaveBeenCalledWith(landed);
    expect(put.mock.calls[1][0]).toEqual({ ...body, baseRevision: 5 });
  });

  it('M5: rebase só uma vez — um 2º 409 vira conflito normal', async () => {
    const { state, validation } = savable();
    const failedBody = draftToPutInput(state);
    const edited = dietDraftReducer(state, { type: 'updateMeal', mealId: 'm1', patch: { name: 'Editado depois' } });
    const put = jest.fn(() => Promise.reject(httpError(409, 'dietPlan/revision-conflict')));
    const landed = serverPlanFixture(5);
    const outcome = await runDietPlanSave(deps({ put, get: () => Promise.resolve(landed) }), {
      body: draftToPutInput(edited),
      validation,
      lastNetworkFailedBody: failedBody,
    });
    expect(outcome).toEqual({ status: 'conflict', serverPlan: landed });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('409 + outra dieta no servidor → conflict', async () => {
    const { body, validation } = savable();
    const other = serverPlanFixture(6);
    other.meals[0].name = 'Mudou em outro aparelho';
    const outcome = await runDietPlanSave(
      deps({ put: () => Promise.reject(httpError(409, 'dietPlan/revision-conflict')), get: () => Promise.resolve(other) }),
      { body, validation },
    );
    expect(outcome).toEqual({ status: 'conflict', serverPlan: other });
  });

  it('409 + GET sem dieta (404) → conflictWithoutServerPlan', async () => {
    const { body, validation } = savable();
    const outcome = await runDietPlanSave(
      deps({ put: () => Promise.reject(httpError(409, 'dietPlan/revision-conflict')), get: () => Promise.resolve(null) }),
      { body, validation },
    );
    expect(outcome).toEqual({ status: 'conflictWithoutServerPlan' });
  });

  it('C1: 409, mas o servidor já tem exatamente este rascunho → saved (alreadySaved)', async () => {
    const { body, validation } = savable();
    const same = serverPlanFixture(5);
    const outcome = await runDietPlanSave(
      deps({ put: () => Promise.reject(httpError(409, 'dietPlan/revision-conflict')), get: () => Promise.resolve(same) }),
      { body, validation },
    );
    expect(outcome).toEqual({ status: 'saved', plan: same, alreadySaved: true });
  });

  it('400 com errors[] → validationError pelo servidor; outro erro → error', async () => {
    const { body, validation } = savable();
    const fromServer = { ok: false, issues: [], byKey: { x: [] } } as never;
    const outcome = await runDietPlanSave(
      deps({
        put: () => Promise.reject(httpError(400, 'validation/failed', [{ field: 'meals.0.name', message: 'errors.validation.required' }])),
        validationFromServer: () => fromServer,
      }),
      { body, validation },
    );
    expect(outcome).toEqual({ status: 'validationError', validation: fromServer });
    const other = await runDietPlanSave(deps({ put: () => Promise.reject(httpError(500)) }), { body, validation });
    expect(other.status).toBe('error');
  });
});
