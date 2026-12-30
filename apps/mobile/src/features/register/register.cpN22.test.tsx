// CP-N2.2 — "+ Registrar" de ponta a ponta no app: navegador REAL das abas
// (AppNavigator), tela do Blend REAL (só o desenho do timer é simulado) e
// textos reais de pt-BR.json. Cobre o botão, o Painel, o registro rápido, a
// água, a volta do Blend e o "+" das refeições.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  NavigationContainer,
  createNavigationContainerRef,
  type NavigationState,
  type PartialState,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BackHandler } from 'react-native';
import type { CreateFoodLogInput, FoodLogResponse, PulseAiRecipe } from '@blendi/shared';

import ptBR from '../../locales/pt-BR.json';

type Json = { [key: string]: Json | string };
const TODAY = '2026-12-14';

function mockTranslate(key: string, options?: Record<string, unknown>): string {
  const value = key.split('.').reduce<Json | string | undefined>(
    (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
    ptBR as unknown as Json,
  );
  if (typeof value !== 'string') return key;
  return value.replace(/\{\{(\w+)\}\}/g, (_whole, name: string) => {
    const option = options?.[name];
    return typeof option === 'string' || typeof option === 'number' ? String(option) : '';
  });
}

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => mockTranslate(key, options),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../hooks/useToday', () => ({ useToday: () => '2026-12-14' }));
jest.mock('../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: (date: string) => `data ${date}` }) }));
jest.mock('react-native-safe-area-context', () => {
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- mantém o resto do pacote
  return {
    ...jest.requireActual('react-native-safe-area-context'),
    useSafeAreaInsets: () => inset,
  };
});

let mockUser: Record<string, unknown> | null = null;
jest.mock('../../store/auth.store', () => {
  const useAuthStore = (selector: (state: Record<string, unknown>) => unknown) => selector({ user: mockUser });
  useAuthStore.getState = () => ({ user: mockUser });
  return { useAuthStore };
});
let mockIsConnected = true;
jest.mock('../../store/network.store', () => {
  const state = () => ({ isConnected: mockIsConnected, isInternetReachable: mockIsConnected });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  // CP-N2.3: "salvar ou pôr na fila" lê o estado fora do React.
  useNetworkStore.getState = state;
  return { useNetworkStore };
});

jest.mock('../tutorial/TutorialProvider', () => ({
  TutorialProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// CP-N3.5: a âncora vira uma View com testID, para conferir o que ela embrulha.
jest.mock('../tutorial/TutorialAnchor', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View } = require('react-native') as typeof import('react-native');
  return {
    TutorialAnchor: ({ id, children }: { id: string; children: React.ReactNode }) => <View testID={`anchor-${id}`}>{children}</View>,
  };
});
jest.mock('../../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('../../screens/HomeScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { HomeScreen: () => <Text testID="tela-home" /> };
});
jest.mock('../../screens/MeScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { MeScreen: () => <Text testID="tela-me" /> };
});
jest.mock('../../navigation/PulseAINavigator', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { PulseAINavigator: () => <Text testID="tela-pulse" /> };
});
jest.mock('../../navigation/TrackNavigator', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable } = require('react-native') as typeof import('react-native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { useRegister } = require('./registerContext') as typeof import('./registerContext');
  return {
    TrackNavigator: () => {
      const { openQuickLog } = useRegister();
      return (
        <Pressable
          testID="diario-mais"
          onPress={() => openQuickLog({ mealSlot: 'dinner', localDate: '2026-12-13' as never })}
        />
      );
    },
  };
});

// Blend: só as peças visuais são trocadas; a tela é a real.
jest.mock('../../components/blend/TimerCircle', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable } = require('react-native') as typeof import('react-native');
  return {
    TimerCircle: ({ onComplete }: { onComplete: () => void }) => <Pressable testID="timer-acaba" onPress={onComplete} />,
  };
});
jest.mock('../../components/blend/StepModeView', () => ({ StepModeView: () => null }));
// CP-R2: o título da receita saiu do cabeçalho da receita e foi para o
// título da tela do Blend (que é real aqui); o cabeçalho simulado não o repete.
jest.mock('../../components/blend/ActiveRecipeHeader', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View } = require('react-native') as typeof import('react-native');
  return { ActiveRecipeHeader: () => <View testID="receita-ativa-cabecalho" /> };
});
jest.mock('../../components/blend/RatingBottomSheet', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable } = require('react-native') as typeof import('react-native');
  return {
    RatingBottomSheet: ({ visible, onSkip }: { visible: boolean; onSkip: () => void }) =>
      visible ? <Pressable testID="avaliar-pular" onPress={onSkip} /> : null,
  };
});
jest.mock('../../components/blend/CleaningReminder', () => ({ CleaningReminder: () => null }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
const mockCreateBlendLog = jest.fn();
jest.mock('../../services/blendLog.service', () => {
  /** Como o real: sem httpStatus = não houve resposta (rede). */
  class BlendLogServiceError extends Error {
    translationKey: string;
    httpStatus?: number;
    constructor(message: string, translationKey: string, httpStatus?: number) {
      super(message);
      this.translationKey = translationKey;
      this.httpStatus = httpStatus;
    }
  }
  return {
    BlendLogServiceError,
    createBlendLog: (...args: unknown[]) => mockCreateBlendLog(...args) as unknown,
    isPermanentBlendLogError: () => false,
    isNetworkBlendLogError: (error: unknown) => error instanceof BlendLogServiceError && error.httpStatus === undefined,
  };
});

const mockCreateFoodLog = jest.fn();
const mockUpdateFoodLog = jest.fn();
jest.mock('../../services/nutrition.service', () => ({
  createFoodLog: (...args: unknown[]) => mockCreateFoodLog(...args) as unknown,
  updateFoodLog: (...args: unknown[]) => mockUpdateFoodLog(...args) as unknown,
  toNutritionServiceError: (error: unknown) => error,
}));
const mockLogWater = jest.fn();
const mockDeleteWater = jest.fn();
jest.mock('../../services/hydration.service', () => {
  class HydrationServiceError extends Error {
    translationKey = 'errors.network.timeout';
  }
  return {
    HydrationServiceError,
    logWater: (...args: unknown[]) => mockLogWater(...args) as unknown,
    deleteHydrationLog: (...args: unknown[]) => mockDeleteWater(...args) as unknown,
  };
});
const mockTrackEvent = jest.fn();
jest.mock('../../services/analytics.service', () => ({
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args) as unknown,
}));
const mockShowToast = jest.fn();
jest.mock('../../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
}));
jest.mock('../../utils/toast.utils', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
}));

// CP-N3.3 — o Painel ganhou "Refeição da dieta", Meus alimentos e Refeições
// salvas: aqui sem dieta (a opção da dieta não aparece) e sem rede da dieta.
// Os passos novos têm o teste próprio (features/diet/register/registerDiet.cpN33).
jest.mock('../../config/api', () => ({ api: {} }));
jest.mock('../diet/marking/useDietDay', () => ({
  ...jest.requireActual<object>('../diet/marking/useDietDay'),
  useDietDayView: () => ({ status: 'noDiet', view: null, plan: null, refetch: () => undefined }),
}));
jest.mock('../diet/marking/useDietMealMarker', () => ({
  useDietMealMarker: () => ({ tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() }),
}));

import { AppNavigator } from '../../navigation/AppNavigator';
import type { RootStackParamList } from '../../navigation/types';
import { useBlendStore } from '../../store/blend.store';
import {
  addPendingBlend,
  clearAllPendingBlends,
  getPendingLogs,
  markBlendRefused,
  removePendingBlend,
  resetBlendHandOffForTests,
} from '../../utils/pendingBlends.utils';
import { REGISTER_SHEET_CLOSE_MS } from './RegisterProvider';

const Root = createNativeStackNavigator<RootStackParamList>();
let queryClient: QueryClient;
let invalidateSpy: jest.SpyInstance;

function renderApp() {
  const ref = createNavigationContainerRef<RootStackParamList>();
  render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer ref={ref}>
        <Root.Navigator screenOptions={{ headerShown: false }}>
          <Root.Screen name="AppFlow" component={AppNavigator} />
        </Root.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
  return ref;
}

function currentTab(ref: ReturnType<typeof renderApp>): string | undefined {
  let state: NavigationState | PartialState<NavigationState> | undefined = ref.getRootState();
  state = state?.routes[0]?.state;
  return state?.routes[state.index ?? 0]?.name;
}

function recipe(title: string): PulseAiRecipe {
  return {
    title,
    ingredients: [{ name: 'Banana', amount: '1' }],
    macros: { protein: 30, carbs: 40, fat: 8, calories: 350 },
    prepTimeSeconds: 60,
    blendInstruction: 'Bata',
    hasSubstitutes: false,
  };
}

/** Resposta do servidor para o que foi enviado. */
function savedFrom(input: CreateFoodLogInput, overrides: Partial<FoodLogResponse> = {}): FoodLogResponse {
  return { id: 'f1', mealSlot: input.mealSlot, localDate: input.localDate, items: input.items, ...overrides } as FoodLogResponse;
}

const pressPlus = () => fireEvent.press(screen.getByTestId('tab-register'));
const type = (field: string, value: string) => fireEvent.changeText(screen.getByTestId(`quick-log-${field}`), value);
const sentInput = (call = 0) => (mockCreateFoodLog.mock.calls as Array<[CreateFoodLogInput]>)[call]?.[0];
const invalidatedKeys = () =>
  (invalidateSpy.mock.calls as Array<[{ queryKey: unknown[] }]>).map(([filters]) => JSON.stringify(filters.queryKey));
/** Compara booleano: imprimir a instância nativa no erro de cada tentativa estoura o tempo da espera. */
const waitForSheetToClose = () => waitFor(() => expect(screen.queryByTestId('register-sheet') === null).toBe(true));
const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(async () => {
  // No app, quem relê a store do aparelho é o App.tsx.
  await useBlendStore.persist.rehydrate();
  mockUser = { id: 'u1', blendiModel: 'ProPlus', blendiOwnership: 'blendi', unitSystem: 'metric' };
  mockIsConnected = true;
  for (const fn of [mockCreateFoodLog, mockUpdateFoodLog, mockLogWater, mockDeleteWater, mockTrackEvent, mockShowToast, mockCreateBlendLog]) {
    fn.mockReset();
  }
  mockCreateFoodLog.mockImplementation((input: CreateFoodLogInput) => Promise.resolve(savedFrom(input)));
  mockLogWater.mockImplementation((amountMl: number) =>
    Promise.resolve({ success: true, data: { log: { id: 'w1', amountMl } } }));
  useBlendStore.setState({
    activeRecipe: null, activeFavoriteId: null, timerStartedAt: null, isTimerRunning: false, timerDuration: 30, lastBlend: null,
    submission: null,
  });
  clearAllPendingBlends();
  resetBlendHandOffForTests();
  queryClient = new QueryClient();
  invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
});


/** Toast "Salvo — será enviado…" (matcher tipado, sem `any`). */
function queuedToastMessage(): unknown {
  return expect.stringMatching(/^Salvo — será enviado/);
}

describe('CP-N2.2 — botão "+ Registrar" na barra', () => {
  it('barra: Início, Pulse AI, Registrar, Diário, Perfil — sem aba Blend', () => {
    renderApp();
    expect(screen.queryByText('Blend')).toBeNull();
    const plus = screen.getByTestId('tab-register');
    expect(plus.props.accessibilityLabel).toBe('Registrar');
    expect(plus.props.accessibilityRole).toBe('button');
    expect(within(plus).getByText('Registrar')).toBeTruthy();
    for (const label of ['Início', 'Pulse AI', 'Diário', 'Perfil']) expect(screen.getByText(label)).toBeTruthy();
  });

  it('CP-N3.5: a âncora do tutorial embrulha só o círculo do "+" (que sobe para fora do item), não o item inteiro', () => {
    renderApp();
    const anchor = screen.getByTestId('anchor-register.button');
    expect(within(anchor).getByTestId('tab-register-shell')).toBeTruthy();
    expect(within(anchor).queryByText('Registrar')).toBeNull();
    expect(within(screen.getByTestId('tab-register')).getByTestId('anchor-register.button')).toBeTruthy();
  });

  it('tocar abre o Painel sem sair da aba; segurar é o mesmo que tocar', () => {
    const ref = renderApp();
    const plus = screen.getByTestId('tab-register');
    // Sem atalho no segurar: o soltar vira um toque normal.
    expect(plus.props.onLongPress).toBeUndefined();
    pressPlus();
    expect(screen.getByText('O que você quer registrar?')).toBeTruthy();
    expect(currentTab(ref)).toBe('Home');
  });

  it('blend em andamento: volta direto ao Blend, sem Painel', () => {
    const ref = renderApp();
    act(() => { useBlendStore.setState({ isTimerRunning: true, timerStartedAt: new Date(), timerDuration: 60 }); });
    pressPlus();
    expect(currentTab(ref)).toBe('Blend');
    expect(screen.queryByTestId('register-sheet')).toBeNull();
  });

  /** Timer que já venceu. Depois de relido do aparelho, o início volta como texto. */
  const setExpiredTimer = () => act(() => {
    useBlendStore.setState({
      isTimerRunning: true, timerDuration: 30,
      timerStartedAt: new Date(Date.now() - 31_000).toISOString() as unknown as Date,
    });
  });

  it('tempo acabou e falta avaliar: vai ao Blend, e a avaliação aparece lá', () => {
    jest.useFakeTimers();
    try {
      const ref = renderApp();
      setExpiredTimer();
      pressPlus();
      expect(currentTab(ref)).toBe('Blend');
      expect(screen.queryByTestId('register-sheet')).toBeNull();
      act(() => { jest.advanceTimersByTime(900); });
      expect(screen.getByTestId('avaliar-pular')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('gravação falhou e o blend já está na fila: abre o Painel, também depois de reabrir o app', () => {
    const ref = renderApp();
    setExpiredTimer();
    const queued = addPendingBlend({
      protein: 0, carbs: 0, fat: 0, calories: 0, blendiModel: 'Lite', durationSeconds: 30, completedAt: new Date().toISOString(),
    });
    removePendingBlend(queued.localId); // a fila já enviou
    resetBlendHandOffForTests(false);
    pressPlus();
    expect(screen.getByTestId('register-sheet')).toBeTruthy();
    expect(currentTab(ref)).toBe('Home');
  });

  it('recusado de vez pelo servidor: abre o Painel; um blend novo volta a levar ao Blend', () => {
    const ref = renderApp();
    setExpiredTimer();
    markBlendRefused(new Date().toISOString());
    pressPlus();
    expect(screen.getByTestId('register-sheet')).toBeTruthy();
    fireEvent.press(screen.getByTestId('register-close'));
    act(() => { useBlendStore.setState({ timerStartedAt: new Date(Date.now() + 1000) }); });
    pressPlus();
    expect(currentTab(ref)).toBe('Blend');
  });
});

describe('CP-N2.2 — Painel', () => {
  it('sem dieta: cinco opções, nesta ordem, do mesmo tamanho (CP-N3.3: sem "Refeição da dieta")', () => {
    renderApp();
    pressPlus();
    const rows = screen.getAllByTestId(/^register-option-/);
    expect(rows.map(row => row.props.accessibilityLabel as string)).toEqual([
      'Registro rápido. Digite as calorias e os macros',
      'Meus alimentos. Um alimento seu, com a quantidade',
      'Refeições salvas. Uma refeição que você repete',
      'Água. +1 copo (250 ml) ou outra quantidade',
      'Blend. Fazer um shake no BLENDi Pro+',
    ]);
    const [first, ...others] = rows.map(row => JSON.stringify(row.props.style));
    others.forEach(style => expect(style).toBe(first));
    expect(screen.queryByText(/em breve/i)).toBeNull();
  });

  it.each([
    // CP-N2.2a
    [{ blendiModel: 'Burst', blendiOwnership: 'blendi' }, 'Fazer um shake no BLENDi Burst'],
    [{ blendiModel: 'ProPlus', blendiOwnership: 'blendi' }, 'Fazer um shake no BLENDi Pro+'],
    [{ blendiModel: 'Steel', blendiOwnership: 'blendi' }, 'Fazer um shake no BLENDi Steel'],
    [{ blendiModel: 'Lite', blendiOwnership: 'blendi' }, 'Fazer um shake no BLENDi Lite'],
    // Conta antiga, sem o campo de posse: conta como BLENDi.
    [{ blendiModel: 'Lite' }, 'Fazer um shake no BLENDi Lite'],
    [{ blendiModel: 'Lite', blendiOwnership: 'none' }, 'Fazer um shake no liquidificador'],
    [{ blendiModel: 'Lite', blendiOwnership: 'other', otherBlenderModel: 'Ninja' }, 'Fazer um shake no liquidificador'],
    [null, 'Fazer um shake no liquidificador'],
  ])('subtítulo do Blend: %j', (user, expected) => {
    mockUser = user;
    renderApp();
    pressPlus();
    expect(screen.getByText(expected)).toBeTruthy();
  });

  it('Blend pelo Painel: fecha e abre a tela; nenhum botão da barra fica marcado', () => {
    const ref = renderApp();
    pressPlus();
    fireEvent.press(screen.getByTestId('register-option-blend'));
    expect(currentTab(ref)).toBe('Blend');
    expect(screen.queryByTestId('register-sheet')).toBeNull();
    expect(screen.getByTestId('blend-back')).toBeTruthy();
    expect(screen.queryAllByRole('tab', { selected: true })).toHaveLength(0);
    expect(screen.getByTestId('tab-register')).not.toBeSelected();
  });
});

describe('CP-N2.2 — caminhos para o Blend e a volta', () => {
  it('receita e favorito chegam à tela por qualquer navegação para a rota Blend', () => {
    const ref = renderApp();
    act(() => ref.navigate('AppFlow', { screen: 'Blend', params: { recipe: recipe('Verde'), favoriteId: 'fav-1' } }));
    expect(currentTab(ref)).toBe('Blend');
    expect(screen.getByText('Verde')).toBeTruthy();
    expect(useBlendStore.getState().activeFavoriteId).toBe('fav-1');
  });

  it('notificação (sem parâmetros) abre o Blend', () => {
    const ref = renderApp();
    act(() => ref.navigate('AppFlow', { screen: 'Blend' }));
    expect(currentTab(ref)).toBe('Blend');
  });

  it('voltar leva à aba de onde a pessoa veio', () => {
    const ref = renderApp();
    act(() => ref.navigate('AppFlow', { screen: 'Track' }));
    pressPlus();
    fireEvent.press(screen.getByTestId('register-option-blend'));
    fireEvent.press(screen.getByTestId('blend-back'));
    expect(currentTab(ref)).toBe('Track');
  });

  it('voltar do Android faz o mesmo, e só com o Blend na frente', () => {
    const handlers = new Set<() => boolean | null | undefined>();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      handlers.add(handler);
      return { remove: () => handlers.delete(handler) };
    });
    const ref = renderApp();
    act(() => ref.navigate('AppFlow', { screen: 'Me' }));
    const before = handlers.size;
    act(() => ref.navigate('AppFlow', { screen: 'Blend' }));
    expect(handlers.size).toBe(before + 1);
    act(() => { [...handlers].at(-1)?.(); });
    expect(currentTab(ref)).toBe('Me');
    expect(handlers.size).toBe(before);
  });

  it('blend gravado: invalida o dia do blend (anéis e Diário), missões e históricos', async () => {
    jest.useFakeTimers();
    try {
      mockCreateBlendLog.mockResolvedValue({});
      const ref = renderApp();
      act(() => ref.navigate('AppFlow', { screen: 'Blend', params: { recipe: recipe('Verde') } }));
      fireEvent.press(screen.getByTestId('timer-acaba'));
      act(() => { jest.advanceTimersByTime(900); });
      fireEvent.press(screen.getByTestId('avaliar-pular'));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      const input = (mockCreateBlendLog.mock.calls as Array<[{ localDate: string }]>)[0]?.[0];
      expect(invalidatedKeys()).toEqual(expect.arrayContaining([
        JSON.stringify(['nutritionDay', input?.localDate]), '["nutritionHistory"]', '["blendHistory"]', '["userProfile"]', '["dailyMissions"]',
      ]));
      act(() => { jest.advanceTimersByTime(1000); });
    } finally {
      jest.useRealTimers();
    }
  });

  it('gravação online falha sem resposta (rede): o blend vai para a fila, sai do estado ativo e o "+" abre o Painel', async () => {
    jest.useFakeTimers();
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- a classe do mock acima
      const { BlendLogServiceError } = require('../../services/blendLog.service') as {
        BlendLogServiceError: new (message: string, translationKey: string) => Error;
      };
      mockCreateBlendLog.mockRejectedValue(new BlendLogServiceError('timeout', 'errors.network.timeout'));
      const ref = renderApp();
      act(() => {
        useBlendStore.setState({ isTimerRunning: true, timerStartedAt: new Date(Date.now() - 31_000), timerDuration: 30 });
      });
      pressPlus();
      act(() => { jest.advanceTimersByTime(900); });
      fireEvent.press(screen.getByTestId('avaliar-pular'));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      // CP-N2.2a: na fila, o blend sai do estado ativo (antes o timer ficava
      // marcado e a tela, sem botões).
      expect(useBlendStore.getState().isTimerRunning).toBe(false);
      expect(mockShowToast).toHaveBeenCalledWith('Blend salvo localmente — será sincronizado com conexão');
      fireEvent.press(screen.getByTestId('blend-back'));
      expect(currentTab(ref)).toBe('Home');
      pressPlus();
      expect(screen.getByTestId('register-sheet')).toBeTruthy();
      expect(currentTab(ref)).toBe('Home');
      act(() => { jest.advanceTimersByTime(1000); });
    } finally {
      jest.useRealTimers();
    }
  });

  it('blend acaba com a folha aberta: a avaliação espera a folha sair da tela', () => {
    jest.useFakeTimers();
    try {
      const ref = renderApp();
      act(() => ref.navigate('AppFlow', { screen: 'Blend' }));
      const finish = screen.getByTestId('timer-acaba');
      pressPlus();
      fireEvent.press(finish);
      act(() => { jest.advanceTimersByTime(900); });
      expect(screen.queryByTestId('avaliar-pular')).toBeNull();
      fireEvent.press(screen.getByTestId('register-close'));
      act(() => { jest.advanceTimersByTime(REGISTER_SHEET_CLOSE_MS + 10); });
      expect(screen.getByTestId('avaliar-pular')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('CP-N2.2 — registro rápido', () => {
  function openQuick() {
    const ref = renderApp();
    pressPlus();
    fireEvent.press(screen.getByTestId('register-option-quick'));
    return ref;
  }

  it('vazio: Salvar desabilitado; só o nome também não basta', () => {
    openQuick();
    expect(screen.getByTestId('quick-log-save')).toBeDisabled();
    type('name', 'Pão');
    expect(screen.getByTestId('quick-log-save')).toBeDisabled();
    type('protein', '1');
    expect(screen.getByTestId('quick-log-save')).toBeEnabled();
  });

  it('kcal vazia: mostra e envia o calculado pelos macros (vírgula ou ponto)', async () => {
    openQuick();
    type('protein', '30,5');
    type('carbs', '40.2');
    type('fat', '10');
    // 122 + 160,8 + 90 = 372,8
    expect(screen.getByTestId('quick-log-calculated')).toHaveTextContent('Calculado pelos macros: 373 kcal');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitForSheetToClose();

    expect(sentInput().items).toEqual([{ name: 'Registro rápido', protein: 30.5, carbs: 40.2, fat: 10, calories: 373 }]);
    expect(sentInput().clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Registrado' }));
    expect(mockTrackEvent.mock.calls).toEqual([['meal_logged', { source: 'manual' }]]);
    expect(invalidatedKeys()).toEqual(expect.arrayContaining([
      JSON.stringify(['nutritionDay', sentInput().localDate]), '["nutritionHistory"]', '["userProfile"]', '["dailyMissions"]', '["weeklyReportLatest"]',
    ]));
  });

  it('kcal longe dos macros: avisa e salva mesmo assim', async () => {
    openQuick();
    type('protein', '10');
    type('calories', '800');
    expect(screen.getByTestId('quick-log-mismatch')).toBeTruthy();
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(mockCreateFoodLog).toHaveBeenCalledTimes(1));
    expect(sentInput().items[0]?.calories).toBe(800);
  });

  it('só calorias (macros vazios ou zero) não avisa; com um macro preenchido, avisa', () => {
    openQuick();
    type('calories', '800');
    expect(screen.queryByTestId('quick-log-mismatch')).toBeNull();
    for (const field of ['protein', 'carbs', 'fat']) type(field, '0');
    expect(screen.queryByTestId('quick-log-mismatch')).toBeNull();
    type('fat', '1');
    expect(screen.getByTestId('quick-log-mismatch')).toBeTruthy();
  });

  it('valor inválido ou acima do limite: aponta o campo e não envia', () => {
    openQuick();
    type('protein', '501');
    type('fat', '1,25');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    expect(screen.getAllByText('Informe um número entre 0 e 500.')).toHaveLength(2);
    expect(mockCreateFoodLog).not.toHaveBeenCalled();
  });

  it('kcal calculada acima do limite da API: recusa em vez de cortar o valor calado', () => {
    openQuick();
    type('protein', '500');
    type('fat', '500');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    expect(screen.getByText('Informe um número entre 0 e 5000.')).toBeTruthy();
    expect(mockCreateFoodLog).not.toHaveBeenCalled();
  });

  it('duplo toque envia uma vez só', async () => {
    let resolve: (value: FoodLogResponse) => void = () => undefined;
    mockCreateFoodLog.mockImplementation(() => new Promise<FoodLogResponse>(done => { resolve = done; }));
    openQuick();
    type('protein', '10');
    const save = screen.getByTestId('quick-log-save');
    const onPress = (save.props as { onClick: (event: unknown) => void }).onClick;
    act(() => {
      onPress({ stopPropagation: () => undefined });
      onPress({ stopPropagation: () => undefined });
    });
    await flush();
    expect(mockCreateFoodLog).toHaveBeenCalledTimes(1);
    await act(async () => { resolve(savedFrom(sentInput())); await Promise.resolve(); });
  });

  it('CP-N2.3 — sem internet: vai para a fila com id, dia e refeição do registro; a folha fecha e avisa', async () => {
    mockIsConnected = false;
    clearAllPendingBlends();
    openQuick();
    type('name', 'Pão');
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [item] = getPendingLogs();
    expect(item?.type).toBe('food');
    expect(item?.type === 'food' ? item.body.items[0]?.calories : null).toBe(200);
    expect(item?.clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(mockCreateFoodLog).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: queuedToastMessage() }),
    );
    clearAllPendingBlends();
  });

  it('CP-N2.3 — com internet mas sem resposta (timeout): vai para a fila com o MESMO id', async () => {
    clearAllPendingBlends();
    mockCreateFoodLog.mockRejectedValue(Object.assign(new Error('timeout'), { translationKey: 'errors.network.timeout' }));
    openQuick();
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const sent = (mockCreateFoodLog.mock.calls as Array<[{ clientRequestId: string }]>)[0]?.[0];
    expect(getPendingLogs()[0]?.clientRequestId).toBe(sent?.clientRequestId);
    clearAllPendingBlends();
  });

  it.each([
    ['errors.foodlog_daily_limit', /100 registros/],
    ['errors.foodlog_date_out_of_window', /período de registro/],
    ['errors.validation_invalid_input', /Revise/],
  ])('erro da API (%s): mensagem clara e tela preenchida', async (translationKey, expected) => {
    // CP-N2.3: recusa definitiva (código da API) não vai para a fila.
    const apiCode = {
      'errors.foodlog_daily_limit': 'foodLog/daily-limit',
      'errors.foodlog_date_out_of_window': 'foodLog/date-out-of-window',
      'errors.validation_invalid_input': 'validation/invalid-input',
    }[translationKey];
    mockCreateFoodLog.mockRejectedValue(Object.assign(new Error('x'), { translationKey, apiCode, status: 400 }));
    openQuick();
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(screen.getByTestId('quick-log-message')).toHaveTextContent(expected));
    expect(screen.getByTestId('quick-log-calories').props.value).toBe('200');
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });

  // CP-N2.3: o "tentar de novo" na folha depois de um timeout saiu — timeout,
  // 5xx e 429 agora vão para a fila com o MESMO id (teste "com internet mas
  // sem resposta" acima); o reenvio da fila manda o mesmo corpo e o servidor
  // devolve o já gravado, sem duplicar.

  it('cada abertura é um registro novo (id novo, campos limpos)', async () => {
    openQuick();
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitForSheetToClose();
    pressPlus();
    fireEvent.press(screen.getByTestId('register-option-quick'));
    expect(screen.getByTestId('quick-log-calories').props.value).toBe('');
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(mockCreateFoodLog).toHaveBeenCalledTimes(2));
    expect(sentInput(1).clientRequestId).not.toBe(sentInput(0).clientRequestId);
  });

  it('pelo "+" do Diário: refeição e dia de lá, com o dia à vista e sem Painel atrás', async () => {
    const ref = renderApp();
    act(() => ref.navigate('AppFlow', { screen: 'Track' }));
    fireEvent.press(screen.getByTestId('diario-mais'));
    expect(screen.queryByTestId('register-back')).toBeNull();
    expect(screen.getByTestId('quick-log-day')).toHaveTextContent('Vai para o dia: Ontem');
    expect(screen.getByTestId('quick-log-meal-dinner').props.accessibilityState).toMatchObject({ selected: true });
    type('calories', '200');
    fireEvent.press(screen.getByTestId('quick-log-meal-supper'));
    fireEvent.press(screen.getByTestId('quick-log-save'));
    await waitFor(() => expect(mockCreateFoodLog).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ mealSlot: 'supper', localDate: '2026-12-13' });
    expect(sentInput().localDate).not.toBe(TODAY);
    expect(invalidatedKeys()).toContain('["nutritionDay","2026-12-13"]');
  });
});

describe('CP-N2.2 — água pelo Painel', () => {
  function openWater() {
    renderApp();
    pressPlus();
    fireEvent.press(screen.getByTestId('register-option-water'));
  }

  it('+1 copo registra 250 ml e invalida o dia', async () => {
    openWater();
    fireEvent.press(screen.getByText('+1 copo (250 ml)'));
    await waitForSheetToClose();
    expect(mockLogWater).toHaveBeenCalledTimes(1);
    const [amountMl, ids] = (mockLogWater.mock.calls as Array<[number, { localDate: string }]>)[0] ?? [];
    expect(amountMl).toBe(250);
    expect(invalidatedKeys()).toEqual(expect.arrayContaining([
      JSON.stringify(['nutritionDay', ids?.localDate]), '["hydrationHistory"]',
    ]));
  });

  it('outra quantidade em fl oz vai em ml inteiro; fora da faixa não envia', async () => {
    mockUser = { blendiModel: 'Lite', unitSystem: 'imperial' };
    openWater();
    fireEvent.changeText(screen.getByTestId('water-amount'), '500');
    fireEvent.press(screen.getByTestId('water-save'));
    expect(screen.getByTestId('water-message')).toHaveTextContent('Informe um número entre 0,1 e 169.');
    fireEvent.changeText(screen.getByTestId('water-amount'), '12,5');
    fireEvent.press(screen.getByTestId('water-save'));
    await waitFor(() => expect(mockLogWater).toHaveBeenCalledWith(370, expect.anything()));
  });

  it('a tentativa anterior tinha gravado outra quantidade: troca pela nova', async () => {
    mockLogWater.mockResolvedValueOnce({ success: true, data: { log: { id: 'antigo', amountMl: 250 } } });
    openWater();
    fireEvent.changeText(screen.getByTestId('water-amount'), '400');
    fireEvent.press(screen.getByTestId('water-save'));
    await waitFor(() => expect(mockLogWater).toHaveBeenCalledTimes(2));
    expect(mockDeleteWater).toHaveBeenCalledWith('antigo');
    const ids = (mockLogWater.mock.calls as Array<[number, { clientRequestId: string }]>).map(([, sent]) => sent.clientRequestId);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('CP-N2.3 — sem internet: o copo vai para a fila (dia do registro) e a folha avisa', async () => {
    mockIsConnected = false;
    clearAllPendingBlends();
    openWater();
    fireEvent.press(screen.getByTestId('water-add-glass'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [item] = getPendingLogs();
    expect(item?.type).toBe('hydration');
    expect(item?.type === 'hydration' ? item.body.amountMl : null).toBe(250);
    expect(mockLogWater).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: queuedToastMessage() }),
    );
    clearAllPendingBlends();
  });
});
