// CP-N2.1 — Aba Diário: segmentos (abre em Dia, tab acessível com seleção),
// navegação de data com limites e "Ontem", resumo com a meta DO DIA,
// suplementos de dia passado só leitura, blend editável só refeição/porção,
// apagar → toast (sem API na janela), item da fila apagado só da fila e
// âncoras do tutorial no lugar.
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { MEAL_SLOTS, type FoodLogResponse, type NutritionDayResponse } from '@blendi/shared';

const TODAY = '2026-12-11';

// CP-N3.3 — a dieta do Diário tem testes próprios (diaryDiet.cpN33 / dietMarking.cpN33).
jest.mock('../features/diet/marking/useDiaryDietPlan', () => ({
  useDiaryDietPlan: () => ({ renderPlanned: () => null, dietRow: () => null, sheet: null, unmarkPending: () => undefined }),
}));
jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../hooks/useToday', () => ({ useToday: () => '2026-12-11' }));
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ user: { timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
jest.mock('../store/network.store', () => {
  const state = () => ({ isConnected: true, isInternetReachable: true });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// CP-N2.3a: o DiaryScreen não usa mais useFocusEffect (só a troca de aba
// volta para Dia — DiaryScreen.segment.cpN23a.test.tsx, com navegadores reais).
jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('../components/ui', () => ({ RecipeCardSkeleton: () => null }));
jest.mock('../features/tutorial/TutorialAnchor', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return {
    TutorialAnchor: ({ id, children }: { id: string; children: ReactNode }) => (
      <MockView testID={`anchor-${id}`}>{children}</MockView>
    ),
  };
});
jest.mock('../features/tutorial/useTutorialScrollRef', () => ({ useTutorialScrollRef: () => ({ current: null }) }));
jest.mock('../features/tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../components/track/HydrationSection', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text: MockText } = require('react-native') as typeof import('react-native');
  return {
    HydrationSection: ({ todayTotal, dailyTarget }: { todayTotal: number; dailyTarget: number }) => (
      <MockText testID="hydration-section">{String(todayTotal) + '/' + String(dailyTarget)}</MockText>
    ),
  };
});
jest.mock('../components/track/MyStackSection', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text: MockText } = require('react-native') as typeof import('react-native');
  return { MyStackSection: () => <MockText testID="today-stack" /> };
});
jest.mock('./HistoryScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable: MockPressable, View: MockView } = require('react-native') as typeof import('react-native');
  // CP-N4.1 — os dois caminhos que o Progresso usa para sair da tela.
  return {
    HistoryScreen: ({ header, onOpenDay, onUnlockHistory }: { header: ReactNode; onOpenDay: (date: string) => void; onUnlockHistory: () => void }) => (
      <MockView testID="history-screen">
        {header}
        <MockPressable testID="history-open-recent" onPress={() => onOpenDay('2026-12-05')} />
        <MockPressable testID="history-open-old" onPress={() => onOpenDay('2026-11-01')} />
        <MockPressable testID="history-unlock" onPress={onUnlockHistory} />
      </MockView>
    ),
  };
});
// CP-N3.2 — o segmento Listas virou índice (ListsIndex): os dados da dieta
// vêm de hooks do React Query; aqui, sem rede.
jest.mock('../features/diet/hooks/useDietPlan', () => ({ useDietPlan: () => ({ data: null }) }));
jest.mock('../features/diet/hooks/useUserFoods', () => ({ useUserFoodsCount: () => ({ data: 3 }) }));
jest.mock('../features/diet/hooks/useSavedMeals', () => ({ useSavedMealsCount: () => ({ data: 1 }) }));
jest.mock('./ShoppingListsScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { ShoppingListsScreen: () => <MockView testID="shopping-lists-screen" /> };
});

const mockGetNutritionDay = jest.fn<Promise<NutritionDayResponse>, [string]>();
const mockUpdateFoodLog = jest.fn();
const mockDeleteFoodLog = jest.fn();
jest.mock('../services/nutrition.service', () => ({
  getNutritionDay: (date: string) => mockGetNutritionDay(date),
  updateFoodLog: (...args: unknown[]) => mockUpdateFoodLog(...args) as unknown,
  deleteFoodLog: (...args: unknown[]) => mockDeleteFoodLog(...args) as unknown,
  toNutritionServiceError: (error: unknown) => error,
}));
jest.mock('../services/hydration.service', () => ({
  getHydrationHistory: () => Promise.resolve({ dailyBreakdown: [] }),
  logWater: jest.fn(),
  deleteHydrationLog: jest.fn(),
  HydrationServiceError: class HydrationServiceError extends Error {},
}));
jest.mock('../services/supplementStack.service', () => ({
  getStack: () => Promise.resolve([]),
  checkSupplement: jest.fn(),
  uncheckSupplement: jest.fn(),
  SupplementStackServiceError: class SupplementStackServiceError extends Error {},
}));
const mockTrackEvent = jest.fn<void, unknown[]>();
jest.mock('../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrackEvent(...args) }));
const mockShowToast = jest.fn<void, unknown[]>();
jest.mock('../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
  dismissToastByKey: jest.fn(),
}));
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

const mockPending: unknown[] = [];
const mockRemoveByRequestId = jest.fn((_id: string) => true);
jest.mock('../utils/pendingBlends.utils', () => ({
  getPendingBlends: () => mockPending,
  subscribePendingBlends: () => () => undefined,
  // CP-N2.3 — a fila única (blend, registro rápido e água).
  getPendingLogs: () => mockPending,
  subscribePendingLogs: () => () => undefined,
  pendingLogType: (item: { type?: string }) => item.type ?? 'blend',
  isPendingLogOwnedBy: () => true,
  // CP-N4.2 — check de suplemento na fila.
  isPendingMealLog: (item: { type?: string }) => item.type !== 'hydration' && item.type !== 'supplement_check',
  getPendingSupplementChecks: () => [],
  removePendingBlendByClientRequestId: (id: string) => mockRemoveByRequestId(id),
  holdPendingBlend: jest.fn(),
  releasePendingBlend: jest.fn(),
}));

import { AppState } from 'react-native';
import { RegisterContext } from '../features/register/registerContext';
import { DiaryScreen } from './DiaryScreen';
import { flushDiaryDeletions, resetDiaryUndoForTests } from '../features/diary/diaryUndo';

// O React Query avisa os componentes num setTimeout(0) — fora do act() (aviso
// "not wrapped in act" intermitente). Aqui, avisa na hora.
notifyManager.setScheduler(callback => callback());

function makeLog(overrides: Partial<FoodLogResponse>): FoodLogResponse {
  return {
    id: 'f1',
    localDate: TODAY,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ id: 'i1', name: 'Arroz', calories: 200, protein: 4, carbs: 44, fat: 0.4 }],
    totals: { calories: 200, protein: 4, carbs: 44, fat: 0.4 },
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    blendLogId: null,
    macroMismatch: false,
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
    ...overrides,
  } as FoodLogResponse;
}

function makeDay(localDate: string, overrides: Partial<NutritionDayResponse> = {}): NutritionDayResponse {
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
    supplements: { taken: 0, planned: 0 },
    ...overrides,
  } as NutritionDayResponse;
}

const mockOpenQuickLog = jest.fn();

function renderDiary(params?: { segment?: 'day' | 'progress' | 'lists' }) {
  // gcTime Infinity: sem o timer de limpeza de 5 min do React Query, que
  // segurava o worker do Jest ("A worker process has failed to exit").
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const navigation = { navigate: jest.fn(), setParams: jest.fn(), getParent: jest.fn(() => undefined) };
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RegisterContext.Provider value={{ pressRegister: jest.fn(), openQuickLog: mockOpenQuickLog, isSheetPresented: false }}>
        <DiaryScreen navigation={navigation as never} route={{ key: 'k', name: 'TrackMain', params } as never} />
      </RegisterContext.Provider>
    </QueryClientProvider>,
  );
  return { ...utils, navigation, queryClient };
}

beforeEach(() => {
  resetDiaryUndoForTests();
  mockGetNutritionDay.mockReset();
  mockUpdateFoodLog.mockReset();
  mockDeleteFoodLog.mockReset().mockResolvedValue(undefined);
  mockShowToast.mockReset();
  mockOpenQuickLog.mockReset();
  mockRemoveByRequestId.mockClear();
  mockPending.length = 0;
  mockGetNutritionDay.mockImplementation(date => Promise.resolve(makeDay(date)));
});

afterEach(() => {
  resetDiaryUndoForTests();
});

describe('CP-N2.1 — Diário', () => {
  it('abre em Dia; segmentos são tabs com a seleção anunciada', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    expect(utils.getByTestId('diary-segment-day').props.accessibilityState).toEqual({ selected: true });
    expect(utils.getByTestId('diary-segment-progress').props.accessibilityState).toEqual({ selected: false });
    expect(utils.getAllByRole('tab')).toHaveLength(3);

    fireEvent.press(utils.getByTestId('diary-segment-progress'));
    expect(utils.getByTestId('history-screen')).toBeTruthy();
    expect(utils.getByTestId('diary-weekly-report')).toBeTruthy();
    fireEvent.press(utils.getByTestId('diary-segment-lists'));
    expect(utils.getByTestId('shopping-lists-screen')).toBeTruthy();
  });

  it('CP-N4.1 — dia tocado no Progresso abre no Diário e vale uma vez só', async () => {
    mockTrackEvent.mockClear();
    const utils = renderDiary({ segment: 'progress' });
    await waitFor(() => expect(utils.getByTestId('history-screen')).toBeTruthy());
    mockGetNutritionDay.mockClear();
    fireEvent.press(utils.getByTestId('history-open-recent'));
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    expect(mockGetNutritionDay.mock.calls.map(([date]) => date)).toEqual(['2026-12-05']);
    // Só diz se era só leitura: a data não vai para o PostHog.
    expect(mockTrackEvent).toHaveBeenCalledWith('progress_day_opened', { read_only: false });

    // Outro segmento e de volta ao Dia: hoje, não a data antiga.
    fireEvent.press(utils.getByTestId('diary-segment-lists'));
    fireEvent.press(utils.getByTestId('diary-segment-day'));
    await waitFor(() => expect(utils.getByTestId('diary-date-title')).toHaveTextContent('diary.dateNav.today'));

    fireEvent.press(utils.getByTestId('diary-segment-progress'));
    fireEvent.press(utils.getByTestId('history-open-old'));
    expect(mockTrackEvent).toHaveBeenLastCalledWith('progress_day_opened', { read_only: true });
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
  });

  it('CP-N4.1 — histórico bloqueado abre o paywall com a origem certa', async () => {
    const rootNavigate = jest.fn();
    const utils = renderDiary({ segment: 'progress' });
    await waitFor(() => expect(utils.getByTestId('history-screen')).toBeTruthy());
    utils.navigation.getParent.mockReturnValue({ navigate: rootNavigate, getParent: () => undefined } as never);
    fireEvent.press(utils.getByTestId('history-unlock'));
    expect(rootNavigate).toHaveBeenCalledWith('Upgrade', { trigger: 'history_locked' });
  });

  it('parâmetro segment abre o segmento pedido uma vez e é limpo', async () => {
    const utils = renderDiary({ segment: 'progress' });
    await waitFor(() => expect(utils.getByTestId('history-screen')).toBeTruthy());
    expect(utils.navigation.setParams).toHaveBeenCalledWith({ segment: undefined });
  });

  it('CP-N2.2 — "+" em toda refeição (mesmo vazia), com a refeição e o DIA da tela', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    expect(utils.getAllByTestId(/^diary-add-/)).toHaveLength(MEAL_SLOTS.length);
    expect(utils.getByTestId('diary-add-breakfast').props.accessibilityLabel).toBe('diary.addToMeal.breakfast');

    fireEvent.press(utils.getByTestId('diary-add-breakfast'));
    expect(mockOpenQuickLog).toHaveBeenLastCalledWith({ mealSlot: 'breakfast', localDate: TODAY });

    fireEvent.press(utils.getByLabelText('diary.dateNav.previousDay'));
    await waitFor(() => expect(utils.getByTestId('diary-add-dinner')).toBeTruthy());
    fireEvent.press(utils.getByTestId('diary-add-dinner'));
    expect(mockOpenQuickLog).toHaveBeenLastCalledWith({ mealSlot: 'dinner', localDate: '2026-12-10' });
  });

  it('CP-N2.2 — focar a aba não relê o dia à força (quem grava invalida)', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    // CP-N2.3: hoje vazio também lê ONTEM (card "Igual a ontem?"); hoje, uma vez só.
    expect(mockGetNutritionDay.mock.calls.filter(([date]) => date === '2026-12-11')).toHaveLength(1);
  });

  it('CP-N2.2 — editar falhou: o aviso aparece DENTRO da folha (o toast ficaria atrás dela)', async () => {
    mockGetNutritionDay.mockImplementation(date => Promise.resolve(makeDay(date, { logs: [makeLog({})] })));
    mockUpdateFoodLog.mockRejectedValue({ translationKey: 'errors.network.timeout' });
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-row-food:f1')).toBeTruthy());
    fireEvent(utils.getByTestId('diary-row-food:f1'), 'accessibilityAction', { nativeEvent: { actionName: 'edit' } });
    fireEvent.changeText(utils.getByTestId('diary-edit-calories'), '210');
    fireEvent.press(utils.getByTestId('diary-edit-save'));
    await waitFor(() => expect(utils.getByTestId('diary-edit-message')).toHaveTextContent('errors.network.timeout'));
    expect(utils.getByTestId('diary-edit-calories').props.value).toBe('210');
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('navegação de data: Hoje → Ontem → data; sem futuro; "Hoje" volta', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledWith(TODAY));
    expect(utils.getByTestId('diary-date-title').props.children).toBe('diary.dateNav.today');
    expect(utils.getByTestId('diary-date-next').props.accessibilityState).toEqual({ disabled: true });

    fireEvent.press(utils.getByTestId('diary-date-previous'));
    expect(utils.getByTestId('diary-date-title').props.children).toBe('diary.dateNav.yesterday');
    await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledWith('2026-12-10'));

    fireEvent.press(utils.getByTestId('diary-date-previous'));
    expect(utils.getByTestId('diary-date-title').props.children).not.toMatch(/diary\.dateNav/);

    fireEvent.press(utils.getByTestId('diary-date-today'));
    expect(utils.getByTestId('diary-date-title').props.children).toBe('diary.dateNav.today');
  });

  it('limite antigo: hoje − 30 desabilita o ‹', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    for (let i = 0; i < 30; i += 1) fireEvent.press(utils.getByTestId('diary-date-previous'));
    expect(utils.getByTestId('diary-date-previous').props.accessibilityState).toEqual({ disabled: true });
    await waitFor(() => expect(mockGetNutritionDay).toHaveBeenCalledWith('2026-11-11'));
    expect(mockGetNutritionDay).not.toHaveBeenCalledWith('2026-11-10');
  });

  it('resumo usa a meta DO DIA (de /nutrition/day)', async () => {
    mockGetNutritionDay.mockImplementation(date =>
      Promise.resolve(
        makeDay(date, {
          totals: { calories: 500, protein: 40, carbs: 50, fat: 10 },
          targets: { ...makeDay(date).targets, calories: 1750 },
        }),
      ),
    );
    const utils = renderDiary();
    const summary = await waitFor(() => utils.getByTestId('diary-summary'));
    // CP-R1: o hero mostra o número grande e "de X kcal" (diary.hero.ofTarget); a meta é a mesma do dia.
    expect(within(summary).getByText(/diary\.hero\.ofTarget/).props.children).toContain('"target":"1.750"');
  });

  it('dia passado: suplementos só leitura ("X de Y doses"); hoje: o stack com check', async () => {
    mockGetNutritionDay.mockImplementation(date =>
      Promise.resolve(makeDay(date, { supplements: { taken: 2, planned: 3 } })),
    );
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('today-stack')).toBeTruthy());
    fireEvent.press(utils.getByTestId('diary-date-previous'));
    const past = await waitFor(() => utils.getByTestId('diary-past-supplements'));
    expect(within(past).getByText(/diary\.supplements\.pastSummary/).props.children).toContain('"taken":"2"');
    expect(utils.queryByTestId('today-stack')).toBeNull();
  });

  it('âncoras do tutorial: água e stack no Dia; Progresso e Listas nos botões', async () => {
    const utils = renderDiary();
    await waitFor(() => expect(utils.getByTestId('diary-summary')).toBeTruthy());
    expect(utils.getByTestId('anchor-track.hydration')).toBeTruthy();
    expect(utils.getByTestId('anchor-track.stack')).toBeTruthy();
    expect(within(utils.getByTestId('anchor-track.history')).getByTestId('diary-segment-progress')).toBeTruthy();
    expect(within(utils.getByTestId('anchor-track.shoppingLists')).getByTestId('diary-segment-lists')).toBeTruthy();
  });

  it('blend: a folha só deixa mudar refeição e porção', async () => {
    const blend = makeLog({
      id: 'b-food',
      source: 'blend',
      blendLogId: 'b1',
      items: [{ id: 'i', name: 'Verde', calories: 145, protein: 10, carbs: 15, fat: 5, quantity: 0.5, unit: 'serving' }] as never,
    });
    mockGetNutritionDay.mockImplementation(date => Promise.resolve(makeDay(date, { logs: [blend] })));
    const utils = renderDiary();
    fireEvent.press(await waitFor(() => utils.getByTestId('diary-row-food:b-food')));
    const sheet = utils.getByTestId('diary-edit-sheet');
    expect(within(sheet).queryByTestId('diary-edit-name')).toBeNull();
    expect(within(sheet).queryByTestId('diary-edit-calories')).toBeNull();
    expect(within(sheet).getByTestId('diary-edit-chip-portion-0.5').props.accessibilityState).toMatchObject({ selected: true });
    expect(within(sheet).getByTestId('diary-edit-chip-dinner')).toBeTruthy();
  });

  it('apagar: some, toast com Desfazer e nenhuma API na janela; confirmado chama DELETE', async () => {
    mockGetNutritionDay.mockImplementation(date => Promise.resolve(makeDay(date, { logs: [makeLog({})] })));
    const utils = renderDiary();
    const row = await waitFor(() => utils.getByTestId('diary-row-food:f1'));
    act(() => {
      (row.props as { onAccessibilityAction: (event: unknown) => void }).onAccessibilityAction({
        nativeEvent: { actionName: 'delete' },
      });
    });
    expect(utils.queryByTestId('diary-row-food:f1')).toBeNull();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'diary.deleted' }),
    );
    const toast = mockShowToast.mock.calls[0]?.[0] as { action?: { label: string } };
    expect(toast.action?.label).toBe('diary.undo');
    expect(mockDeleteFoodLog).not.toHaveBeenCalled();

    await act(async () => {
      await flushDiaryDeletions();
    });
    expect(mockDeleteFoodLog).toHaveBeenCalledWith('f1');
  });

  it('CP-N2.3 #9: "inactive" (Central de Controle no iOS) NÃO confirma o apagar; "background" confirma', async () => {
    const handlers: Array<(state: string) => void> = [];
    // O preset do React Native já deixa um jest.fn aqui: guarda a implementação
    // dele e devolve no fim (mockRestore a apagaria para os testes seguintes).
    const listen = jest.spyOn(AppState, 'addEventListener');
    const previous = listen.getMockImplementation();
    listen.mockImplementation((type, handler) => {
      if (type === 'change') handlers.push(handler as (state: string) => void);
      return { remove: () => undefined };
    });
    try {
      mockGetNutritionDay.mockImplementation(date => Promise.resolve(makeDay(date, { logs: [makeLog({})] })));
      const utils = renderDiary();
      const row = await waitFor(() => utils.getByTestId('diary-row-food:f1'));
      act(() => {
        (row.props as { onAccessibilityAction: (event: unknown) => void }).onAccessibilityAction({
          nativeEvent: { actionName: 'delete' },
        });
      });
      expect(handlers.length).toBeGreaterThan(0);

      await act(async () => {
        handlers.forEach(handler => handler('inactive'));
        await Promise.resolve();
      });
      expect(mockDeleteFoodLog).not.toHaveBeenCalled();
      expect(utils.queryByTestId('diary-row-food:f1')).toBeNull();

      await act(async () => {
        handlers.forEach(handler => handler('background'));
        await Promise.resolve();
      });
      await waitFor(() => expect(mockDeleteFoodLog).toHaveBeenCalledWith('f1'));
    } finally {
      listen.mockImplementation(previous ?? (() => ({ remove: () => undefined })));
    }
  });

  it('blend "Aguardando envio": aparece com selo e, apagado, sai só da fila', async () => {
    mockPending.push({
      localId: 'l1', queuedAt: '2026-12-11T10:00:00.000Z', attemptCount: 0,
      clientRequestId: '22222222-2222-4222-8222-222222222222', localDate: TODAY, mealSlot: 'breakfast',
      completedAt: '2026-12-11T10:00:00.000Z', recipeName: 'Verde', protein: 20, carbs: 30, fat: 10,
      calories: 290, blendiModel: 'Lite', durationSeconds: 60, portionFraction: 1,
    });
    const utils = renderDiary();
    const row = await waitFor(() => utils.getByTestId('diary-row-queue:22222222-2222-4222-8222-222222222222'));
    expect(utils.getByTestId('diary-pending-badge')).toBeTruthy();
    act(() => {
      (row.props as { onAccessibilityAction: (event: unknown) => void }).onAccessibilityAction({
        nativeEvent: { actionName: 'delete' },
      });
    });
    await act(async () => {
      await flushDiaryDeletions();
    });
    expect(mockRemoveByRequestId).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222');
    expect(mockDeleteFoodLog).not.toHaveBeenCalled();
  });
});

// Evita aviso de import não usado quando o JSX do mock não usa View diretamente.
void View;
