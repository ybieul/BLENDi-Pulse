// CP-N3.3 (Tarefa 8) — Editor da refeição da Minha dieta: apagar uma
// refeição ou opção que JÁ tem marcação HOJE (GET /diet-plan/day de hoje)
// avisa que a marcação continua no Diário antes de confirmar. Sem marcação
// (ou marcação de OUTRA opção, ou sem dado/offline) → a confirmação normal.
// Tarefa 0: o motivo que o 400 do PUT deu a um item (reason) aparece no item
// do editor enquanto o item não muda.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatShortDate: () => '16/12' }) }));
jest.mock('../../../store/auth.store', () => {
  const state = { user: { id: 'user-1', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } };
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
// R+1 do DELETE (D11/M2) gravado num "disco" em memória.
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
const mockOffline = jest.fn(() => false);
jest.mock('../../../utils/offlineSubmit.utils', () => ({ isOfflineNow: () => mockOffline() }));
jest.mock('../../../store/network.store', () => ({
  useNetworkStore: (selector: (state: { isConnected: boolean; isInternetReachable: boolean }) => unknown) =>
    selector({ isConnected: !mockOffline(), isInternetReachable: !mockOffline() }),
}));
const mockIsPro = jest.fn(() => true);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn<void, [string]>();
jest.mock('../../../utils/paywall.utils', () => ({
  openPaywall: (_navigation: unknown, trigger: string) => mockOpenPaywall(trigger),
}));
const mockToast = jest.fn<void, [unknown]>();
jest.mock('../../../utils/toast.events', () => ({ showToast: (input: unknown) => mockToast(input) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const React = require('react') as typeof import('react');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const frame = { x: 0, y: 0, width: 390, height: 844 };
  return {
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaInsetsContext: React.createContext(insets),
    SafeAreaFrameContext: React.createContext(frame),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: { insets, frame },
  };
});
jest.mock('../../tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));
// Rodas de hora: confirma 07:30 direto.
// CP-N3.5: guarda a hora inicial de cada renderização da roda.
const mockTimeSheetRenders: Array<{ visible: boolean; initialHour: number; initialMinute: number }> = [];
jest.mock('../../../components/ui/TimeWheelSheet', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  return {
    TimeWheelSheet: ({
      visible,
      initialHour,
      initialMinute,
      onConfirm,
    }: {
      visible: boolean;
      initialHour: number;
      initialMinute: number;
      onConfirm: (time: { hour: number; minute: number }) => void;
    }) => {
      mockTimeSheetRenders.push({ visible, initialHour, initialMinute });
      return visible ? <RN.Pressable testID="time-sheet-confirm" onPress={() => onConfirm({ hour: 7, minute: 30 })} /> : null;
    },
  };
});
jest.mock('../api/dietPlan.service', () => ({ getDietPlan: jest.fn(), putDietPlan: jest.fn(), deleteDietPlan: jest.fn() }));
jest.mock('../api/userFoods.service', () => ({ getUserFood: jest.fn(), listUserFoods: jest.fn() }));
jest.mock('../api/savedMeals.service', () => ({}));
const mockFetchDietDay = jest.fn<Promise<unknown>, [string]>();
jest.mock('../api/dietMealLog.service', () => ({ getDietDay: (date: string) => mockFetchDietDay(date) }));

import { Alert, Pressable, Text, View } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  type DietDayResponse,
  type DietPlanResponse,
  type NutrientTotals,
  type UserFoodResponse,
} from '@blendi/shared';

import { getUserFood } from '../api/userFoods.service';

import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { dietDayQueryKey } from '../hooks/useTodayDietMarks';
import { resetDietDraftStore, useDietDraftStore } from '../model/dietDraftStore';
import { clearKnownDietRevision } from '../model/dietRevision';
import { DietMealEditorScreen } from './DietMealEditorScreen';
import { DietPlanScreen } from './DietPlanScreen';

const TODAY = '2026-12-16';
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS: NutrientTotals = { calories: 600, protein: 40, carbs: 60, fat: 20 };

function option(id: string, label: 'a' | 'b', totals: NutrientTotals) {
  return { id, label, items: null, declaredTotals: totals, totals, totalsSource: 'totals' as const };
}

function planFixture(): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 1,
    revision: 3,
    activeFrom: TODAY as DietPlanResponse['activeFrom'],
    activeTo: null,
    status: 'active',
    author: 'nutritionist',
    source: 'manual',
    format: 'meal_totals',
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
        options: [option('o1', 'a', TOTALS), option('o2', 'b', TOTALS)],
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

/** Dia com a refeição m1 marcada na opção `optionId` (null = sem marcação). */
function dayFixture(mark: { optionId: string | null; status?: 'eaten' | 'skipped' | 'deviated' } | null): DietDayResponse {
  return {
    localDate: TODAY as DietDayResponse['localDate'],
    dietPlan: { id: 'd'.repeat(24), version: 1, revision: 3, activeFrom: TODAY as DietDayResponse['localDate'], activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro: true,
    meals: [
      {
        id: 'm1',
        name: 'Almoço',
        time: '12:00',
        mealSlot: 'lunch',
        inDayType: true,
        referenceOptionId: 'o1',
        lastEatenOptionId: null,
        tapOptionId: 'o1',
        options: [
          { id: 'o1', label: 'a', totals: TOTALS, totalsSource: 'totals', markable: true },
          { id: 'o2', label: 'b', totals: TOTALS, totalsSource: 'totals', markable: true },
        ],
        mark: mark
          ? {
              foodLogId: 'l'.repeat(24),
              status: mark.status ?? 'eaten',
              optionId: mark.optionId,
              portionFraction: mark.status && mark.status !== 'eaten' ? null : 1,
              totals: TOTALS,
              mealSlot: 'lunch',
              clientRequestId: 'req-1',
              updatedAt: STAMP,
            }
          : null,
      },
    ],
    unmatchedMarks: [],
  };
}

function Home({ navigation }: { navigation: NavigationProp<ParamListBase> }) {
  return (
    <View testID="home">
      <Pressable testID="open-diet" onPress={() => navigation.navigate('DietPlan')}>
        <Text>abrir</Text>
      </Pressable>
    </View>
  );
}

const Stack = createNativeStackNavigator();
const clients: QueryClient[] = [];

async function openMealEditor(): Promise<QueryClient> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  clients.push(queryClient);
  queryClient.setQueryData(dietQueryKeys.dietPlanActive, planFixture());
  render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
          <Stack.Screen name="Home" component={Home as never} />
          <Stack.Screen name="DietPlan" component={DietPlanScreen as never} />
          <Stack.Screen name="DietMealEditor" component={DietMealEditorScreen as never} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
  fireEvent.press(await screen.findByTestId('open-diet'));
  fireEvent.press(await screen.findByTestId('diet-plan-meal-m1'));
  await screen.findByTestId('diet-meal-editor-screen');
  // A leitura do dia terminou (com dado, erro ou nada).
  await waitFor(() => {
    const state = queryClient.getQueryState(dietDayQueryKey(TODAY as never));
    expect(state?.status).not.toBe('pending');
    expect(state?.fetchStatus).toBe('idle');
  });
  // O React Query avisa os observadores num setTimeout(0): deixa a tela re-renderizar com o dado.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return queryClient;
}

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
function lastAlertMessage(): string | undefined {
  return alertSpy.mock.calls.at(-1)?.[1];
}

const RICE: UserFoodResponse = {
  id: 'a'.repeat(24),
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

beforeEach(() => {
  jest.mocked(getUserFood).mockReset().mockResolvedValue(RICE);
  alertSpy.mockClear();
  mockFetchDietDay.mockReset();
  mockOffline.mockReturnValue(false);
  mockIsPro.mockReturnValue(true);
  clearKnownDietRevision();
  resetDietDraftStore();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

describe('CP-N3.3 — aviso ao apagar refeição/opção marcada hoje (Tarefa 8)', () => {
  it('lê o dia de HOJE', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture(null));
    await openMealEditor();
    expect(mockFetchDietDay).toHaveBeenCalledWith(TODAY);
  });

  it('refeição marcada hoje → apagar a refeição avisa que a marcação continua no diário', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture({ optionId: 'o1' }));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-remove'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeMarkedTodayMessage');
  });

  it('"Pulei" também é marcação da refeição', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture({ optionId: null, status: 'skipped' }));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-remove'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeMarkedTodayMessage');
    // …mas não marca nenhuma opção.
    fireEvent.press(screen.getByTestId('diet-meal-remove-option'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeOptionMessage');
  });

  it('opção marcada hoje → apagar ESSA opção avisa; apagar a outra, não', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture({ optionId: 'o2' }));
    await openMealEditor();
    // Aba A (referência) selecionada: não é a marcada.
    fireEvent.press(screen.getByTestId('diet-meal-remove-option'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeOptionMessage');
    fireEvent.press(screen.getByTestId('diet-meal-tab-b'));
    fireEvent.press(screen.getByTestId('diet-meal-remove-option'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeOptionMarkedTodayMessage');
  });

  it('sem marcação hoje → confirmações normais', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture(null));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-remove'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeMessage');
    fireEvent.press(screen.getByTestId('diet-meal-remove-option'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeOptionMessage');
  });

  it('sem dieta no dia (404 → null) ou sem dado (offline/erro) → não bloqueia: confirmação normal', async () => {
    mockFetchDietDay.mockRejectedValue(new Error('offline'));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-remove'));
    expect(lastAlertMessage()).toBe('diet.mealEditor.removeMessage');
    expect(alertSpy.mock.calls.at(-1)?.[2]?.map(button => button.text)).toEqual([
      'common.actions.cancel',
      'diet.mealEditor.removeConfirm',
    ]);
  });

  it('confirmar com o aviso apaga a refeição do rascunho (a marcação não é tocada)', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture({ optionId: 'o1' }));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-remove'));
    const confirm = alertSpy.mock.calls.at(-1)?.[2]?.find(button => button.text === 'diet.mealEditor.removeConfirm');
    await act(async () => {
      confirm?.onPress?.();
      await Promise.resolve();
    });
    await screen.findByTestId('diet-plan-screen');
    expect(mockFetchDietDay).toHaveBeenCalledTimes(1);
  });
});

describe('CP-N3.3 — motivo do 400 (reason) no item do editor (Tarefa 0)', () => {
  it('item que o servidor recusou mostra diet.unresolved.<reason>; mexeu no item → some', async () => {
    mockFetchDietDay.mockResolvedValue(null);
    await openMealEditor();
    const store = useDietDraftStore.getState();
    await act(async () => {
      store.dispatch({ type: 'setOptionMode', mealId: 'm1', optionId: 'o1', mode: 'foods' });
      store.addItem('m1', 'o1', { kind: 'food', userFoodId: RICE.id, quantity: 100, unit: 'g' });
      await Promise.resolve();
    });
    const plan = useDietDraftStore.getState().draft?.plan;
    const itemId = plan?.meals[0]?.options[0]?.items[0]?.id ?? '';
    await act(async () => {
      if (plan) {
        useDietDraftStore
          .getState()
          .setServerItemIssues(
            [{ path: [], message: 'diet.unresolved.needs_density', mealId: 'm1', optionId: 'o1', itemId }],
            plan,
          );
      }
      await Promise.resolve();
    });
    const error = await screen.findByTestId(`diet-meal-items-item-${itemId}-error`);
    expect(String(error.props.children)).toContain('diet.unresolved.needs_density');

    fireEvent.changeText(screen.getByTestId(`diet-meal-items-item-${itemId}-quantity`), '150');
    await waitFor(() => expect(screen.queryByTestId(`diet-meal-items-item-${itemId}-error`)).toBeNull());
  });
});

describe('CP-N3.5 — horário da refeição: a roda abre com a hora certa e não muda sozinha (Tarefa 1)', () => {
  const visibleRenders = () => mockTimeSheetRenders.filter(item => item.visible);

  it('refeição com horário: abre nele e fica igual a cada nova renderização do editor', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture(null));
    await openMealEditor();
    mockTimeSheetRenders.length = 0;
    fireEvent.press(screen.getByTestId('diet-meal-time'));
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço leve');
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço leve 2');
    expect(visibleRenders().length).toBeGreaterThan(1);
    for (const item of visibleRenders()) expect(item).toEqual({ visible: true, initialHour: 12, initialMinute: 0 });
  });

  it('refeição sem horário: abre na hora do toque e não "anda" enquanto aberta', async () => {
    mockFetchDietDay.mockResolvedValue(dayFixture(null));
    await openMealEditor();
    fireEvent.press(screen.getByTestId('diet-meal-time-clear'));
    mockTimeSheetRenders.length = 0;
    const before = new Date();
    fireEvent.press(screen.getByTestId('diet-meal-time'));
    const after = new Date();
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço leve');
    const renders = visibleRenders();
    expect(renders.length).toBeGreaterThan(1);
    expect([before.getHours(), after.getHours()]).toContain(renders[0]?.initialHour);
    for (const item of renders) expect(item).toEqual(renders[0]);
  });
});
