// apps/mobile/src/features/diet/hooks/useSaveDietPlan.cpN32.test.tsx
// CP-N3.2 — O hook de salvar liga o fluxo (dietSaveFlow) ao cache e ao
// rascunho: saved (setQueryData com a resposta + rascunho reaberto limpo),
// 409 (a ativa no cache vira a do servidor), 409 sem servidor (null),
// offline (o rascunho fica; guarda o corpo sem resposta) e C1 (409 com o mesmo conteúdo).
// Correções: M1 (edição durante o salvar não some), M5 (409 depois de um PUT
// sem resposta que chegou → rebase em silêncio), B1 (toque duplo = 'busy'),
// B5 (timeout ≠ sem internet) e M2 (R+1 gravado por conta).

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
jest.mock('./useRequireOnline', () => ({
  isDietOffline: jest.fn(() => false),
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

import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import type { ReactNode } from 'react';
import { DIET_DEFAULT_DAY_TYPE_ID, type DietPlanResponse } from '@blendi/shared';

import { getDietPlan, putDietPlan } from '../api/dietPlan.service';
import { resetDietDraftStore, useDietDraftStore } from '../model/dietDraftStore';
import { clearKnownDietRevision, getKnownRevisionAfterDelete, rememberDeletedDietRevision } from '../model/dietRevision';
import { dietQueryKeys } from './dietQueryKeys';
import { useSaveDietPlan } from './useSaveDietPlan';
import { isDietOffline } from './useRequireOnline';

const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 400, protein: 30, carbs: 40, fat: 12 };

function planFixture(revision: number, mealName = 'Almoço'): DietPlanResponse {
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
        name: mealName,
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

function httpError(status: number, code?: string): AxiosError {
  const config = { headers: {} } as never;
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, code },
  });
}

const clients: QueryClient[] = [];
const OPTIONS = { allDaysName: 'diet.dayTypes.allDays' };
const NO_FOODS = new Map();

function setup(
  serverPlan: DietPlanResponse | null,
  knownRevisionAfterDelete: number | null = null,
): { queryClient: QueryClient; result: { current: ReturnType<typeof useSaveDietPlan> } } {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(queryClient);
  queryClient.setQueryData(dietQueryKeys.dietPlanActive, serverPlan);
  useDietDraftStore.getState().start(serverPlan, { ...OPTIONS, knownRevisionAfterDelete });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useSaveDietPlan({ loadedFoods: NO_FOODS }), { wrapper });
  return { queryClient, result };
}

function renameMeal(name: string): void {
  useDietDraftStore.getState().dispatch({ type: 'updateMeal', mealId: 'm1', patch: { name } });
}

beforeEach(() => {
  jest.mocked(getDietPlan).mockReset();
  jest.mocked(putDietPlan).mockReset();
  jest.mocked(isDietOffline).mockReturnValue(false);
  clearKnownDietRevision();
  resetDietDraftStore();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('CP-N3.2 — useSaveDietPlan', () => {
  it('saved: cache recebe a resposta e o rascunho reabre limpo com a revision nova', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Almoço leve');
    const saved = planFixture(4, 'Almoço leve');
    jest.mocked(putDietPlan).mockResolvedValue(saved);

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });

    expect(status).toBe('saved');
    expect(jest.mocked(putDietPlan).mock.calls[0][0].baseRevision).toBe(3);
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(saved);
    const draft = useDietDraftStore.getState().draft;
    expect(draft?.baseRevision).toBe(4);
    expect(draft?.plan).toEqual(draft?.initial);
  });

  it('D11: sem dieta depois do próprio DELETE, o PUT vai com R+1 e o R+1 é esquecido no sucesso', async () => {
    rememberDeletedDietRevision('user-1', 6);
    const { result } = setup(null, getKnownRevisionAfterDelete('user-1'));
    useDietDraftStore.getState().dispatch({ type: 'setAuthor', author: 'self' });
    useDietDraftStore.getState().dispatch({ type: 'addMeal', mealId: 'm1', optionId: 'o1', input: { name: 'Almoço' } });
    useDietDraftStore.getState().dispatch({ type: 'setOptionMode', mealId: 'm1', optionId: 'o1', mode: 'total' });
    useDietDraftStore.getState().dispatch({ type: 'setOptionTotals', mealId: 'm1', optionId: 'o1', totals: TOTALS });
    jest.mocked(putDietPlan).mockResolvedValue(planFixture(8));

    await act(async () => {
      await result.current.save();
    });

    expect(jest.mocked(putDietPlan).mock.calls[0][0].baseRevision).toBe(7);
    expect(getKnownRevisionAfterDelete('user-1')).toBeNull();
  });

  it('409 com outra dieta: a ativa no cache vira a do servidor; o rascunho fica', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Minha versão');
    const other = planFixture(5, 'Versão do outro aparelho');
    jest.mocked(putDietPlan).mockRejectedValue(httpError(409, 'dietPlan/revision-conflict'));
    jest.mocked(getDietPlan).mockResolvedValue(other);

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });

    expect(status).toBe('conflict');
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(other);
    expect(useDietDraftStore.getState().draft?.plan.meals[0].name).toBe('Minha versão');

    // "Carregar a versão nova": o rascunho passa a ser o do servidor.
    act(() => result.current.loadServerVersion(other));
    expect(useDietDraftStore.getState().draft?.plan.meals[0].name).toBe('Versão do outro aparelho');
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(5);
  });

  it('409 sem dieta no servidor: cache vira null; "Salvar por cima" manda sem baseRevision', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Minha versão');
    jest.mocked(putDietPlan).mockRejectedValueOnce(httpError(409, 'dietPlan/revision-conflict'));
    jest.mocked(getDietPlan).mockResolvedValue(null);

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('conflictWithoutServerPlan');
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toBeNull();

    jest.mocked(putDietPlan).mockResolvedValueOnce(planFixture(1, 'Minha versão'));
    await act(async () => {
      status = (await result.current.save({ overwrite: true })).status;
    });
    expect(status).toBe('saved');
    expect('baseRevision' in jest.mocked(putDietPlan).mock.calls[1][0]).toBe(false);
  });

  it('offline: nem tenta o PUT; falha de rede no PUT guarda o corpo sem resposta', async () => {
    const { result } = setup(planFixture(3));
    renameMeal('Sem internet');
    jest.mocked(isDietOffline).mockReturnValue(true);

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('offline');
    expect(putDietPlan).not.toHaveBeenCalled();
    expect(useDietDraftStore.getState().lastNetworkFailedBody).toBeNull();

    jest.mocked(isDietOffline).mockReturnValue(false);
    jest.mocked(putDietPlan).mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK', { headers: {} } as never));
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('offline');
    expect(useDietDraftStore.getState().lastNetworkFailedBody?.meals?.[0].name).toBe('Sem internet');
    expect(useDietDraftStore.getState().draft?.plan.meals[0].name).toBe('Sem internet');
  });

  it('C1: o PUT que "falhou" tinha chegado — 409 com o mesmo conteúdo vira saved', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Chegou');
    const alreadyThere = planFixture(4, 'Chegou');
    jest.mocked(putDietPlan).mockRejectedValue(httpError(409, 'dietPlan/revision-conflict'));
    jest.mocked(getDietPlan).mockResolvedValue(alreadyThere);

    let outcome: Awaited<ReturnType<ReturnType<typeof useSaveDietPlan>['save']>> | null = null;
    await act(async () => {
      outcome = await result.current.save();
    });
    expect(outcome).toEqual({ status: 'saved', plan: alreadyThere, alreadySaved: true });
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(alreadyThere);
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(4);
  });
  it('M1: edição feita DURANTE o PUT não some — rebase (plan atual, revision e initial da resposta)', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Enviado');
    const saved = planFixture(4, 'Enviado');
    let resolvePut: (plan: DietPlanResponse) => void = () => undefined;
    jest.mocked(putDietPlan).mockImplementation(
      () =>
        new Promise<DietPlanResponse>(resolve => {
          resolvePut = resolve;
        }),
    );

    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.save();
    });
    // Enquanto o PUT está no ar, a pessoa muda o nome de novo.
    renameMeal('Mudei no meio');
    await act(async () => {
      resolvePut(saved);
      await pending;
    });

    const draft = useDietDraftStore.getState().draft;
    expect(draft?.plan.meals[0].name).toBe('Mudei no meio');
    expect(draft?.baseRevision).toBe(4);
    expect(draft?.serverPlan).toEqual(saved);
    expect(draft?.initial.meals[0].name).toBe('Enviado');
    // Continua "alterada" só pelo que mudou depois do corpo enviado.
    expect(useDietDraftStore.getState().draft?.plan).not.toEqual(draft?.initial);
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(saved);

    // Desfazer a edição do meio volta a "sem alteração".
    renameMeal('Enviado');
    const after = useDietDraftStore.getState().draft;
    expect(after?.plan).toEqual(after?.initial);
  });

  it('B1: toque duplo — o segundo save devolve busy e não chama o PUT de novo', async () => {
    const { result } = setup(planFixture(3));
    renameMeal('Dois toques');
    let resolvePut: (plan: DietPlanResponse) => void = () => undefined;
    jest.mocked(putDietPlan).mockImplementation(
      () =>
        new Promise<DietPlanResponse>(resolve => {
          resolvePut = resolve;
        }),
    );

    let first: Promise<unknown> = Promise.resolve();
    let second: unknown = null;
    await act(async () => {
      first = result.current.save();
      second = await result.current.save();
    });
    expect(second).toEqual({ status: 'busy' });
    await act(async () => {
      resolvePut(planFixture(4, 'Dois toques'));
      await first;
    });
    expect(putDietPlan).toHaveBeenCalledTimes(1);
  });

  it('B5: timeout com rede é timedOut (não "sem internet") e guarda o corpo para o C1', async () => {
    const { result } = setup(planFixture(3));
    renameMeal('Lento');
    jest.mocked(putDietPlan).mockRejectedValue(new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', { headers: {} } as never));

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('timedOut');
    expect(useDietDraftStore.getState().lastNetworkFailedBody?.meals?.[0].name).toBe('Lento');
  });

  it('M5: o PUT sem resposta tinha chegado e a pessoa editou depois — 409 vira rebase em silêncio e o PUT vai de novo', async () => {
    const { queryClient, result } = setup(planFixture(3));
    renameMeal('Primeira');
    jest.mocked(putDietPlan).mockRejectedValueOnce(new AxiosError('timeout', 'ECONNABORTED', { headers: {} } as never));
    await act(async () => {
      await result.current.save();
    });

    // O 1º PUT chegou (servidor em 4 com "Primeira"); a pessoa muda e salva de novo.
    renameMeal('Segunda');
    const landed = planFixture(4, 'Primeira');
    const savedAgain = planFixture(5, 'Segunda');
    jest.mocked(putDietPlan)
      .mockRejectedValueOnce(httpError(409, 'dietPlan/revision-conflict'))
      .mockResolvedValueOnce(savedAgain);
    jest.mocked(getDietPlan).mockResolvedValue(landed);

    let outcome: Awaited<ReturnType<ReturnType<typeof useSaveDietPlan>['save']>> | null = null;
    await act(async () => {
      outcome = await result.current.save();
    });

    expect(outcome).toEqual({ status: 'saved', plan: savedAgain, alreadySaved: false });
    const calls = jest.mocked(putDietPlan).mock.calls;
    expect(calls[1][0].baseRevision).toBe(3);
    expect(calls[2][0].baseRevision).toBe(4);
    expect(calls[2][0].meals?.[0].name).toBe('Segunda');
    expect(queryClient.getQueryData(dietQueryKeys.dietPlanActive)).toEqual(savedAgain);
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(5);
    expect(useDietDraftStore.getState().lastNetworkFailedBody).toBeNull();
  });

  it('M5: sem PUT sem resposta antes, o mesmo 409 continua sendo conflito', async () => {
    const { result } = setup(planFixture(3));
    renameMeal('Minha');
    jest.mocked(putDietPlan).mockRejectedValue(httpError(409, 'dietPlan/revision-conflict'));
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(4, 'Outro aparelho'));

    let status = '';
    await act(async () => {
      status = (await result.current.save()).status;
    });
    expect(status).toBe('conflict');
    expect(putDietPlan).toHaveBeenCalledTimes(1);
  });
});
