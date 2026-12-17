// CP-N2.2a — Tela do Blend: um blend = um registro (mesmo id em toda nova
// tentativa e reabertura), "Tentar de novo" na falha com resposta, favorito
// certo, receita travada com o blend ativo e tela acesa só quando precisa.
// Navegador REAL das abas (AppNavigator) e tela do Blend REAL; só o desenho do
// timer, da avaliação e do cabeçalho da receita são simulados. Textos reais
// de pt-BR.json.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Alert, type AlertButton } from 'react-native';
import type { CreateBlendLogInput, PulseAiRecipe } from '@blendi/shared';

import ptBR from '../locales/pt-BR.json';

type Json = { [key: string]: Json | string };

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

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => mockTranslate(key, options),
    locale: 'pt-BR',
  }),
}));
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../hooks/useToday', () => ({ useToday: () => '2026-12-14' }));
jest.mock('../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: (date: string) => `data ${date}` }) }));
jest.mock('react-native-safe-area-context', () => {
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- mantém o resto do pacote
  return {
    ...jest.requireActual('react-native-safe-area-context'),
    useSafeAreaInsets: () => inset,
  };
});

let mockUser: Record<string, unknown> | null = null;
jest.mock('../store/auth.store', () => {
  const useAuthStore = (selector: (state: Record<string, unknown>) => unknown) => selector({ user: mockUser });
  useAuthStore.getState = () => ({ user: mockUser });
  return { useAuthStore };
});
let mockIsConnected = true;
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ isConnected: mockIsConnected }),
}));

jest.mock('../features/tutorial/TutorialProvider', () => ({
  TutorialProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../features/tutorial/TutorialAnchor', () => ({
  TutorialAnchor: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('./HomeScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { HomeScreen: () => <Text testID="tela-home" /> };
});
jest.mock('./MeScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { MeScreen: () => <Text testID="tela-me" /> };
});
jest.mock('../navigation/PulseAINavigator', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { PulseAINavigator: () => <Text testID="tela-pulse" /> };
});
jest.mock('../navigation/TrackNavigator', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return { TrackNavigator: () => <Text testID="tela-diario" /> };
});

// Só as peças visuais do Blend são trocadas; a tela é a real.
jest.mock('../components/blend/TimerCircle', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable } = require('react-native') as typeof import('react-native');
  return {
    TimerCircle: ({ onComplete }: { onComplete: () => void }) => <Pressable testID="timer-acaba" onPress={onComplete} />,
  };
});
jest.mock('../components/blend/StepModeView', () => ({ StepModeView: () => null }));
jest.mock('../components/blend/ActiveRecipeHeader', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable, Text, View } = require('react-native') as typeof import('react-native');
  return {
    ActiveRecipeHeader: ({ recipe, onClose }: { recipe: { title: string }; onClose?: () => void }) => (
      <View>
        <Text testID="receita-ativa">{recipe.title}</Text>
        <Pressable testID="receita-fechar" onPress={onClose} />
      </View>
    ),
  };
});
jest.mock('../components/blend/RatingBottomSheet', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Pressable, View } = require('react-native') as typeof import('react-native');
  return {
    RatingBottomSheet: ({ visible, onSkip, onRate }: { visible: boolean; onSkip: () => void; onRate: (rating: number) => void }) =>
      visible ? (
        <View>
          <Pressable testID="avaliar-pular" onPress={onSkip} />
          <Pressable testID="avaliar-5" onPress={() => onRate(5)} />
        </View>
      ) : null,
  };
});
jest.mock('../components/blend/CleaningReminder', () => ({ CleaningReminder: () => null }));
const mockActivateKeepAwake = jest.fn((_tag?: string) => Promise.resolve());
const mockDeactivateKeepAwake = jest.fn((_tag?: string) => Promise.resolve());
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (tag?: string) => mockActivateKeepAwake(tag),
  deactivateKeepAwake: (tag?: string) => mockDeactivateKeepAwake(tag),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));

const mockCreateBlendLog = jest.fn();
jest.mock('../services/blendLog.service', () => {
  /** Como o real: sem httpStatus = sem resposta (rede); apiCode decide a recusa definitiva. */
  class BlendLogServiceError extends Error {
    translationKey: string;
    apiCode?: string;
    httpStatus?: number;
    constructor(message: string, translationKey: string, apiCode?: string, httpStatus?: number) {
      super(message);
      this.translationKey = translationKey;
      this.apiCode = apiCode;
      this.httpStatus = httpStatus;
    }
  }
  const permanent = new Set(['foodlog/daily-limit', 'foodlog/date-out-of-window', 'validation/invalid-input']);
  return {
    BlendLogServiceError,
    createBlendLog: (...args: unknown[]) => mockCreateBlendLog(...args) as unknown,
    isPermanentBlendLogError: (error: unknown) =>
      error instanceof BlendLogServiceError && permanent.has((error.apiCode ?? '').toLowerCase()),
    isNetworkBlendLogError: (error: unknown) => error instanceof BlendLogServiceError && error.httpStatus === undefined,
  };
});
jest.mock('../services/analytics.service', () => ({ trackEvent: jest.fn() }));
// O Painel do "+ Registrar" vem junto com as abas; aqui ele não é usado.
jest.mock('../services/nutrition.service', () => ({
  createFoodLog: jest.fn(),
  updateFoodLog: jest.fn(),
  toNutritionServiceError: (error: unknown) => error,
}));
jest.mock('../services/hydration.service', () => ({
  HydrationServiceError: class extends Error {},
  logWater: jest.fn(),
  deleteHydrationLog: jest.fn(),
}));
const mockShowToast = jest.fn();
jest.mock('../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
}));
jest.mock('../utils/toast.utils', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
}));

// CP-N3.3 — o "+" (RegisterSheet) agora lê a dieta do dia e marca refeições:
// aqui sem dieta e sem rede da dieta.
jest.mock('../config/api', () => ({ api: {} }));
jest.mock('../features/diet/marking/useDietDay', () => ({
  ...jest.requireActual<object>('../features/diet/marking/useDietDay'),
  useDietDayView: () => ({ status: 'noDiet', view: null, plan: null, refetch: () => undefined }),
}));
jest.mock('../features/diet/marking/useDietMealMarker', () => ({
  useDietMealMarker: () => ({ tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() }),
}));

import { AppNavigator } from '../navigation/AppNavigator';
import type { RootStackParamList } from '../navigation/types';
import { useBlendStore } from '../store/blend.store';
import { addPendingBlend, clearAllPendingBlends, getPendingBlends, resetBlendHandOffForTests } from '../utils/pendingBlends.utils';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a classe do mock acima
const { BlendLogServiceError } = require('../services/blendLog.service') as {
  BlendLogServiceError: new (message: string, translationKey: string, apiCode?: string, httpStatus?: number) => Error;
};

const Root = createNativeStackNavigator<RootStackParamList>();
let queryClient: QueryClient;
let alertSpy: jest.SpyInstance;

const KEEP_AWAKE_TAG = 'blendi-blend-timer';
const SERVER_ERROR_TEXT = 'Erro no servidor. Estamos resolvendo — tente novamente em breve.';

function renderApp() {
  const ref = createNavigationContainerRef<RootStackParamList>();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer ref={ref}>
        <Root.Navigator screenOptions={{ headerShown: false }}>
          <Root.Screen name="AppFlow" component={AppNavigator} />
        </Root.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
  return { ref, unmount: view.unmount };
}
type NavRef = ReturnType<typeof renderApp>['ref'];

function recipe(title: string, protein = 30): PulseAiRecipe {
  return {
    title,
    ingredients: [{ name: 'Banana', amount: '1' }],
    macros: { protein, carbs: 40, fat: 8, calories: 350 },
    prepTimeSeconds: 60,
    blendInstruction: 'Bata',
    hasSubstitutes: false,
  };
}

const openBlend = (ref: NavRef, params?: { recipe: PulseAiRecipe; favoriteId?: string }) =>
  act(() => ref.navigate('AppFlow', { screen: 'Blend', params }));
const goTo = (ref: NavRef, screen: 'Home' | 'Me') => act(() => ref.navigate('AppFlow', { screen }));
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const sent = (call = 0) => (mockCreateBlendLog.mock.calls as Array<[CreateBlendLogInput]>)[call]?.[0];
const serverError = () => new BlendLogServiceError('500', 'errors.network_internal_server_error', undefined, 500);

function startBlend() {
  fireEvent.press(screen.getByText('Iniciar Blend'));
}

/** O timer acaba e a avaliação aparece (800 ms depois). */
function finishTimer() {
  fireEvent.press(screen.getByTestId('timer-acaba'));
  act(() => { jest.advanceTimersByTime(900); });
}

async function skipRating() {
  fireEvent.press(screen.getByTestId('avaliar-pular'));
  await flush();
}

/** A pergunta de troca aberta agora: título e o botão a tocar. */
function lastAlert(): { title: string; message?: string; press: (label: string) => void } {
  const call = alertSpy.mock.calls.at(-1) as [string, string | undefined, AlertButton[]] | undefined;
  if (!call) throw new Error('nenhuma pergunta aberta');
  const [title, message, buttons] = call;
  return {
    title,
    message,
    press: (label: string) => {
      const button = buttons.find(candidate => candidate.text === label);
      if (!button) throw new Error(`sem o botão ${label}`);
      act(() => { button.onPress?.(); });
    },
  };
}

beforeEach(async () => {
  jest.useFakeTimers();
  await useBlendStore.persist.rehydrate();
  mockUser = { id: 'u1', blendiModel: 'Burst', blendiOwnership: 'blendi', unitSystem: 'metric' };
  mockIsConnected = true;
  for (const fn of [mockShowToast, mockCreateBlendLog, mockActivateKeepAwake, mockDeactivateKeepAwake]) fn.mockClear();
  mockCreateBlendLog.mockReset();
  mockCreateBlendLog.mockResolvedValue({});
  useBlendStore.setState({
    activeRecipe: null, activeFavoriteId: null, timerStartedAt: null, isTimerRunning: false, timerDuration: 30, lastBlend: null,
    submission: null,
  });
  clearAllPendingBlends();
  resetBlendHandOffForTests();
  queryClient = new QueryClient();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => { jest.runOnlyPendingTimers(); });
  jest.useRealTimers();
  queryClient.clear();
  jest.restoreAllMocks();
});

// ─── Tarefa 1 ────────────────────────────────────────────────────────────────

describe('CP-N2.2a — um blend = um registro', () => {
  it('falha com resposta do servidor (5xx): mensagem e "Tentar de novo" com o MESMO id; o blend segue ativo até gravar', async () => {
    mockCreateBlendLog.mockReset();
    mockCreateBlendLog.mockRejectedValueOnce(serverError()).mockResolvedValueOnce({});
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    startBlend();
    finishTimer();
    fireEvent.press(screen.getByTestId('avaliar-5'));
    await flush();

    expect(screen.getByTestId('blend-retry')).toBeTruthy();
    expect(screen.getByText(SERVER_ERROR_TEXT)).toBeTruthy();
    expect(useBlendStore.getState().isTimerRunning).toBe(true);
    expect(getPendingBlends()).toHaveLength(0);

    fireEvent.press(screen.getByTestId('blend-retry'));
    await flush();

    expect(mockCreateBlendLog).toHaveBeenCalledTimes(2);
    for (const field of ['clientRequestId', 'localDate', 'mealSlot', 'completedAt', 'rating', 'recipeName'] as const) {
      expect(sent(1)?.[field]).toEqual(sent(0)?.[field]);
    }
    expect(sent(1)?.rating).toBe(5);
    expect(sent(1)?.blendiModel).toBe('Burst');
    expect(useBlendStore.getState().isTimerRunning).toBe(false);
    expect(useBlendStore.getState().submission).toBeNull();
    expect(screen.queryByTestId('blend-retry')).toBeNull();
  });

  it('reabrir o app com a avaliação pendente: mesma receita, mesmo favorito e MESMO id', async () => {
    mockCreateBlendLog.mockReset();
    mockCreateBlendLog.mockRejectedValueOnce(serverError()).mockResolvedValueOnce({});
    const first = renderApp();
    openBlend(first.ref, { recipe: recipe('Verde'), favoriteId: 'fav-1' });
    startBlend();
    finishTimer();
    await skipRating();
    const firstId = sent(0)?.clientRequestId;
    expect(firstId).toMatch(/^[0-9a-f-]{36}$/);

    // Fecha o app: some tudo da memória; fica o que estava gravado no aparelho.
    first.unmount();
    const { name, storage } = useBlendStore.persist.getOptions();
    if (!name || !storage) throw new Error('blend.store sem persistência');
    const saved = await storage.getItem(name);
    useBlendStore.setState({
      activeRecipe: null, activeFavoriteId: null, timerStartedAt: null, isTimerRunning: false, submission: null,
    });
    if (saved) await storage.setItem(name, saved);
    await act(async () => { await useBlendStore.persist.rehydrate(); });
    expect(useBlendStore.getState().submission?.clientRequestId).toBe(firstId);

    const second = renderApp();
    openBlend(second.ref);
    act(() => { jest.advanceTimersByTime(900); });
    await skipRating();

    expect(mockCreateBlendLog).toHaveBeenCalledTimes(2);
    expect(sent(1)?.clientRequestId).toBe(firstId);
    expect(sent(1)?.completedAt).toBe(sent(0)?.completedAt);
    expect(sent(1)?.recipeName).toBe('Verde');
    expect(sent(1)?.fromFavoriteId).toBe('fav-1');
  });

  it('resposta perdida (sem resposta do servidor): vai para a fila com o MESMO id e sai do estado ativo', async () => {
    // Se o servidor gravou e só a resposta se perdeu, o reenvio da fila leva o
    // mesmo id e o servidor devolve 200 do primeiro, sem segundo registro
    // (API: blendLog.diary.cpN12.test.ts, "mesmo clientRequestId duas vezes").
    mockCreateBlendLog.mockReset();
    mockCreateBlendLog.mockRejectedValue(new BlendLogServiceError('timeout', 'errors.network.timeout'));
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    startBlend();
    finishTimer();
    await skipRating();

    const queued = getPendingBlends();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.clientRequestId).toBe(sent(0)?.clientRequestId);
    expect(queued[0]?.completedAt).toBe(sent(0)?.completedAt);
    expect(useBlendStore.getState().isTimerRunning).toBe(false);
    expect(screen.queryByTestId('blend-retry')).toBeNull();
    expect(mockShowToast).toHaveBeenCalledWith('Blend salvo localmente — será sincronizado com conexão');
  });

  it('recusa definitiva: avisa, não vai para a fila, sem "Tentar de novo", e o blend sai do estado ativo', async () => {
    mockCreateBlendLog.mockReset();
    mockCreateBlendLog.mockRejectedValue(
      new BlendLogServiceError('limite', 'errors.foodlog_daily_limit', 'foodLog/daily-limit', 409),
    );
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    startBlend();
    finishTimer();
    await skipRating();

    expect(mockShowToast).toHaveBeenCalledWith(mockTranslate('errors.foodlog_daily_limit'));
    expect(getPendingBlends()).toHaveLength(0);
    expect(screen.queryByTestId('blend-retry')).toBeNull();
    expect(useBlendStore.getState().isTimerRunning).toBe(false);
  });

  it('blend que um build anterior já pôs na fila (timer ainda marcado): não pede a avaliação de novo', () => {
    const startedAt = Date.now() - 60_000;
    act(() => {
      useBlendStore.setState({
        isTimerRunning: true, timerDuration: 30,
        timerStartedAt: new Date(startedAt).toISOString() as unknown as Date,
      });
    });
    addPendingBlend({
      protein: 0, carbs: 0, fat: 0, calories: 0, blendiModel: 'Lite', durationSeconds: 30,
      completedAt: new Date(startedAt + 30_000).toISOString(),
    });
    const { ref } = renderApp();
    openBlend(ref);
    act(() => { jest.advanceTimersByTime(900); });

    expect(screen.queryByTestId('avaliar-pular')).toBeNull();
    expect(useBlendStore.getState().isTimerRunning).toBe(false);
    expect(getPendingBlends()).toHaveLength(1);
  });

  it('id novo só com timer novo (parar no meio não cria id)', async () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    startBlend();
    finishTimer();
    await skipRating();
    act(() => { jest.advanceTimersByTime(400); });

    startBlend();
    fireEvent.press(screen.getByText('Parar'));
    expect(useBlendStore.getState().submission).toBeNull();
    act(() => { jest.advanceTimersByTime(400); });

    startBlend();
    finishTimer();
    await skipRating();

    expect(mockCreateBlendLog).toHaveBeenCalledTimes(2);
    expect(sent(1)?.clientRequestId).not.toBe(sent(0)?.clientRequestId);
  });
});

// ─── Tarefa 2 ────────────────────────────────────────────────────────────────

describe('CP-N2.2a — favorito certo', () => {
  it('favorito → receita comum: o favorito é limpo e o blend vai sem fromFavoriteId', async () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Favorita'), favoriteId: 'fav-1' });
    expect(useBlendStore.getState().activeFavoriteId).toBe('fav-1');

    goTo(ref, 'Home');
    openBlend(ref, { recipe: recipe('Da Home') });
    expect(useBlendStore.getState().activeFavoriteId).toBeNull();

    startBlend();
    finishTimer();
    await skipRating();
    expect(sent(0)?.recipeName).toBe('Da Home');
    expect(sent(0)).not.toHaveProperty('fromFavoriteId');
  });

  it('Blend aberto sem parâmetros ("+ Registrar", notificação): mantém a receita e o favorito que estavam', async () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Favorita'), favoriteId: 'fav-1' });
    goTo(ref, 'Me');
    openBlend(ref);
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Favorita');

    startBlend();
    finishTimer();
    await skipRating();
    expect(sent(0)?.fromFavoriteId).toBe('fav-1');
  });
});

// ─── Tarefa 3 ────────────────────────────────────────────────────────────────

describe('CP-N2.2a — receita travada com o blend ativo', () => {
  it('timer rodando + receita nova: pergunta; Cancelar mantém blend e receita e limpa os parâmetros', async () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    startBlend();
    goTo(ref, 'Home');
    openBlend(ref, { recipe: recipe('Segunda') });

    const question = lastAlert();
    expect(question.title).toBe('Parar este blend e trocar de receita?');
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Primeira');

    question.press('Cancelar');
    expect(useBlendStore.getState().isTimerRunning).toBe(true);
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Primeira');
    expect(ref.getCurrentRoute()?.params).toEqual({ recipe: undefined, favoriteId: undefined });
    expect(alertSpy).toHaveBeenCalledTimes(1);

    // O blend que continuou é gravado com a receita dele.
    finishTimer();
    await skipRating();
    expect(sent(0)?.recipeName).toBe('Primeira');
  });

  it('timer rodando + receita nova + Trocar: zera o timer, não grava e carrega a receita nova', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    startBlend();
    openBlend(ref, { recipe: recipe('Segunda'), favoriteId: 'fav-2' });

    lastAlert().press('Trocar');
    act(() => { jest.advanceTimersByTime(400); });

    expect(useBlendStore.getState().isTimerRunning).toBe(false);
    expect(useBlendStore.getState().submission).toBeNull();
    expect(useBlendStore.getState().activeFavoriteId).toBe('fav-2');
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Segunda');
    expect(screen.getByText('Iniciar Blend')).toBeTruthy();
    expect(mockCreateBlendLog).not.toHaveBeenCalled();
  });

  it('blend terminado aguardando avaliação: "Descartar este blend sem registrar?"; Cancelar devolve a avaliação', async () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    startBlend();
    finishTimer();
    openBlend(ref, { recipe: recipe('Segunda') });

    const question = lastAlert();
    expect(question.title).toBe('Descartar este blend sem registrar?');
    // Enquanto a pergunta está aberta, a avaliação espera.
    expect(screen.queryByTestId('avaliar-pular')).toBeNull();

    question.press('Cancelar');
    expect(screen.getByTestId('avaliar-pular')).toBeTruthy();
    await skipRating();
    expect(sent(0)?.recipeName).toBe('Primeira');
  });

  it('blend terminado + Trocar: descarta sem gravar e carrega a receita nova', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    startBlend();
    finishTimer();
    openBlend(ref, { recipe: recipe('Segunda') });

    lastAlert().press('Trocar');
    act(() => { jest.advanceTimersByTime(1000); });

    expect(screen.queryByTestId('avaliar-pular')).toBeNull();
    expect(useBlendStore.getState().isTimerRunning).toBe(false);
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Segunda');
    expect(mockCreateBlendLog).not.toHaveBeenCalled();
  });

  it('"x" da receita com o timer rodando: pergunta antes; sem timer, tira direto', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    startBlend();
    fireEvent.press(screen.getByTestId('receita-fechar'));
    expect(lastAlert().title).toBe('Parar este blend e trocar de receita?');
    lastAlert().press('Cancelar');
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Primeira');

    fireEvent.press(screen.getByText('Parar'));
    act(() => { jest.advanceTimersByTime(400); });
    fireEvent.press(screen.getByTestId('receita-fechar'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('receita-ativa')).toBeNull();
  });

  it('sem blend ativo, receita nova entra direto (sem pergunta)', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Primeira') });
    openBlend(ref, { recipe: recipe('Segunda') });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('receita-ativa')).toHaveTextContent('Segunda');
  });
});

// ─── Tarefa 4 ────────────────────────────────────────────────────────────────

describe('CP-N2.2a — tela acesa só com o timer contando e o Blend em foco', () => {
  const activations = () => mockActivateKeepAwake.mock.calls.length;
  const releases = () => mockDeactivateKeepAwake.mock.calls.length;

  it('ativa ao iniciar; libera ao sair da tela, ao parar e ao terminar', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    expect(activations()).toBe(0);

    startBlend();
    expect(activations()).toBe(1);
    expect(mockActivateKeepAwake).toHaveBeenLastCalledWith(KEEP_AWAKE_TAG);

    goTo(ref, 'Home');
    expect(releases()).toBe(1);
    expect(mockDeactivateKeepAwake).toHaveBeenLastCalledWith(KEEP_AWAKE_TAG);

    openBlend(ref);
    expect(activations()).toBe(2);

    fireEvent.press(screen.getByText('Parar'));
    expect(releases()).toBe(2);
    act(() => { jest.advanceTimersByTime(400); });
    expect(activations()).toBe(2);

    startBlend();
    expect(activations()).toBe(3);
    finishTimer();
    expect(releases()).toBe(3);
  });

  it('timer parado (tela aberta sem blend, ou avaliação pendente): não liga', () => {
    const { ref } = renderApp();
    openBlend(ref, { recipe: recipe('Verde') });
    goTo(ref, 'Home');
    openBlend(ref);
    expect(activations()).toBe(0);
  });
});
