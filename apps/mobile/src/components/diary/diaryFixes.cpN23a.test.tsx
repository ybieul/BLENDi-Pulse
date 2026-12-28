// CP-N2.3a — Bugs 1 e 3 do teste do bloco 2 no aparelho (16/12), com o Diário
// real (DiaryDayView), os botões reais (MyStackSection/SupplementCheckItem e
// HydrationSection), o relógio real do app (useToday sob relógio falso) e a
// fila real (pendingBlends.utils sobre armazenamento em memória).
//
// 1. Suplemento marcado em D continuava marcado em D+1: a chave do stack não
//    tinha o dia e o prazo era de 24 h.
// 3. Água sem internet pelo Diário não entrava na fila: o botão do
//    HydrationSection mostrava "ação requer conexão" e retornava antes.

type MockStores = Map<string, string>;
function mockStore(): MockStores {
  const holder = globalThis as { __cpN23aStore?: MockStores };
  holder.__cpN23aStore ??= new Map();
  return holder.__cpN23aStore;
}

// CP-N3.3 — a dieta do Diário tem testes próprios (diaryDiet.cpN33 / dietMarking.cpN33).
jest.mock('../../features/diet/marking/useDiaryDietPlan', () => ({
  useDiaryDietPlan: () => ({ renderPlanned: () => null, dietRow: () => null, sheet: null, unmarkPending: () => undefined }),
}));
jest.mock('../../config/storage', () => ({
  createAppStorage: () => ({
    getString: (key: string) => mockStore().get(key),
    set: (key: string, value: string | number | boolean) => {
      mockStore().set(key, String(value));
    },
    delete: (key: string) => {
      mockStore().delete(key);
    },
  }),
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
let mockOnline = true;
jest.mock('../../store/network.store', () => {
  const state = () => ({ isConnected: mockOnline, isInternetReachable: mockOnline });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
jest.mock('../../store/auth.store', () => {
  const state = { user: { id: 'user-A', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } };
  const useAuthStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
jest.mock('../../hooks/useIsPro', () => ({ useIsPro: () => true, invalidateProStatus: jest.fn() }));
jest.mock('../ui', () => ({ RecipeCardSkeleton: () => null }));
jest.mock('../ui/StaleDataIndicator', () => ({ StaleDataIndicator: () => null }));
jest.mock('../../features/tutorial/TutorialAnchor', () => ({
  TutorialAnchor: ({ children }: { children: import('react').ReactNode }) => children,
}));
jest.mock('../../features/tutorial/useTutorialScrollRef', () => ({ useTutorialScrollRef: () => ({ current: null }) }));
jest.mock('../../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../../utils/queueSyncRequest.utils', () => ({ requestQueueSync: jest.fn() }));

const mockGetNutritionDay = jest.fn<Promise<NutritionDayResponse>, [string]>();
jest.mock('../../services/nutrition.service', () => ({
  getNutritionDay: (date: string) => mockGetNutritionDay(date),
  updateFoodLog: jest.fn(),
  deleteFoodLog: jest.fn(),
  copyFoodLogs: jest.fn(),
  toNutritionServiceError: (error: unknown) => error,
}));
const mockLogWater = jest.fn();
jest.mock('../../services/hydration.service', () => ({
  getHydrationHistory: () => Promise.resolve({ dailyBreakdown: [] }),
  logWater: (...args: unknown[]) => mockLogWater(...args) as unknown,
  deleteHydrationLog: jest.fn(),
  HydrationServiceError: class HydrationServiceError extends Error {},
}));
// "Servidor": o check é do dia em que a busca chega (como o controller faz
// pelo logDate de hoje no fuso da conta).
const mockServerChecks = new Map<string, Set<string>>();
let mockServerDay = '';
const mockGetStack = jest.fn(() =>
  Promise.resolve(
    [{ supplementId: 's1', name: 'Creatina', dosage: '5 g', timing: 'morning' as const, isActive: true, order: 0, dailyTargetCount: 1 }].map(
      item => {
        const checked = mockServerChecks.get(mockServerDay)?.has(item.supplementId) ?? false;
        return { ...item, consumedTodayCount: checked ? 1 : 0, checkedToday: checked, checkedAt: checked ? '2026-12-15T12:00:00.000Z' : null };
      },
    ),
  ),
);
const mockCheckSupplement = jest.fn((supplementId: string) => {
  const set = mockServerChecks.get(mockServerDay) ?? new Set<string>();
  set.add(supplementId);
  mockServerChecks.set(mockServerDay, set);
  return Promise.resolve({});
});
jest.mock('../../services/supplementStack.service', () => ({
  getStack: () => mockGetStack(),
  checkSupplement: (id: string) => mockCheckSupplement(id),
  uncheckSupplement: jest.fn(() => Promise.resolve()),
  updateStack: jest.fn(),
  SupplementStackServiceError: class SupplementStackServiceError extends Error {},
}));
jest.mock('../../services/analytics.service', () => ({ trackEvent: jest.fn() }));
const mockShowToast = jest.fn();
jest.mock('../../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
  dismissToastByKey: jest.fn(),
}));
jest.mock('../../utils/toast.utils', () => ({ showToast: jest.fn() }));
jest.mock('../../config/api', () => ({ api: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../screens/DiaryScreen', () => ({ DiaryScreen: () => null }));
jest.mock('../../screens/ShoppingListDetailScreen', () => ({ ShoppingListDetailScreen: () => null }));
const mockManageScreen = jest.fn();
jest.mock('../../screens/ManageStackScreen', () => ({
  ManageStackScreen: (props: { supplements: unknown[] }) => {
    mockManageScreen(props.supplements);
    return null;
  },
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { LocalDate, NutritionDayResponse } from '@blendi/shared';

import { RegisterContext } from '../../features/register/registerContext';
import { resetDiaryUndoForTests } from '../../features/diary/diaryUndo';
import { resetPendingBlendsSnapshotForTests, resetPendingLogsSnapshotForTests } from '../../features/diary/usePendingBlends';
import { resetTodayClockForTests, setDeviceTimeZoneForTests, useToday } from '../../hooks/useToday';
import { ManageStackRoute } from '../../navigation/TrackNavigator';
import { clearAllPendingBlends, getPendingLogs } from '../../utils/pendingBlends.utils';
import { DiaryDayView } from './DiaryDayView';

// O React Query avisa os componentes num setTimeout(0) — fora do act() (aviso
// "not wrapped in act" intermitente). Aqui, avisa na hora.
notifyManager.setScheduler(callback => callback());

const SP = 'America/Sao_Paulo';
const D = '2026-12-15';
const D1 = '2026-12-16';

function makeDay(localDate: string): NutritionDayResponse {
  return {
    localDate,
    logs: [],
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    targets: {
      localDate, calories: 2000, protein: 150, carbs: 200, fat: 60, hydrationMl: 2500,
      goal: 'Wellness', source: 'user_profile', resolution: 'day',
    },
    remaining: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
    calorieGoal: { hit: false, range: { min: 1800, max: 2200 } },
    hydration: { totalMl: 0, targetMl: 2500, remainingMl: 2500, goalHit: false, entries: [] },
    supplements: { taken: 0, planned: 1 },
  } as unknown as NutritionDayResponse;
}

let client: QueryClient;

function Diary({ withManage = false }: { withManage?: boolean }) {
  const today = useToday();
  return (
    <>
      <DiaryDayView today={today} onManageStack={jest.fn()} />
      {withManage ? <ManageStackRoute /> : null}
    </>
  );
}

function renderDiary(options: { withManage?: boolean } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <RegisterContext.Provider value={{ pressRegister: jest.fn(), openQuickLog: jest.fn(), isSheetPresented: false }}>
        {children}
      </RegisterContext.Provider>
    </QueryClientProvider>
  );
  return render(<Diary {...options} />, { wrapper });
}

/** Rótulo do botão de check: "<nome> <tomadas>/<meta>". */
const checkButton = (progress: string) => screen.getByLabelText(`Creatina ${progress}`);

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-15T23:58:00-03:00') });
  setDeviceTimeZoneForTests(SP);
  resetTodayClockForTests();
  resetDiaryUndoForTests();
  mockStore().clear();
  clearAllPendingBlends();
  resetPendingBlendsSnapshotForTests();
  resetPendingLogsSnapshotForTests();
  mockOnline = true;
  mockServerChecks.clear();
  mockServerDay = D;
  mockGetStack.mockClear();
  mockCheckSupplement.mockClear();
  mockLogWater.mockReset();
  mockShowToast.mockReset();
  mockManageScreen.mockReset();
  mockGetNutritionDay.mockReset().mockImplementation(date => Promise.resolve(makeDay(date)));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});

afterEach(() => {
  client.clear();
  resetTodayClockForTests();
  setDeviceTimeZoneForTests(null);
  resetDiaryUndoForTests();
  jest.useRealTimers();
});

describe('CP-N2.3a — bug 1: o check do suplemento é do dia', () => {
  it('marcado em D → na virada para D+1 a chave muda, busca de novo e aparece desmarcado', async () => {
    renderDiary();
    await waitFor(() => expect(checkButton('0/1')).toBeTruthy());

    // Marca em D: otimista na hora, e o servidor guarda o check de D.
    fireEvent.press(checkButton('0/1'));
    await waitFor(() => expect(checkButton('1/1')).toBeTruthy());
    expect(mockCheckSupplement).toHaveBeenCalledWith('s1');
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(client.getQueryData(['supplementStack', D])).toEqual([expect.objectContaining({ checkedToday: true })]);

    // Meia-noite: o servidor passa a responder pelo dia D+1.
    mockServerDay = D1;
    mockGetStack.mockClear();
    await act(async () => {
      jest.advanceTimersByTime(3 * 60 * 1000);
      await Promise.resolve();
    });

    await waitFor(() => expect(mockGetStack).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(checkButton('0/1')).toBeTruthy());
    expect(client.getQueryData(['supplementStack', D1])).toEqual([expect.objectContaining({ checkedToday: false })]);
    // O de ontem fica como era (não é mais lido por ninguém).
    expect(client.getQueryData(['supplementStack', D])).toEqual([expect.objectContaining({ checkedToday: true })]);
  });

  it('a atualização otimista continua: marca na hora, antes da resposta, na chave do dia', async () => {
    renderDiary();
    await waitFor(() => expect(checkButton('0/1')).toBeTruthy());
    let answer: (value: object) => void = () => undefined;
    mockCheckSupplement.mockImplementationOnce(() => new Promise<object>(resolve => {
      answer = resolve;
    }));

    fireEvent.press(checkButton('0/1'));

    await waitFor(() => expect(checkButton('1/1')).toBeTruthy());
    expect(client.getQueryData(['supplementStack', D])).toEqual([expect.objectContaining({ consumedTodayCount: 1, checkedToday: true })]);
    await act(async () => {
      answer({});
      await Promise.resolve();
    });
  });

  it('o Gerenciar stack lê a MESMA chave do dia (uma busca só)', async () => {
    renderDiary({ withManage: true });
    await waitFor(() => expect(checkButton('0/1')).toBeTruthy());
    await waitFor(() => expect(mockManageScreen).toHaveBeenLastCalledWith([expect.objectContaining({ supplementId: 's1' })]));
    expect(mockGetStack).toHaveBeenCalledTimes(1);
    expect(client.getQueryCache().findAll({ queryKey: ['supplementStack'] }).map(query => query.queryKey)).toEqual([
      ['supplementStack', D],
    ]);
  });

  // CP-N4.2 — o check ganhou fila (antes: avisava e não marcava).
  it('sem internet: marca na hora, entra na fila com o dia e o id, e mostra a nuvem', async () => {
    renderDiary();
    await waitFor(() => expect(checkButton('0/1')).toBeTruthy());
    mockOnline = false;
    fireEvent.press(checkButton('0/1'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [queued] = getPendingLogs() as unknown as Array<{
      type: string;
      supplementId: string;
      localDate: string;
      body: { action: string; localDate: string; clientRequestId: string };
    }>;
    expect(queued).toMatchObject({ type: 'supplement_check', localDate: D, body: { action: 'check', localDate: D } });
    expect(queued?.body.clientRequestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(mockCheckSupplement).not.toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: 'common.actionRequiresConnection' }));
    await waitFor(() => expect(screen.getByLabelText(/^Creatina 1\/1\. /)).toBeTruthy());
    expect(screen.getByTestId(`supplement-pending-${queued?.supplementId}`)).toBeTruthy();
  });
});

describe('CP-N2.3a — bug 3: água sem internet pelo Diário entra na fila', () => {
  // Sem internet desde a abertura (o caso do aparelho): o componente lê a rede
  // no render — o mock do store não re-renderiza ao mudar no meio do teste.
  it('hoje: tocar no BOTÃO sem internet → fila com o dia de hoje e selo "Aguardando envio"', async () => {
    mockOnline = false;
    renderDiary();
    await waitFor(() => expect(screen.getByTestId('hydration-log-water')).toBeTruthy());

    fireEvent.press(screen.getByTestId('hydration-log-water'));

    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [queued] = getPendingLogs() as unknown as Array<{ type: string; body: { amountMl: number; localDate: string } }>;
    expect(queued?.type).toBe('hydration');
    expect(queued?.body).toEqual(expect.objectContaining({ amountMl: 250, localDate: D }));
    expect(mockLogWater).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'register.queued', forceCustom: true });
    expect(mockShowToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: 'common.actionRequiresConnection' }));
    await waitFor(() => expect(screen.getByTestId('diary-water-pending-badge')).toBeTruthy());
  });

  it('dia passado: o copo vai para a fila com o localDate do dia aberto', async () => {
    mockOnline = false;
    renderDiary();
    await waitFor(() => expect(screen.getByTestId('hydration-log-water')).toBeTruthy());
    fireEvent.press(screen.getByTestId('diary-date-previous'));
    await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledWith('2026-12-14'));

    fireEvent.press(screen.getByTestId('hydration-log-water'));

    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    expect((getPendingLogs()[0] as { body: { localDate: LocalDate } }).body.localDate).toBe('2026-12-14');
    await waitFor(() => expect(screen.getByTestId('diary-water-pending-badge')).toBeTruthy());
  });

  it('com internet: envio normal, nada na fila', async () => {
    mockLogWater.mockResolvedValue({ success: true, data: { log: { id: 'w1', amountMl: 250 } } });
    renderDiary();
    await waitFor(() => expect(screen.getByTestId('hydration-log-water')).toBeTruthy());

    fireEvent.press(screen.getByTestId('hydration-log-water'));

    await waitFor(() => expect(mockLogWater).toHaveBeenCalledTimes(1));
    expect(mockLogWater).toHaveBeenCalledWith(250, expect.objectContaining({ localDate: D }));
    expect(getPendingLogs()).toHaveLength(0);
  });
});
