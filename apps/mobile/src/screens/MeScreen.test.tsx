// Me (CP-1.1.1b): o card de configurações perdeu as linhas de proteína,
// carboidratos, calorias e hidratação, ganhou a linha "Minhas metas" (resumo +
// navegação para a tela nova) e o cálculo dos badges recebe a posse do BLENDi.
//
// O MeScreen é grande e puxa muita coisa nativa (câmera, arquivos, compra,
// MMKV...). Aqui só os pontos que importam ao teste são reais: o card de
// configurações (SettingRow), o React Query e a tradução em inglês de verdade
// (en.json) — o resto é mockado.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ActionSheetIOS, Alert, Platform, type AlertButton } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentProps } from 'react';

import en from '../locales/en.json';
import ptBR from '../locales/pt-BR.json';

type Json = { [key: string]: Json | string };

// Tradução real do en.json (com {{interpolação}}): os textos da tela aparecem
// como o usuário os vê, e uma chave inexistente aparece como a própria chave.
jest.mock('../hooks/useAppTranslation', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const enJson: Json = require('../locales/en.json');
  const t = (key: string, options?: Record<string, unknown>): string => {
    const value = key.split('.').reduce<Json | string | undefined>(
      (node, part) => (typeof node === 'object' ? node[part] : undefined),
      enJson,
    );
    if (typeof value !== 'string') {
      return key;
    }
    return value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
      const replacement = options?.[name];
      return typeof replacement === 'string' || typeof replacement === 'number' ? String(replacement) : '';
    });
  };
  return { useAppTranslation: () => ({ t, locale: 'en', changeLocale: jest.fn() }) };
});

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('../components/profile/ProfilePhoto', () => ({
  ProfilePhoto: () => null,
  cacheProfilePhoto: jest.fn(),
  clearProfilePhotoCache: jest.fn(),
}));
jest.mock('../components/shareCards/WeeklyShareCard', () => ({ WeeklyShareCard: () => null }));
jest.mock('../utils/shareCard.utils', () => ({ generateAndShare: jest.fn() }));
const mockShowToast = jest.fn<void, unknown[]>();
jest.mock('../utils/toast.utils', () => ({ showToast: (...args: unknown[]) => mockShowToast(...args) }));
const mockSendSourceMapTestError = jest.fn<boolean, []>();
jest.mock('../services/analytics.service', () => ({
  ...jest.requireActual<Record<string, unknown>>('../services/analytics.service'),
  sendSourceMapTestError: () => mockSendSourceMapTestError(),
}));
jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ delete: jest.fn(), getString: jest.fn(), set: jest.fn() }),
}));
// CP-C3b: foto de perfil — câmera pede permissão de câmera; galeria usa o
// seletor do sistema, sem pedir permissão de galeria.
const mockRequestCameraPermissions = jest.fn<Promise<{ granted: boolean }>, []>();
const mockRequestMediaLibraryPermissions = jest.fn<Promise<{ granted: boolean }>, []>();
const mockLaunchCamera = jest.fn<Promise<unknown>, [unknown]>();
const mockLaunchImageLibrary = jest.fn<Promise<unknown>, [unknown]>();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockRequestCameraPermissions(),
  requestMediaLibraryPermissionsAsync: () => mockRequestMediaLibraryPermissions(),
  launchCameraAsync: (options: unknown) => mockLaunchCamera(options),
  launchImageLibraryAsync: (options: unknown) => mockLaunchImageLibrary(options),
}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, manipulateAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ EncodingType: { Base64: 'base64' } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));

jest.mock('../hooks/usePulseProPurchase', () => ({
  usePulseProPurchase: () => ({
    availablePlans: [],
    isBusy: false,
    loadPurchasePlans: jest.fn().mockResolvedValue(undefined),
    restoreProAccess: jest.fn(),
  }),
}));

jest.mock('../hooks/useNotificationPreferences', () => ({
  useNotificationPreferences: () => ({
    preferences: { dailyPulse: true, streakReminder: true, supplementReminder: true, hydrationReminder: true },
    dailyPulseTime: { hour: 8, minute: 0 },
    togglePreference: jest.fn(),
    updateDailyPulseTime: jest.fn(),
  }),
}));

// CP-D1: modo do tema mutável por teste (padrão 'dark', como antes).
let mockThemeMode = 'dark';
const mockSetThemeMode = jest.fn();
jest.mock('../store/theme.store', () => ({
  useThemeStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ mode: mockThemeMode, setMode: mockSetThemeMode }),
}));

const mockApiGet = jest.fn<Promise<unknown>, unknown[]>();
const mockApiPatch = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('../config/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    patch: (...args: unknown[]) => mockApiPatch(...args),
    delete: jest.fn(() => Promise.resolve()),
    post: jest.fn(),
  },
}));

const mockUpdateUserProfile = jest.fn();
jest.mock('../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      user: {
        id: 'user-1',
        name: 'Gabriel',
        email: 'gabriel@example.com',
        blendiModel: 'Lite',
        goal: 'Muscle',
        locale: 'en',
        unitSystem: 'metric',
        dailyProteinTarget: 120,
        dailyCalorieTarget: 1800,
        dailyCarbTarget: 150,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      logout: jest.fn(),
      deleteAccount: jest.fn(),
      updateUserProfile: mockUpdateUserProfile,
    }),
}));

// Espia calculateUserBadges sem trocar o cálculo real.
jest.mock('../utils/badges.utils', () => {
  const actual = jest.requireActual<typeof import('../utils/badges.utils')>('../utils/badges.utils');
  return { ...actual, calculateUserBadges: jest.fn(actual.calculateUserBadges) };
});

import { EditSettingSheet } from '../components/me/EditSettingSheet';
import { SettingRow } from '../components/me/SettingRow';
import { QUERY_KEYS } from '../config/cache.config';
import { calculateUserBadges } from '../utils/badges.utils';
import { MeScreen } from './MeScreen';
import { TutorialContext } from '../features/tutorial/tutorialContext';

type MeProps = ComponentProps<typeof MeScreen>;

const mockNavigate = jest.fn();
const navigation = {
  canGoBack: () => false,
  goBack: jest.fn(),
  getParent: () => ({ navigate: mockNavigate }),
};

const PROFILE = {
  id: 'user-1',
  name: 'Gabriel',
  email: 'gabriel@example.com',
  blendiModel: 'Lite',
  blendiOwnership: 'blendi',
  goal: 'Muscle',
  preferredLanguage: 'en',
  timezone: 'America/Sao_Paulo',
  unitSystem: 'metric',
  dailyProteinTarget: 150,
  dailyCarbTarget: 200,
  dailyCalorieTarget: 2100,
  dailyHydrationTarget: 3000,
  currentStreak: 2,
  longestStreak: 5,
  blendCount: 12,
  totalXP: 100,
  isPro: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  hasRealBodyProfile: true,
};

function renderMe(profile: Record<string, unknown> = PROFILE) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  queryClient.setQueryData(QUERY_KEYS.userProfile, { success: true, data: { user: profile } });

  const props = { navigation, route: { key: 'me', name: 'Me' } } as unknown as MeProps;
  return render(
    <QueryClientProvider client={queryClient}>
      <MeScreen {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockThemeMode = 'dark';
  mockSetThemeMode.mockReset();
  mockApiGet.mockReset().mockResolvedValue({ data: { success: true, data: { user: PROFILE } } });
  mockApiPatch.mockReset();
  mockUpdateUserProfile.mockReset();
  (calculateUserBadges as jest.Mock).mockClear();
});

describe('MeScreen — card de configurações', () => {
  it('as 4 linhas de metas saíram: proteína, carboidratos, calorias e hidratação', () => {
    const { queryByText } = renderMe();

    expect(queryByText(en.profile.fields.model)).toBeTruthy(); // sanidade: o card está renderizado
    expect(queryByText('Protein target')).toBeNull();
    expect(queryByText('Carbs target')).toBeNull();
    expect(queryByText('Calorie target')).toBeNull();
    expect(queryByText(en.track.hydration)).toBeNull();
    // Nem como valor solto das linhas antigas (hidratação do perfil: 3000 ml).
    expect(queryByText('3000 ml')).toBeNull();
    expect(queryByText('3,000 ml')).toBeNull();
    // Nem como chave de tradução crua (as chaves antigas saíram do en.json).
    expect(queryByText(/protein_target|settingCarbs|calories_target|track\.hydration/)).toBeNull();
  });

  // CP-B6: + "Alergias", logo depois de "Minhas metas" (antes eram 6 linhas).
  // Teste no build EAS (25-26/11): + "Nome" no topo (antes eram 7 linhas).
  // CP-C2: + "Ver tutorial de novo" no fim (antes eram 8 linhas).
  // CP-R2 (visual): as mesmas 10 linhas, agora nas seções do mockup:
  // NUTRIÇÃO (metas, alergias, modelo, objetivo), APP (tema, idioma, unidade)
  // e CONTA (nome, tutoriais, privacidade). O Plano do Pro usa a linha do kit.
  it('são exatamente 10 linhas de ajuste, na ordem das seções NUTRIÇÃO, APP e CONTA', () => {
    const { UNSAFE_getAllByType, getByText } = renderMe();
    const labels = UNSAFE_getAllByType(SettingRow).map((row) => (row.props as { label: string }).label);

    expect(labels).toEqual([
      en.nutritionGoals.rowLabel,
      en.allergies.profile.rowLabel,
      en.profile.fields.model,
      en.profile.fields.goal,
      en.me.theme.label,
      en.profile.language.label,
      en.profile.unitSystem,
      en.me.name.rowLabel,
      en.tutorial.replayRow,
      en.consent.privacy.rowLabel,
    ]);
    // O valor de hidratação (3000 ml) não aparece em lugar nenhum do Me.
    expect(() => getByText(/3[.,]?000/)).toThrow();
  });

  it('CP-N3.5: a linha Tutoriais abre a página Tutoriais (não apaga o progresso)', () => {
    const replay = jest.fn();
    mockNavigate.mockClear();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    queryClient.setQueryData(QUERY_KEYS.userProfile, { success: true, data: { user: PROFILE } });
    const props = { navigation, route: { key: 'me', name: 'Me' } } as unknown as MeProps;
    const { getByText } = render(
      <QueryClientProvider client={queryClient}>
        <TutorialContext.Provider value={{ replay, startTopic: () => false, topics: [], fullTourSteps: 0, isRunning: false }}>
          <MeScreen {...props} />
        </TutorialContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.press(getByText(en.tutorial.replayRow));
    expect(mockNavigate).toHaveBeenCalledWith('Tutorials');
    expect(replay).not.toHaveBeenCalled();
  });

  it('modelo, goal, unidade, idioma e tema continuam no card', () => {
    const { getByText } = renderMe();

    for (const label of [
      en.profile.fields.model,
      en.profile.fields.goal,
      en.profile.unitSystem,
      en.profile.language.label,
      en.me.theme.label,
    ]) {
      expect(getByText(label)).toBeTruthy();
    }
  });

  it('a nova linha "Minhas metas" mostra proteína e calorias atuais do perfil', () => {
    const { getByText } = renderMe();

    expect(getByText('My goals')).toBeTruthy();
    expect(getByText('150g · 2,100 kcal')).toBeTruthy();
  });

  it('valores extremos do shared cabem no resumo sem quebrar (800g · 15,000 kcal)', () => {
    const { getByText } = renderMe({ ...PROFILE, dailyProteinTarget: 800, dailyCalorieTarget: 15000 });

    expect(getByText('800g · 15,000 kcal')).toBeTruthy();
  });

  it('zero é valor legítimo no resumo (proteína 0 não cai no fallback)', () => {
    const { getByText } = renderMe({ ...PROFILE, dailyProteinTarget: 0 });

    expect(getByText('0g · 2,100 kcal')).toBeTruthy();
  });

  it('perfil sem as metas cai no usuário local (120g · 1,800 kcal), nunca em "undefined"/"NaN"', () => {
    const withoutTargets: Partial<typeof PROFILE> = { ...PROFILE };
    delete withoutTargets.dailyProteinTarget;
    delete withoutTargets.dailyCalorieTarget;
    const { getByText, queryByText } = renderMe(withoutTargets);

    expect(getByText('120g · 1,800 kcal')).toBeTruthy();
    expect(queryByText(/undefined|NaN|null/)).toBeNull();
  });

  it('tocar em "Minhas metas" abre a tela nova no root stack', () => {
    const { getByText } = renderMe();

    fireEvent.press(getByText('My goals'));

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('NutritionGoals');
  });

  // CP-R2 (visual): "Minhas metas" abre a NUTRIÇÃO, antes do Objetivo, e a
  // seção vem antes das Unidades (APP).
  it('a linha abre a NUTRIÇÃO: antes do goal, e a seção antes da unidade', () => {
    const { toJSON } = renderMe();
    const tree = JSON.stringify(toJSON());
    const positions = ['My goals', en.profile.fields.goal, en.profile.unitSystem].map((text) => tree.indexOf(text));

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions[0]).toBeLessThan(positions[1] ?? -1);
    expect(positions[1]).toBeLessThan(positions[2] ?? -1);
  });
});

describe('MeScreen — badges de modelo', () => {
  it('o perfil usado no cálculo dos badges recebe a posse do BLENDi', () => {
    renderMe({ ...PROFILE, blendiModel: 'Lite', blendiOwnership: 'none' });

    expect(calculateUserBadges).toHaveBeenCalledWith(
      expect.objectContaining({ blendiModel: 'Lite', blendiOwnership: 'none' }),
    );
  });

  it('conta antiga (sem o campo de posse) é calculada como "blendi"', () => {
    const legacyProfile: Partial<typeof PROFILE> = { ...PROFILE };
    delete legacyProfile.blendiOwnership;
    renderMe(legacyProfile);

    expect(calculateUserBadges).toHaveBeenCalledWith(
      expect.objectContaining({ blendiModel: 'Lite', blendiOwnership: 'blendi' }),
    );
  });
});

describe('MeScreen — troca de objetivo (CP-1.1.9)', () => {
  async function switchGoalTo(title: string) {
    const utils = renderMe();
    fireEvent.press(utils.getByText(en.profile.fields.goal));
    fireEvent.press(await utils.findByText(title));
    // "Salvar" aparece no subtítulo e no botão do sheet: o botão é o último.
    const confirmButtons = utils.getAllByRole('button', { name: en.me.edit.confirm });
    fireEvent.press(confirmButtons[confirmButtons.length - 1]);
    return utils;
  }

  it('o sheet de objetivo lista as 5 opções', async () => {
    const utils = renderMe();
    fireEvent.press(utils.getByText(en.profile.fields.goal));

    for (const title of ['Muscle', 'Wellness', 'Energy', 'Recovery', 'Weight Loss']) {
      expect(await utils.findAllByText(title)).not.toHaveLength(0);
    }
  });

  it('CP-N2.2: trocar o objetivo invalida também as metas do dia (Home e Diário)', async () => {
    mockApiPatch.mockResolvedValueOnce({ data: { success: true, data: { user: { goal: 'Energy' } } } });
    const invalidateSpy = jest.spyOn(QueryClient.prototype, 'invalidateQueries');

    await switchGoalTo('Energy');

    await waitFor(() => expect(mockUpdateUserProfile).toHaveBeenCalled());
    const keys = invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(expect.arrayContaining([['userProfile'], ['nutritionDay'], ['nutritionHistory']]));
    invalidateSpy.mockRestore();
  });

  it('manda só o goal; o backend devolve lose e as metas com déficit, que vão para o usuário local', async () => {
    mockApiPatch.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: { goal: 'WeightLoss', weightGoal: 'lose', dailyProteinTarget: 160, dailyCalorieTarget: 1600, dailyCarbTarget: 150, dailyFatTarget: 53 },
        },
      },
    });

    await switchGoalTo('Weight Loss');

    await waitFor(() => expect(mockUpdateUserProfile).toHaveBeenCalled());
    expect(mockApiPatch).toHaveBeenCalledWith('/users/me', { goal: 'WeightLoss' });
    expect(mockUpdateUserProfile).toHaveBeenCalledWith({
      goal: 'WeightLoss',
      dailyProteinTarget: 160,
      dailyCalorieTarget: 1600,
      dailyCarbTarget: 150,
      dailyFatTarget: 53,
    });
  });

  it('trocar para outro goal também leva ao usuário local as metas recalculadas (proteína do goal novo)', async () => {
    mockApiPatch.mockResolvedValueOnce({
      data: { success: true, data: { user: { goal: 'Energy', dailyProteinTarget: 135, dailyCalorieTarget: 2100, dailyCarbTarget: 200 } } },
    });

    await switchGoalTo('Energy');

    await waitFor(() => expect(mockUpdateUserProfile).toHaveBeenCalled());
    expect(mockApiPatch).toHaveBeenCalledWith('/users/me', { goal: 'Energy' });
    // dailyFatTarget não veio na resposta: não é aplicado (nada de undefined).
    expect(mockUpdateUserProfile).toHaveBeenCalledWith({
      goal: 'Energy',
      dailyProteinTarget: 135,
      dailyCalorieTarget: 2100,
      dailyCarbTarget: 200,
    });
  });

  it('resposta sem metas: atualiza só o goal', async () => {
    mockApiPatch.mockResolvedValueOnce(undefined);

    await switchGoalTo('Recovery');

    await waitFor(() => expect(mockUpdateUserProfile).toHaveBeenCalled());
    expect(mockUpdateUserProfile).toHaveBeenCalledWith({ goal: 'Recovery' });
  });
});

describe('MeScreen — foto de perfil sem permissão de galeria (CP-C3b)', () => {
  const PICKER_OPTIONS = { mediaTypes: ['images'], quality: 1, allowsEditing: false };

  beforeEach(() => {
    mockShowToast.mockReset();
    mockRequestCameraPermissions.mockReset().mockResolvedValue({ granted: true });
    mockRequestMediaLibraryPermissions.mockReset().mockResolvedValue({ granted: true });
    // Cancelado: o teste para antes do upload (que tem seus próprios mocks).
    mockLaunchCamera.mockReset().mockResolvedValue({ canceled: true, assets: null });
    mockLaunchImageLibrary.mockReset().mockResolvedValue({ canceled: true, assets: null });
  });

  // jest-expo roda como iOS: a folha de ações é o ActionSheetIOS.
  function chooseOnIos(buttonIndex: number) {
    let callback: ((index: number) => void) | undefined;
    const spy = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((_options, cb) => {
      callback = cb;
    });
    const { getByLabelText } = renderMe();
    fireEvent.press(getByLabelText(en.me.profilePhotoTitle));
    spy.mockRestore();
    expect(callback).toBeDefined();
    callback?.(buttonIndex);
  }

  it('galeria: abre o seletor do sistema direto, sem pedir permissão de galeria', async () => {
    chooseOnIos(1);
    await waitFor(() => expect(mockLaunchImageLibrary).toHaveBeenCalledTimes(1));
    expect(mockLaunchImageLibrary).toHaveBeenCalledWith(PICKER_OPTIONS);
    expect(mockRequestMediaLibraryPermissions).not.toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('câmera: continua pedindo a permissão de câmera antes de abrir', async () => {
    chooseOnIos(0);
    await waitFor(() => expect(mockLaunchCamera).toHaveBeenCalledTimes(1));
    expect(mockRequestCameraPermissions).toHaveBeenCalledTimes(1);
    expect(mockRequestCameraPermissions.mock.invocationCallOrder[0]).toBeLessThan(
      mockLaunchCamera.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockLaunchCamera).toHaveBeenCalledWith(PICKER_OPTIONS);
    expect(mockRequestMediaLibraryPermissions).not.toHaveBeenCalled();
  });

  it('câmera negada: aviso de hoje e a câmera não abre', async () => {
    mockRequestCameraPermissions.mockResolvedValueOnce({ granted: false });
    chooseOnIos(0);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(en.me.cameraPermissionDenied));
    expect(mockLaunchCamera).not.toHaveBeenCalled();
  });

  it('seletor ou câmera que falham ao abrir viram aviso de erro (sem promessa solta)', async () => {
    mockLaunchImageLibrary.mockRejectedValueOnce(new Error('picker/unavailable'));
    chooseOnIos(1);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(en.me.photoError));

    mockShowToast.mockReset();
    mockLaunchCamera.mockRejectedValueOnce(new Error('camera/unavailable'));
    chooseOnIos(0);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(en.me.photoError));
  });

  it('Android (Alert): galeria também sem pedir permissão de galeria', async () => {
    const platformOS = jest.replaceProperty(Platform, 'OS', 'android');
    let buttons: AlertButton[] = [];
    const spy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, alertButtons) => {
      buttons = alertButtons ?? [];
    });
    try {
      const { getByLabelText } = renderMe();
      fireEvent.press(getByLabelText(en.me.profilePhotoTitle));
      buttons.find((button) => button.text === en.me.chooseFromGallery)?.onPress?.();
      await waitFor(() => expect(mockLaunchImageLibrary).toHaveBeenCalledWith(PICKER_OPTIONS));
      expect(mockRequestMediaLibraryPermissions).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      platformOS.restore();
    }
  });
});

describe('CP-D1 — Me → Tema com Automático', () => {
  it.each([
    ['system', en.me.theme.system],
    ['light', en.me.theme.light],
    ['dark', en.me.theme.dark],
  ] as const)('a linha Tema mostra o modo salvo (%s → %s)', (mode, label) => {
    mockThemeMode = mode;
    const { getByText } = renderMe();
    expect(getByText(label)).toBeTruthy();
  });

  it('a linha Tema abre o sheet de tema com o modo salvo selecionado', () => {
    mockThemeMode = 'system';
    const { getByText, getAllByText, UNSAFE_getByType } = renderMe();
    fireEvent.press(getByText(en.me.theme.label));

    const sheet = UNSAFE_getByType(EditSettingSheet);
    expect(sheet.props as { type: string; currentValue: string }).toMatchObject({ type: 'theme', currentValue: 'system' });
    // linha + opção do sheet; Claro/Escuro só no sheet
    expect(getAllByText(en.me.theme.system)).toHaveLength(2);
    expect(getAllByText(en.me.theme.light)).toHaveLength(1);
    expect(getAllByText(en.me.theme.dark)).toHaveLength(1);
  });

  it('escolher Automático e confirmar grava "system" no store (sem chamar a API)', () => {
    const { getByText, getByRole } = renderMe();
    fireEvent.press(getByText(en.me.theme.label));
    fireEvent.press(getByText(en.me.theme.system));
    fireEvent.press(getByRole('button', { name: en.me.edit.confirm }));

    expect(mockSetThemeMode).toHaveBeenCalledWith('system');
    expect(mockApiPatch).not.toHaveBeenCalled();
  });

  it('en e pt-BR têm os 3 rótulos', () => {
    expect([en.me.theme.system, en.me.theme.light, en.me.theme.dark]).toEqual(['Automatic', 'Light', 'Dark']);
    expect([ptBR.me.theme.system, ptBR.me.theme.light, ptBR.me.theme.dark]).toEqual(['Automático', 'Claro', 'Escuro']);
  });
});

// CP-N1.6 — gatilho escondido do erro de teste dos source maps.
describe('MeScreen — erro de teste dos source maps', () => {
  const originalAppEnv = process.env.EXPO_PUBLIC_APP_ENV as string | undefined;

  afterEach(() => {
    if (originalAppEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = originalAppEnv;
    mockSendSourceMapTestError.mockReset();
    mockShowToast.mockReset();
    jest.restoreAllMocks();
  });

  it.each([
    ['production', 'production'],
    ['sem a variável', undefined],
  ])('não existe com EXPO_PUBLIC_APP_ENV %s', (_label, appEnv) => {
    if (appEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = appEnv;
    const alertSpy = jest.spyOn(Alert, 'alert');

    const { getByTestId } = renderMe();
    const version = getByTestId('me-version-text');

    expect(version.props.onLongPress).toBeUndefined();
    fireEvent(version, 'longPress');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockSendSourceMapTestError).not.toHaveBeenCalled();
  });

  it.each(['preview', 'development'])('em %s, segurar a versão pede confirmação e envia o erro de teste', appEnv => {
    process.env.EXPO_PUBLIC_APP_ENV = appEnv;
    mockSendSourceMapTestError.mockReturnValue(true);
    let buttons: AlertButton[] = [];
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, alertButtons) => {
      buttons = alertButtons ?? [];
    });

    const { getByTestId } = renderMe();
    fireEvent(getByTestId('me-version-text'), 'longPress');

    expect(Alert.alert).toHaveBeenCalledWith(en.me.sourceMapTest.title, en.me.sourceMapTest.message, expect.any(Array));
    expect(mockSendSourceMapTestError).not.toHaveBeenCalled(); // só depois de confirmar

    buttons.find(button => button.text === en.me.sourceMapTest.confirm)?.onPress?.();
    expect(mockSendSourceMapTestError).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith(en.me.sourceMapTest.sent);
  });

  it('sem PostHog configurado, avisa que nada foi enviado', () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'preview';
    mockSendSourceMapTestError.mockReturnValue(false);
    let buttons: AlertButton[] = [];
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, alertButtons) => {
      buttons = alertButtons ?? [];
    });

    const { getByTestId } = renderMe();
    fireEvent(getByTestId('me-version-text'), 'longPress');
    buttons.find(button => button.text === en.me.sourceMapTest.confirm)?.onPress?.();

    expect(mockShowToast).toHaveBeenCalledWith(en.me.sourceMapTest.notConfigured);
  });

  it('en e pt-BR têm os textos', () => {
    expect(en.me.sourceMapTest.confirm).toBe('Send test error');
    expect(ptBR.me.sourceMapTest.confirm).toBe('Gerar erro de teste');
    expect(ptBR.me.sourceMapTest.sent).toBe('Erro de teste enviado');
  });
});
