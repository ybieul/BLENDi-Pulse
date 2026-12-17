// CP-N3.3 (Tarefa 0 no app) — ajustes do N3.2 com os contratos novos da API:
//   • servingLabel da resposta chega ao editor (dieta e refeição salva — T7);
//   • D11: o 404 dietPlan/not-found com data.revision vira o baseRevision
//     (guardado por conta; rascunho sem dieta de origem refaz o PUT com ela,
//     sem "Salvar a sua por cima?"); sem revision, o fluxo antigo;
//   • reason do 400 de item sem conta → diet.unresolved.<reason> no item
//     (PUT da dieta e refeição salva) e guardado para o editor da refeição.

const mockDisk = new Map<string, string>();
jest.mock('../../../config/storage', () => ({
  createAppStorage: (namespace: string) => ({
    getString: (key: string) => mockDisk.get(`${namespace}:${key}`),
    set: (key: string, value: string | number | boolean) => mockDisk.set(`${namespace}:${key}`, String(value)),
    delete: (key: string) => mockDisk.delete(`${namespace}:${key}`),
  }),
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});

import { AxiosError, type AxiosAdapter } from 'axios';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_PLAN_ERROR_CODES,
  type DietPlanResponse,
  type PutDietPlanInput,
  type SavedMealResponse,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { getDietPlan } from '../api/dietPlan.service';
import { DietServiceError, toDietServiceError } from '../api/dietServiceError';
import { serverItemsFromPlan } from '../hooks/useDietDraftLiveTotals';
import { createDietDraft, draftToPutInput, type DietDraftFoodItem } from './dietDraft';
import { resetDietDraftStore, useDietDraftStore } from './dietDraftStore';
import { dietFieldErrorMessage, issuesFromFieldErrors } from './dietDraftValidation';
import {
  clearKnownDietRevision,
  getKnownRevisionAfterDelete,
  rememberDeletedDietRevision,
  rememberServerDietRevision,
} from './dietRevision';
import { runDietPlanSave, type DietSaveFlowDeps } from './dietSaveFlow';
import { savedMealDraftFromResponse, savedMealErrorsFromServer } from './savedMealForm';

const FOOD_ID = 'a'.repeat(24);
const STAMP = '2026-12-16T12:00:00.000Z';
const NUTRIENTS = { calories: 208, protein: 4.3, carbs: 44.8, fat: 0.5 };
const OPTIONS = { allDaysName: 'Todos os dias' };

function servingItem(id: string, servingLabel?: string | null) {
  return {
    kind: 'food' as const,
    id,
    userFoodId: FOOD_ID,
    quantity: 1,
    unit: 'serving' as const,
    servingId: 'cup',
    ...(servingLabel !== undefined && { servingLabel }),
    food: { name: 'Arroz', brand: null, base: 'per_100g' as const, archived: false },
    nutrients: NUTRIENTS,
    resolvedGrams: 160,
    resolvedMl: null,
    unresolved: null,
  };
}

function planFixture(revision = 4): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 1,
    revision,
    activeFrom: '2026-12-10' as DietPlanResponse['activeFrom'],
    activeTo: null,
    status: 'active',
    author: 'nutritionist',
    source: 'manual',
    format: 'foods',
    declaredTargets: null,
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [1, 2, 3, 4, 5, 6, 7], declaredTargets: null }],
    meals: [
      {
        id: 'm1',
        name: 'Almoço',
        time: '12:00',
        mealSlot: null,
        dayTypeIds: [],
        referenceOptionId: 'o1',
        options: [
          {
            id: 'o1',
            label: 'a',
            items: [servingItem('i1', '1 xícara'), servingItem('i2', null), servingItem('i3')],
            declaredTotals: null,
            totals: NUTRIENTS,
            totalsSource: 'items',
          },
        ],
        totals: NUTRIENTS,
      },
    ],
    dayTotals: [],
    unresolvedItems: [],
    hasArchivedFood: false,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

function httpError(status: number, body: Record<string, unknown>): AxiosError {
  const config = { headers: {} } as never;
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, ...body },
  });
}

beforeEach(() => {
  mockDisk.clear();
  resetDietDraftStore();
});

// ─── servingLabel (T7) ───────────────────────────────────────────────────────

describe('CP-N3.3 — servingLabel da resposta', () => {
  it('dieta: serverItemsFromPlan leva o rótulo (null e ausente viram null)', () => {
    const items = serverItemsFromPlan(planFixture());
    expect(items.get('i1')?.servingLabel).toBe('1 xícara');
    expect(items.get('i2')?.servingLabel).toBeNull();
    expect(items.get('i3')?.servingLabel).toBeNull();
  });

  it('refeição salva: savedMealDraftFromResponse leva o rótulo pelo id local', () => {
    const meal = {
      id: 's'.repeat(24),
      name: 'Marmita',
      mealSlot: 'lunch',
      items: [servingItem('ignored', 'Concha')],
      totals: NUTRIENTS,
      hasArchivedFood: false,
      unresolvedItems: [],
      createdAt: STAMP,
      updatedAt: STAMP,
    } as unknown as SavedMealResponse;
    const { draft, serverItems } = savedMealDraftFromResponse(meal, () => 'local-1');
    expect(draft.items[0]?.id).toBe('local-1');
    expect(serverItems.get('local-1')?.servingLabel).toBe('Concha');
  });
});

// ─── D11 com data.revision ───────────────────────────────────────────────────

describe('CP-N3.3 — 404 dietPlan/not-found com data.revision (D11)', () => {
  let reply: { status: number; data: unknown } = { status: 200, data: null };
  const adapter: AxiosAdapter = config =>
    Promise.resolve().then(() => {
      const response = { status: reply.status, statusText: '', headers: {}, config, data: reply.data };
      if (reply.status >= 400) throw new AxiosError('fail', 'ERR_BAD_REQUEST', config, {}, response);
      return response;
    });
  beforeAll(() => {
    api.defaults.adapter = adapter;
  });

  it('getDietPlan devolve null e entrega a revision do 404', async () => {
    reply = { status: 404, data: { success: false, code: DIET_PLAN_ERROR_CODES.notFound, data: { revision: 9 } } };
    const onNotFoundRevision = jest.fn();
    await expect(getDietPlan(undefined, { onNotFoundRevision })).resolves.toBeNull();
    expect(onNotFoundRevision).toHaveBeenCalledWith(9);
  });

  it('conta sem histórico (404 sem data) → revision null', async () => {
    reply = { status: 404, data: { success: false, code: DIET_PLAN_ERROR_CODES.notFound } };
    const onNotFoundRevision = jest.fn();
    await expect(getDietPlan(undefined, { onNotFoundRevision })).resolves.toBeNull();
    expect(onNotFoundRevision).toHaveBeenCalledWith(null);
  });

  it('rememberServerDietRevision guarda a revision (não R+1) por conta; null não apaga o que havia', () => {
    rememberDeletedDietRevision('user-1', 6);
    expect(getKnownRevisionAfterDelete('user-1')).toBe(7);
    rememberServerDietRevision('user-1', null);
    expect(getKnownRevisionAfterDelete('user-1')).toBe(7);
    rememberServerDietRevision('user-1', 12);
    expect(getKnownRevisionAfterDelete('user-1')).toBe(12);
    expect(getKnownRevisionAfterDelete('user-2')).toBeNull();
    rememberServerDietRevision(null, 3);
    rememberServerDietRevision('user-1', -1);
    expect(getKnownRevisionAfterDelete('user-1')).toBe(12);
    clearKnownDietRevision();
    expect(getKnownRevisionAfterDelete('user-1')).toBeNull();
  });

  it('primeira dieta depois de DELETE em outro aparelho: o rascunho nasce com a revision do 404', () => {
    rememberServerDietRevision('user-1', 12);
    const draft = createDietDraft(null, { ...OPTIONS, knownRevisionAfterDelete: getKnownRevisionAfterDelete('user-1') });
    expect(draftToPutInput(draft).baseRevision).toBe(12);
  });

  function emptyDraftBody(baseRevision: number) {
    const draft = createDietDraft(null, { ...OPTIONS, knownRevisionAfterDelete: baseRevision });
    return draftToPutInput(draft);
  }

  function deps(overrides: Partial<DietSaveFlowDeps>): DietSaveFlowDeps {
    return {
      isOffline: () => false,
      put: jest.fn(),
      get: jest.fn(() => Promise.resolve(null)),
      validationFromServer: () => ({ ok: false, issues: [], byKey: {} }),
      ...overrides,
    };
  }
  const ok = { ok: true, issues: [], byKey: {} };
  const conflict = () => toDietServiceError(httpError(409, { code: DIET_PLAN_ERROR_CODES.revisionConflict }));

  it('rascunho sem dieta de origem + 409 + 404 com revision → PUT de novo com ela, sem perguntar', async () => {
    const saved = planFixture(13);
    const put = jest.fn<Promise<DietPlanResponse>, [PutDietPlanInput]>().mockRejectedValueOnce(conflict()).mockResolvedValueOnce(saved);
    const onBaseRevision = jest.fn();
    const outcome = await runDietPlanSave(deps({ put, notFoundRevision: () => 12, onBaseRevision }), {
      body: emptyDraftBody(0),
      validation: ok,
      startedWithoutServerPlan: true,
    });
    expect(outcome).toEqual({ status: 'saved', plan: saved, alreadySaved: false });
    expect(put).toHaveBeenCalledTimes(2);
    expect(put.mock.calls[1]?.[0]).toMatchObject({ baseRevision: 12 });
    expect(onBaseRevision).toHaveBeenCalledWith(12);
  });

  it('segundo 409 no reenvio → pergunta (sem laço)', async () => {
    const put = jest.fn().mockRejectedValue(conflict());
    const outcome = await runDietPlanSave(deps({ put, notFoundRevision: () => 12 }), {
      body: emptyDraftBody(0),
      validation: ok,
      startedWithoutServerPlan: true,
    });
    expect(outcome).toEqual({ status: 'conflictWithoutServerPlan' });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('rascunho que partiu de uma dieta desativada em outro aparelho → continua perguntando', async () => {
    const put = jest.fn().mockRejectedValue(conflict());
    const outcome = await runDietPlanSave(deps({ put, notFoundRevision: () => 12 }), {
      body: emptyDraftBody(4),
      validation: ok,
      startedWithoutServerPlan: false,
    });
    expect(outcome).toEqual({ status: 'conflictWithoutServerPlan' });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('404 sem revision (API antiga / sem histórico) → pergunta como no N3.2', async () => {
    const put = jest.fn().mockRejectedValue(conflict());
    const outcome = await runDietPlanSave(deps({ put, notFoundRevision: () => null }), {
      body: emptyDraftBody(0),
      validation: ok,
      startedWithoutServerPlan: true,
    });
    expect(outcome).toEqual({ status: 'conflictWithoutServerPlan' });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('"Salvar por cima" (sem baseRevision) não entra no reenvio', async () => {
    const put = jest.fn().mockRejectedValue(conflict());
    const overwrite = emptyDraftBody(0);
    delete overwrite.baseRevision;
    const outcome = await runDietPlanSave(deps({ put, notFoundRevision: () => 12 }), {
      body: overwrite,
      validation: ok,
      startedWithoutServerPlan: true,
    });
    expect(outcome).toEqual({ status: 'conflictWithoutServerPlan' });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('store.setBaseRevision troca só o baseRevision (o rascunho não fica "alterado")', () => {
    useDietDraftStore.getState().start(null, { ...OPTIONS, knownRevisionAfterDelete: 0 });
    const before = useDietDraftStore.getState().draft;
    useDietDraftStore.getState().setBaseRevision(12);
    const after = useDietDraftStore.getState().draft;
    expect(after?.baseRevision).toBe(12);
    expect(after?.plan).toBe(before?.plan);
  });
});

// ─── reason no 400 ───────────────────────────────────────────────────────────

describe('CP-N3.3 — reason do 400 de item sem conta', () => {
  const errors = [
    { field: 'meals.0.options.0.items.1', message: 'errors.validation.invalid_option', reason: 'needs_density' },
    { field: 'meals.0.name', message: 'errors.validation.required' },
    { field: 'meals.0.options.0.items.2', message: 'errors.validation.invalid_option', reason: 'motivo_do_futuro' },
  ];

  it('toDietServiceError lê reason; motivo desconhecido não derruba o erro', () => {
    const typed = toDietServiceError(httpError(400, { code: 'validation/invalid-input', errors }));
    expect(typed).toBeInstanceOf(DietServiceError);
    expect(typed.errors).toEqual([
      { field: 'meals.0.options.0.items.1', message: 'errors.validation.invalid_option', reason: 'needs_density' },
      { field: 'meals.0.name', message: 'errors.validation.required' },
      { field: 'meals.0.options.0.items.2', message: 'errors.validation.invalid_option' },
    ]);
  });

  it('dietFieldErrorMessage: com reason → diet.unresolved.<reason>', () => {
    expect(dietFieldErrorMessage({ message: 'x', reason: 'serving_not_found' })).toBe('diet.unresolved.serving_not_found');
    expect(dietFieldErrorMessage({ message: 'errors.validation.required' })).toBe('errors.validation.required');
  });

  it('PUT da dieta: issue no item certo com o motivo; guardado para o editor enquanto o item não muda', () => {
    const state = createDietDraft(planFixture(), OPTIONS);
    const typed = toDietServiceError(httpError(400, { code: 'validation/invalid-input', errors }));
    const validation = issuesFromFieldErrors(state, typed.errors);
    const issue = validation.issues.find(candidate => candidate.itemId === 'i2');
    expect(issue).toMatchObject({ mealId: 'm1', optionId: 'o1', itemId: 'i2', message: 'diet.unresolved.needs_density' });

    useDietDraftStore.setState({ draft: state });
    useDietDraftStore.getState().setServerItemIssues(validation.issues, state.plan);
    const stored = useDietDraftStore.getState().serverItemIssues;
    expect([...stored.keys()]).toEqual(['i2']);
    const item = state.plan.meals[0]?.options[0]?.items[1] as DietDraftFoodItem;
    expect(stored.get('i2')).toEqual({ message: 'diet.unresolved.needs_density', item });

    // Começar de novo (versão nova, troca de conta) esquece.
    useDietDraftStore.getState().start(planFixture(5), OPTIONS);
    expect(useDietDraftStore.getState().serverItemIssues.size).toBe(0);
  });

  it('refeição salva: o motivo vai para o item pelo índice', () => {
    const draft = {
      name: 'Marmita',
      mealSlot: null,
      mode: 'foods' as const,
      items: [
        { kind: 'food' as const, id: 'local-a', userFoodId: FOOD_ID, quantity: 1, unit: 'cup' as const },
        { kind: 'food' as const, id: 'local-b', userFoodId: FOOD_ID, quantity: 1, unit: 'unit' as const },
      ],
      totals: { calories: null, protein: null, carbs: null, fat: null },
    };
    const typed = toDietServiceError(
      httpError(400, {
        code: 'validation/invalid-input',
        errors: [{ field: 'items.1', message: 'errors.validation.invalid_option', reason: 'needs_unit_weight' }],
      }),
    );
    const mapped = savedMealErrorsFromServer(draft, typed.errors);
    expect(mapped.itemErrors).toEqual({ 'local-b': 'diet.unresolved.needs_unit_weight' });
  });
});
