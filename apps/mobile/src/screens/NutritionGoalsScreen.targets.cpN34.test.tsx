// CP-N3.4 — Tela "Metas" (NutritionGoalsScreen): os 3 modos (GET/PUT
// /users/me/targets), piso (aviso âmbar; 409 → confirmar → reenvio com
// confirmFloor; modo app confirma antes do PATCH), menor de idade (400),
// dieta indisponível (409), consentimento recusado (só o app; 403), sem
// internet (não troca o modo), cadeado dos tipos de dia no grátis (paywall
// 'pro_feature'), avisos de dieta incompleta/teto, fuso antes do PATCH e do
// PUT, confirmação do piso do modo app gravada no servidor (PUT confirmFloor
// depois do PATCH) e a invalidação única. Mesmo padrão de mocks do NutritionGoalsScreen.test.tsx;
// o React Query é o real (para ver o cache e as invalidações).
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { Alert, TextInput, type AlertButton } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import type { ComponentProps } from 'react';
import {
  TARGETS_ERROR_CODES,
  targetsStateSchema,
  type ResolvedTargetsResponse,
  type TargetsStateResponse,
} from '@blendi/shared';

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));

const mockApiGet = jest.fn<Promise<unknown>, unknown[]>();
const mockApiPatch = jest.fn<Promise<unknown>, unknown[]>();
const mockApiPut = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('../config/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    patch: (...args: unknown[]) => mockApiPatch(...args),
    put: (...args: unknown[]) => mockApiPut(...args),
  },
}));

let mockAuthState: Record<string, unknown> = {};
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector(mockAuthState),
}));

const mockSyncTimezone = jest.fn<Promise<void>, []>();
jest.mock('../services/timezone.service', () => ({
  syncTimezoneIfNeeded: () => mockSyncTimezone(),
}));

const mockShowToast = jest.fn<void, unknown[]>();
jest.mock('../utils/toast.utils', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
}));

import { QUERY_KEYS } from '../config/cache.config';
import { useNetworkStore } from '../store/network.store';
import { NutritionGoalsScreen } from './NutritionGoalsScreen';

// ─── Dados ────────────────────────────────────────────────────────────────────

const PROFILE = {
  dailyProteinTarget: 150,
  dailyCarbTarget: 200,
  dailyCalorieTarget: 2000,
  dailyHydrationTarget: 2500,
  dietaryPreferences: [],
};

function resolved(calories: number, extra: Partial<ResolvedTargetsResponse> = {}): ResolvedTargetsResponse {
  return {
    targets: { calories, protein: 150, carbs: 200, fat: 60, hydrationMl: 2500 },
    source: 'user_profile',
    effectiveMode: 'app',
    dayTypeId: null,
    derived: { calories: false, protein: false, carbs: false, fat: false },
    floorKcal: 1500,
    warnings: [],
    blocked: false,
    ...extra,
  };
}

const DIET: NonNullable<TargetsStateResponse['previews']['diet']> = {
  author: 'nutritionist',
  declared: resolved(1800, { source: 'diet_plan', effectiveMode: 'diet' }),
  calculated: resolved(1950, { source: 'diet_plan', effectiveMode: 'diet' }),
  dayTypes: [
    {
      dayTypeId: 'all_days',
      name: 'Todos os dias',
      declared: { calories: 1800, protein: 140, carbs: 180, fat: 60 },
      calculated: { calories: 1950, protein: 150, carbs: 200, fat: 65 },
      differencePercent: 8,
      mealsComplete: true,
      aboveCap: false,
    },
    {
      dayTypeId: 'train',
      name: 'Treino',
      declared: { calories: 2200, protein: 160, carbs: 250, fat: 60 },
      calculated: null,
      differencePercent: null,
      mealsComplete: false,
      aboveCap: false,
    },
  ],
  todayDayTypeId: 'all_days',
};

function makeState(overrides: Partial<TargetsStateResponse> = {}): TargetsStateResponse {
  const state: TargetsStateResponse = {
    mode: 'app',
    basis: 'declared',
    manual: null,
    floorConfirmedFor: null,
    minor: false,
    isPro: false,
    personalizationAllowed: true,
    today: { ...resolved(2000), localDate: '2026-12-17' as TargetsStateResponse['today']['localDate'] },
    previews: { app: resolved(2000), manual: null, diet: null },
    notice: null,
    ...overrides,
  };
  // O fixture segue o contrato do shared (o serviço valida com ele).
  return targetsStateSchema.parse(state);
}

function ok<T>(data: T) {
  return Promise.resolve({ data: { success: true, data } });
}

function httpError(status: number, code: string, data?: unknown): AxiosError {
  const config = { headers: {} } as never;
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, code, data },
  });
}

let currentState = makeState();

// ─── Render ───────────────────────────────────────────────────────────────────

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const navigation = {
  goBack: mockGoBack,
  navigate: mockNavigate,
  dispatch: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

const clients: QueryClient[] = [];
async function renderScreen() {
  // retryDelay 0: o useTargetsState tem `retry: 1` (vence o retry:false daqui);
  // sem isso, o GET que falha espera o 1 s padrão do React Query antes da 2ª tentativa.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0, gcTime: Infinity } },
  });
  clients.push(queryClient);
  queryClient.setQueryData(QUERY_KEYS.userProfile, { success: true, data: { user: PROFILE } });
  const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
  const props = { navigation, route: { key: 'goals', name: 'NutritionGoals' } } as unknown as ComponentProps<
    typeof NutritionGoalsScreen
  >;
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <NutritionGoalsScreen {...props} />
    </QueryClientProvider>,
  );
  // Sem `expect(...).toBeNull()` aqui: enquanto o "carregando" existe, o matcher
  // falho formata o elemento recebido com o pretty-format, que percorre a árvore
  // inteira (pais, filhos, props) — ~0,5 s de CPU por tentativa do waitFor. Isso
  // trava o event loop, atrasa a própria resposta da query e deixava cada teste
  // em ~2 s (e estourando os 5 s com a suíte toda em paralelo). Erro simples = barato.
  await waitFor(() => {
    if (utils.queryByTestId('targets-mode-loading')) throw new Error('metas ainda carregando');
  });
  return { ...utils, queryClient, invalidateSpy };
}

type Utils = Awaited<ReturnType<typeof renderScreen>>;

async function pressSave(utils: Utils) {
  await act(async () => {
    fireEvent.press(utils.getByRole('button', { name: 'common.actions.save' }));
    await Promise.resolve();
  });
}

function alertButton(callIndex: number, text: string): AlertButton {
  const buttons: AlertButton[] = jest.mocked(Alert.alert).mock.calls[callIndex]?.[2] ?? [];
  const button = buttons.find(candidate => candidate.text === text);
  if (!button) throw new Error(`sem o botão ${text}`);
  return button;
}

beforeEach(() => {
  currentState = makeState();
  mockAuthState = { user: { ...PROFILE }, updateUserProfile: jest.fn() };
  mockApiGet.mockReset().mockImplementation((url: unknown) =>
    url === '/users/me/targets' ? ok({ targets: currentState }) : ok({ user: PROFILE }),
  );
  mockApiPatch.mockReset().mockImplementation(() => ok({ user: PROFILE }));
  mockApiPut.mockReset().mockImplementation(() => ok({ targets: currentState }));
  mockSyncTimezone.mockReset().mockResolvedValue(undefined);
  mockShowToast.mockReset();
  mockGoBack.mockReset();
  mockNavigate.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  useNetworkStore.setState({ isConnected: true, isInternetReachable: true });
});

afterEach(() => {
  jest.mocked(Alert.alert).mockRestore();
  clients.splice(0).forEach(client => client.clear());
});

// ─── Modos ────────────────────────────────────────────────────────────────────

describe('CP-N3.4 — Metas: os 3 modos', () => {
  it('mostra os 3 modos (rádio) com o salvo marcado e o "vale a partir de hoje"', async () => {
    const utils = await renderScreen();
    for (const mode of ['app', 'diet', 'manual']) {
      expect(utils.getByTestId(`targets-mode-${mode}`).props.accessibilityRole).toBe('radio');
    }
    expect(utils.getByTestId('targets-mode-app').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(utils.getByTestId('targets-from-today')).toBeTruthy();
    // Modo app: os campos de sempre (proteína, carbo, calorias e água).
    expect(utils.UNSAFE_getAllByType(TextInput)).toHaveLength(4);
  });

  it('modo app com o limite de 1%/semana aplicado mostra o aviso', async () => {
    currentState = makeState({
      previews: {
        app: resolved(1900, { warnings: [{ code: 'weeklyLossAboveLimit', maxWeeklyLossPercent: 1, applied: true }] }),
        manual: null,
        diet: null,
      },
    });
    const utils = await renderScreen();
    expect(utils.getByTestId('targets-warning-weekly').props.accessibilityLabel).toMatch(/^targets\.weeklyLossApplied/);
  });

  it('modo manual: kcal vazio = calculado pelos macros; salvar sincroniza o fuso e faz o PUT', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-protein'), '150');
    fireEvent.changeText(utils.getByTestId('targets-manual-carbs'), '200');
    fireEvent.changeText(utils.getByTestId('targets-manual-fat'), '60');
    // 150×4 + 200×4 + 60×9 = 1940
    expect(utils.getByTestId('targets-manual-calories-derived').props.children).toMatch(/1\.?940/);
    // Fora do modo app só a água fica dos campos antigos (+ os 4 manuais).
    expect(utils.UNSAFE_getAllByType(TextInput)).toHaveLength(5);

    await pressSave(utils);
    await waitFor(() => expect(mockApiPut).toHaveBeenCalledTimes(1));
    expect(mockApiPut).toHaveBeenCalledWith('/users/me/targets', {
      mode: 'manual',
      manual: { protein: 150, carbs: 200, fat: 60 },
    });
    expect(mockSyncTimezone.mock.invocationCallOrder[0]).toBeLessThan(mockApiPut.mock.invocationCallOrder[0]);
    expect(mockApiPatch).not.toHaveBeenCalled();
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
    expect(mockShowToast).toHaveBeenCalledWith('nutritionGoals.saved');
  });

  it('modo manual: os 4 sem bater → aviso de mismatch (não bloqueia); abaixo do piso → aviso âmbar', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1000');
    fireEvent.changeText(utils.getByTestId('targets-manual-protein'), '150');
    fireEvent.changeText(utils.getByTestId('targets-manual-carbs'), '200');
    fireEvent.changeText(utils.getByTestId('targets-manual-fat'), '60');
    expect(utils.getByTestId('targets-manual-mismatch')).toBeTruthy();
    expect(utils.getByTestId('targets-warning-floor').props.accessibilityLabel).toMatch(/^targets\.belowFloor.*1\.?500/);
    expect(utils.getByRole('button', { name: 'common.actions.save' })).not.toBeDisabled();
  });

  it('modo manual inválido (decimal) não deixa salvar', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1800,5');
    expect(utils.getByTestId('targets-manual-calories-error')).toBeTruthy();
    expect(utils.getByRole('button', { name: 'common.actions.save' })).toBeDisabled();
  });
});

// ─── Piso, menor e dieta indisponível ─────────────────────────────────────────

describe('CP-N3.4 — Metas: respostas do PUT', () => {
  it('409 do piso → "Quer manter?" com o piso → reenvio com confirmFloor: true', async () => {
    mockApiPut
      .mockImplementationOnce(() =>
        Promise.reject(httpError(409, TARGETS_ERROR_CODES.floorConfirmationRequired, { floorKcal: 1500, calories: 1000 })),
      )
      .mockImplementationOnce(() => ok({ targets: currentState }));
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1000');
    await pressSave(utils);

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    const [title, message] = jest.mocked(Alert.alert).mock.calls[0];
    expect(title).toBe('targets.floorConfirm.title');
    expect(message).toMatch(/^targets\.floorConfirm\.message.*1\.?500/);
    expect(mockGoBack).not.toHaveBeenCalled();

    await act(async () => {
      alertButton(0, 'targets.floorConfirm.keep').onPress?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(mockApiPut).toHaveBeenCalledTimes(2));
    expect(mockApiPut.mock.calls[1][1]).toEqual({ mode: 'manual', manual: { calories: 1000 }, confirmFloor: true });
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  });

  it('"Revisar" no piso não reenvia e mantém a tela', async () => {
    mockApiPut.mockImplementationOnce(() =>
      Promise.reject(httpError(409, TARGETS_ERROR_CODES.floorConfirmationRequired, { floorKcal: 1200, calories: 1000 })),
    );
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1000');
    await pressSave(utils);
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    expect(alertButton(0, 'targets.floorConfirm.review').style).toBe('cancel');
    expect(mockApiPut).toHaveBeenCalledTimes(1);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('modo app abaixo do piso: aviso âmbar e confirmação ANTES do PATCH', async () => {
    const utils = await renderScreen();
    const calories = utils.UNSAFE_getAllByType(TextInput)[2];
    fireEvent.changeText(calories, '1000');
    expect(utils.getByTestId('targets-warning-floor')).toBeTruthy();
    await pressSave(utils);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(mockApiPatch).not.toHaveBeenCalled();
    await act(async () => {
      alertButton(0, 'targets.floorConfirm.keep').onPress?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(mockApiPatch).toHaveBeenCalledWith('/users/me', { dailyCalorieTarget: 1000 }));
    // A confirmação vai também para o servidor, DEPOIS do PATCH.
    await waitFor(() => expect(mockApiPut).toHaveBeenCalledWith('/users/me/targets', { mode: 'app', confirmFloor: true }));
    expect(mockApiPatch.mock.invocationCallOrder[0]).toBeLessThan(mockApiPut.mock.invocationCallOrder[0] ?? 0);
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  });

  it('modo app abaixo do piso: o PUT da confirmação falhar não desfaz o salvar (o PATCH já gravou)', async () => {
    mockApiPut.mockImplementationOnce(() => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK')));
    const utils = await renderScreen();
    fireEvent.changeText(utils.UNSAFE_getAllByType(TextInput)[2], '1000');
    await pressSave(utils);
    await act(async () => {
      alertButton(0, 'targets.floorConfirm.keep').onPress?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(mockApiPut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
    expect(mockShowToast).toHaveBeenCalledWith('nutritionGoals.saved');
    const keys = utils.invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(QUERY_KEYS.nutritionDay);
  });

  it('modo app acima do piso: só o PATCH (sem PUT de confirmação)', async () => {
    const utils = await renderScreen();
    fireEvent.changeText(utils.UNSAFE_getAllByType(TextInput)[2], '1800');
    await pressSave(utils);
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
    expect(mockApiPatch).toHaveBeenCalledWith('/users/me', { dailyCalorieTarget: 1800 });
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  it('fuso (A9): sincroniza antes do PATCH; a falha do sync não impede salvar', async () => {
    mockSyncTimezone.mockRejectedValueOnce(new Error('offline'));
    const utils = await renderScreen();
    fireEvent.changeText(utils.UNSAFE_getAllByType(TextInput)[2], '1800');
    await pressSave(utils);
    await waitFor(() => expect(mockApiPatch).toHaveBeenCalledTimes(1));
    expect(mockSyncTimezone).toHaveBeenCalled();
    expect(mockSyncTimezone.mock.invocationCallOrder[0]).toBeLessThan(mockApiPatch.mock.invocationCallOrder[0] ?? 0);
    await waitFor(() => expect(mockGoBack).toHaveBeenCalledTimes(1));
  });

  it('400 menor de idade → explicação simples, sem sair da tela', async () => {
    mockApiPut.mockImplementationOnce(() => Promise.reject(httpError(400, TARGETS_ERROR_CODES.minorDeficitBlocked)));
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1600');
    await pressSave(utils);
    expect(await utils.findByText('targets.errors.minorBlocked')).toBeTruthy();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('409 dieta indisponível → explicação pelo motivo', async () => {
    currentState = makeState({ previews: { app: resolved(2000), manual: null, diet: DIET } });
    mockApiPut.mockImplementationOnce(() =>
      Promise.reject(httpError(409, TARGETS_ERROR_CODES.dietUnavailable, { reason: 'dietIncomplete' })),
    );
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    await pressSave(utils);
    expect(await utils.findByText('targets.errors.dietIncomplete')).toBeTruthy();
  });

  it('403 consentimento recusado → explicação e relê o estado', async () => {
    mockApiPut.mockImplementationOnce(() => Promise.reject(httpError(403, TARGETS_ERROR_CODES.healthDataConsentDeclined)));
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1800');
    await pressSave(utils);
    expect(await utils.findByText('targets.errors.consentDeclined')).toBeTruthy();
    const keys = utils.invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(QUERY_KEYS.targets);
  });

  it('PUT certo: invalidação única de tudo que lê a meta', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-calories'), '1800');
    await pressSave(utils);
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    const keys = utils.invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
    for (const key of [
      QUERY_KEYS.nutritionDay,
      QUERY_KEYS.nutritionHistory,
      QUERY_KEYS.userProfile,
      QUERY_KEYS.dailyMissions,
      QUERY_KEYS.weeklyReportLatest,
      QUERY_KEYS.weeklyReport,
      QUERY_KEYS.hydrationHistory,
      QUERY_KEYS.targets,
    ]) {
      expect(keys).toContainEqual(key);
    }
    // A dieta do dia (['dietPlan', 'day', data]) entra por predicado.
    const predicate = utils.invalidateSpy.mock.calls.map(([filters]) => filters?.predicate).find(Boolean);
    expect(predicate?.({ queryKey: ['dietPlan', 'day', '2026-12-17'] } as never)).toBe(true);
    expect(predicate?.({ queryKey: ['dietPlan', 'active'] } as never)).toBe(false);
  });
});

// ─── Dieta ────────────────────────────────────────────────────────────────────

describe('CP-N3.4 — Metas: modo dieta', () => {
  it('sem dieta → atalho para Minha dieta', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    fireEvent.press(utils.getByTestId('targets-diet-create'));
    expect(mockNavigate).toHaveBeenCalledWith('AppFlow', { screen: 'Track', params: { screen: 'DietPlan', initial: false } });
  });

  it('grátis: totais da nutricionista × soma calculada, diferença %, só o dia de hoje e cadeado nos tipos (pro_feature)', async () => {
    currentState = makeState({ previews: { app: resolved(2000), manual: null, diet: DIET } });
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    expect(utils.getByTestId('targets-diet-basis-declared').props.accessibilityLabel).toMatch(/^targets\.diet\.declaredNutritionist.*1\.?800/);
    expect(utils.getByTestId('targets-diet-basis-calculated').props.accessibilityLabel).toMatch(/1\.?950/);
    expect(utils.getByTestId('targets-diet-difference').props.children).toMatch(/^targets\.diet\.differenceAbove.*"8"/);
    expect(utils.queryByTestId('targets-diet-day-types')).toBeNull();
    fireEvent.press(utils.getByTestId('targets-diet-day-types-lock'));
    expect(mockNavigate).toHaveBeenCalledWith('Upgrade', { trigger: 'pro_feature' });
  });

  it('Pro com tipos de dia: uma linha por tipo, sem cadeado', async () => {
    currentState = makeState({ isPro: true, previews: { app: resolved(2000), manual: null, diet: DIET } });
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    expect(utils.getByTestId('targets-diet-day-type-all_days')).toBeTruthy();
    expect(utils.getByTestId('targets-diet-day-type-train')).toBeTruthy();
    expect(utils.queryByTestId('targets-diet-day-types-lock')).toBeNull();
  });

  it('soma calculada incompleta e acima do teto: avisos; salvar manda a base', async () => {
    currentState = makeState({
      previews: {
        app: resolved(2000),
        manual: null,
        diet: {
          ...DIET,
          calculated: null,
          dayTypes: [{ ...DIET.dayTypes[0], calculated: null, differencePercent: null, mealsComplete: false, aboveCap: true }],
        },
      },
    });
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    fireEvent.press(utils.getByTestId('targets-diet-basis-calculated'));
    expect(utils.getByTestId('targets-diet-incomplete')).toBeTruthy();
    expect(utils.getByTestId('targets-diet-above-cap')).toBeTruthy();
    await pressSave(utils);
    await waitFor(() => expect(mockApiPut).toHaveBeenCalledWith('/users/me/targets', { mode: 'diet', basis: 'calculated' }));
  });
});

// ─── Consentimento e rede ─────────────────────────────────────────────────────

describe('CP-N3.4 — Metas: consentimento e sem internet', () => {
  it('consentimento recusado → só o modo app, com explicação', async () => {
    currentState = makeState({ personalizationAllowed: false });
    const utils = await renderScreen();
    expect(utils.getByTestId('targets-consent-declined')).toBeTruthy();
    expect(utils.getByTestId('targets-mode-app')).toBeTruthy();
    expect(utils.queryByTestId('targets-mode-diet')).toBeNull();
    expect(utils.queryByTestId('targets-mode-manual')).toBeNull();
  });

  it('sem internet: o modo não troca (rádios travados) e aparece a mensagem', async () => {
    const utils = await renderScreen();
    act(() => {
      useNetworkStore.setState({ isConnected: false, isInternetReachable: false });
    });
    expect(utils.getByTestId('targets-offline')).toBeTruthy();
    expect(utils.getByTestId('targets-mode-manual').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    expect(utils.queryByTestId('targets-manual-panel')).toBeNull();
    expect(utils.getByRole('button', { name: 'common.actions.save' })).toBeDisabled();
  });

  it('sem internet ao abrir (GET falha): fica no modo app, com a mensagem e sem trocar', async () => {
    useNetworkStore.setState({ isConnected: false, isInternetReachable: false });
    mockApiGet.mockImplementation((url: unknown) =>
      url === '/users/me/targets'
        ? Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', { headers: {} } as never))
        : ok({ user: PROFILE }),
    );
    const utils = await renderScreen();
    expect(utils.getByTestId('targets-mode-error')).toBeTruthy();
    expect(utils.queryByTestId('targets-mode-selector')).toBeNull();
    expect(utils.UNSAFE_getAllByType(TextInput)).toHaveLength(4);
  });
});

// ─── CP-R1 (ajuste 2) — Metas de hoje ─────────────────────────────────────────

describe('CP-R1 — Metas: "Metas de hoje"', () => {
  const tileValue = (utils: Utils, key: string) => String(utils.getByTestId(`targets-today-${key}`).props.accessibilityLabel);

  it('modo app: os campos continuam editáveis em grade, sem quadros só leitura', async () => {
    const utils = await renderScreen();
    expect(utils.queryByTestId('targets-today')).toBeNull();
    expect(utils.getByText('targets.today.title')).toBeTruthy();
    expect(utils.UNSAFE_getAllByType(TextInput)).toHaveLength(4);
  });

  it('modo dieta: 4 quadros só leitura com a meta de hoje da base escolhida; trocar a base troca os valores', async () => {
    currentState = makeState({ previews: { app: resolved(2000), manual: null, diet: DIET } });
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    // Só o padrão (todos os dias): sem tipo no título.
    expect(within(utils.getByTestId('targets-today')).getByText('targets.today.title')).toBeTruthy();
    expect(within(utils.getByTestId('targets-today')).getByText('targets.today.fromToday')).toBeTruthy();
    expect(tileValue(utils, 'calories')).toMatch(/1\.?800/);
    expect(tileValue(utils, 'protein')).toMatch(/"value":"150"/);
    fireEvent.press(utils.getByTestId('targets-diet-basis-calculated'));
    expect(tileValue(utils, 'calories')).toMatch(/1\.?950/);
    // Só a água continua campo (os quadros são texto).
    expect(utils.UNSAFE_getAllByType(TextInput)).toHaveLength(1);
  });

  it('modo dieta, Pro em dia de treino: título "Metas de hoje · Treino"', async () => {
    currentState = makeState({ isPro: true, previews: { app: resolved(2000), manual: null, diet: { ...DIET, todayDayTypeId: 'train' } } });
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-diet'));
    expect(within(utils.getByTestId('targets-today')).getByText('targets.today.titleDayType:{"dayType":"Treino"}')).toBeTruthy();
  });

  it('modo manual: os quadros acompanham o que a pessoa digita (kcal calculado pelos macros)', async () => {
    const utils = await renderScreen();
    fireEvent.press(utils.getByTestId('targets-mode-manual'));
    fireEvent.changeText(utils.getByTestId('targets-manual-protein'), '150');
    fireEvent.changeText(utils.getByTestId('targets-manual-carbs'), '200');
    fireEvent.changeText(utils.getByTestId('targets-manual-fat'), '60');
    expect(tileValue(utils, 'calories')).toMatch(/1\.?940/);
    expect(tileValue(utils, 'fat')).toMatch(/"value":"60"/);
  });
});
