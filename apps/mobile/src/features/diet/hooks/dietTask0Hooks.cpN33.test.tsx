// CP-N3.3 (Tarefa 0 no app) — hooks:
//   • useSaveDietPlan: primeira dieta sem histórico no aparelho + 409 → o GET
//     dá 404 com data.revision → PUT de novo com ela (sem "Salvar a sua por
//     cima?"); a revision fica guardada por conta e sai depois do PUT ok;
//   • useRestoreArchivedFood (POST /user-foods/:id/unarchive): sucesso
//     atualiza o cache e avisa; 403 com data.limit → paywall quota_exhausted;
//     sem internet não chama; toque duplo = uma chamada.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../api/dietPlan.service', () => ({
  getDietPlan: jest.fn(),
  putDietPlan: jest.fn(),
}));
jest.mock('../api/userFoods.service', () => ({ unarchiveUserFood: jest.fn() }));
jest.mock('../api/savedMeals.service', () => ({}));
const mockOffline = jest.fn(() => false);
jest.mock('../../../utils/offlineSubmit.utils', () => ({ isOfflineNow: () => mockOffline() }));
jest.mock('../../../store/network.store', () => ({
  useNetworkStore: (selector: (state: { isConnected: boolean; isInternetReachable: boolean }) => unknown) =>
    selector({ isConnected: true, isInternetReachable: true }),
}));
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { id: string } }) => unknown) => selector({ user: { id: 'user-1' } }),
}));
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
const mockToast = jest.fn<void, [unknown]>();
jest.mock('../../../utils/toast.events', () => ({ showToast: (input: unknown) => mockToast(input) }));
const mockOpenPaywall = jest.fn<void, [string]>();
jest.mock('../../../utils/paywall.utils', () => ({
  openPaywall: (_navigation: unknown, trigger: string) => mockOpenPaywall(trigger),
}));
jest.mock('../../../hooks/useIsPro', () => ({ invalidateProStatus: jest.fn(() => Promise.resolve()) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import type { ReactNode } from 'react';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_PLAN_ERROR_CODES,
  DIET_QUOTA_LIMIT_KEYS,
  FREE_USER_FOODS,
  PLAN_PRO_REQUIRED_CODE,
  type DietPlanResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { getDietPlan, putDietPlan, type GetDietPlanOptions } from '../api/dietPlan.service';
import { toDietServiceError } from '../api/dietServiceError';
import { unarchiveUserFood } from '../api/userFoods.service';
import { resetDietDraftStore, useDietDraftStore } from '../model/dietDraftStore';
import { clearKnownDietRevision, getKnownRevisionAfterDelete } from '../model/dietRevision';
import { dietQueryKeys } from './dietQueryKeys';
import { useRestoreArchivedFood } from './useRestoreArchivedFood';
import { useSaveDietPlan } from './useSaveDietPlan';

const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 400, protein: 30, carbs: 40, fat: 12 };
const FOOD_ID = 'f'.repeat(24);

function planFixture(revision: number): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 1,
    revision,
    activeFrom: '2026-12-16' as DietPlanResponse['activeFrom'],
    activeTo: null,
    status: 'active',
    author: 'self',
    source: 'manual',
    format: 'meal_totals',
    declaredTargets: null,
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [], declaredTargets: null }],
    meals: [
      {
        id: 'm1',
        name: 'Almoço',
        time: null,
        mealSlot: null,
        dayTypeIds: [],
        referenceOptionId: 'o1',
        options: [{ id: 'o1', label: 'a', items: null, declaredTotals: TOTALS, totals: TOTALS, totalsSource: 'totals' }],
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

const FOOD: UserFoodResponse = {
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
  origin: 'manual',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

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

const clients: QueryClient[] = [];
function newClient(): QueryClient {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  clients.push(queryClient);
  return queryClient;
}
function wrapperFor(queryClient: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

beforeEach(() => {
  jest.mocked(getDietPlan).mockReset();
  jest.mocked(putDietPlan).mockReset();
  jest.mocked(unarchiveUserFood).mockReset();
  mockOffline.mockReturnValue(false);
  mockToast.mockClear();
  mockOpenPaywall.mockClear();
  clearKnownDietRevision();
  resetDietDraftStore();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('CP-N3.3 — useSaveDietPlan com a revision do 404 (D11)', () => {
  it('reinstalou / DELETE em outro aparelho: 409 → 404 com revision → PUT de novo com ela, salvo', async () => {
    const queryClient = newClient();
    queryClient.setQueryData(dietQueryKeys.dietPlanActive, null);
    useDietDraftStore.getState().start(null, { allDaysName: 'diet.dayTypes.allDays', knownRevisionAfterDelete: null });
    useDietDraftStore.getState().dispatch({ type: 'setDeclaredTargets', targets: TOTALS });
    useDietDraftStore.getState().dispatch({ type: 'setAuthor', author: 'self' });

    const saved = planFixture(8);
    jest
      .mocked(putDietPlan)
      .mockRejectedValueOnce(toDietServiceError(httpError(409, { code: DIET_PLAN_ERROR_CODES.revisionConflict })))
      .mockResolvedValueOnce(saved);
    jest.mocked(getDietPlan).mockImplementation((_date?: unknown, options?: GetDietPlanOptions) => {
      options?.onNotFoundRevision?.(7);
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useSaveDietPlan({ loadedFoods: new Map() }), { wrapper: wrapperFor(queryClient) });
    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });

    expect(status).toBe('saved');
    expect(jest.mocked(putDietPlan).mock.calls[0]?.[0]).toMatchObject({ baseRevision: 0 });
    expect(jest.mocked(putDietPlan).mock.calls[1]?.[0]).toMatchObject({ baseRevision: 7 });
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(saved);
    // PUT ok: a revision passa a vir da resposta.
    expect(getKnownRevisionAfterDelete('user-1')).toBeNull();
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(8);
  });

  it('reenvio sem rede: a revision do 404 fica guardada e no rascunho para a próxima tentativa', async () => {
    const queryClient = newClient();
    useDietDraftStore.getState().start(null, { allDaysName: 'diet.dayTypes.allDays', knownRevisionAfterDelete: null });
    useDietDraftStore.getState().dispatch({ type: 'setDeclaredTargets', targets: TOTALS });
    useDietDraftStore.getState().dispatch({ type: 'setAuthor', author: 'self' });

    jest
      .mocked(putDietPlan)
      .mockRejectedValueOnce(toDietServiceError(httpError(409, { code: DIET_PLAN_ERROR_CODES.revisionConflict })))
      .mockRejectedValueOnce(toDietServiceError(new AxiosError('Network Error', 'ERR_NETWORK', { headers: {} } as never)));
    jest.mocked(getDietPlan).mockImplementation((_date?: unknown, options?: GetDietPlanOptions) => {
      options?.onNotFoundRevision?.(7);
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useSaveDietPlan({ loadedFoods: new Map() }), { wrapper: wrapperFor(queryClient) });
    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('offline');
    expect(getKnownRevisionAfterDelete('user-1')).toBe(7);
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(7);
  });
});

describe('CP-N3.3 — useRestoreArchivedFood (POST /user-foods/:id/unarchive)', () => {
  function setup() {
    const queryClient = newClient();
    queryClient.setQueryData(dietQueryKeys.userFood(FOOD_ID), { ...FOOD, archivedAt: STAMP });
    const { result } = renderHook(() => useRestoreArchivedFood(), { wrapper: wrapperFor(queryClient) });
    return { queryClient, result };
  }

  it('sucesso: o alimento no cache volta ativo, listas/dieta invalidadas, toast', async () => {
    jest.mocked(unarchiveUserFood).mockResolvedValue(FOOD);
    const { queryClient, result } = setup();
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    await act(async () => {
      await result.current.restore(FOOD_ID);
    });
    expect(unarchiveUserFood).toHaveBeenCalledWith(FOOD_ID);
    expect(queryClient.getQueryData<UserFoodResponse>(dietQueryKeys.userFood(FOOD_ID))?.archivedAt).toBeNull();
    const keys = invalidate.mock.calls.map(call => JSON.stringify((call[0] as { queryKey?: unknown }).queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify(dietQueryKeys.userFoodsRoot),
        JSON.stringify(dietQueryKeys.dietPlanRoot),
        JSON.stringify(dietQueryKeys.savedMealsRoot),
      ]),
    );
    expect(mockToast).toHaveBeenCalledWith('userFoods.restored');
    expect(result.current.restoringIds.size).toBe(0);
  });

  it('403 com data.limit (cota de ativos do grátis) → paywall quota_exhausted, sem toast de erro', async () => {
    jest
      .mocked(unarchiveUserFood)
      .mockRejectedValue(
        toDietServiceError(
          httpError(403, { code: PLAN_PRO_REQUIRED_CODE, data: { limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS } }),
        ),
      );
    const { queryClient, result } = setup();
    await act(async () => {
      await result.current.restore(FOOD_ID);
    });
    expect(mockOpenPaywall).toHaveBeenCalledWith('quota_exhausted');
    expect(mockToast).not.toHaveBeenCalled();
    expect(queryClient.getQueryData<UserFoodResponse>(dietQueryKeys.userFood(FOOD_ID))?.archivedAt).toBe(STAMP);
  });

  it('outro erro → toast com a mensagem traduzida', async () => {
    jest.mocked(unarchiveUserFood).mockRejectedValue(toDietServiceError(httpError(404, { code: 'userFood/not-found' })));
    const { result } = setup();
    await act(async () => {
      await result.current.restore(FOOD_ID);
    });
    expect(mockOpenPaywall).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it('sem internet: não chama a API (mostra "Precisa de internet")', async () => {
    mockOffline.mockReturnValue(true);
    const { result } = setup();
    await act(async () => {
      await result.current.restore(FOOD_ID);
    });
    expect(unarchiveUserFood).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'diet.common.needsInternet' }));
  });

  it('toque duplo: uma chamada só', async () => {
    let resolve: (food: UserFoodResponse) => void = () => undefined;
    jest.mocked(unarchiveUserFood).mockImplementation(() => new Promise(done => (resolve = done)));
    const { result } = setup();
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = result.current.restore(FOOD_ID);
      await result.current.restore(FOOD_ID);
    });
    expect(result.current.restoringIds.has(FOOD_ID)).toBe(true);
    await act(async () => {
      resolve(FOOD);
      await first;
    });
    expect(unarchiveUserFood).toHaveBeenCalledTimes(1);
  });
});
