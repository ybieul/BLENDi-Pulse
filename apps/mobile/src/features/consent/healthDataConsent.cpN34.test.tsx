// CP-N3.4 (decisão 8; C10) — Consentimento de dados de saúde fora do
// onboarding: o ramo próprio do RootNavigator (tela única antes da Home, só
// com rede, fora do AppFlow), a tela Perfil → Privacidade (aceitar/recusar
// com confirmação) e o serviço (POST com a versão do shared, perfil em
// memória atualizado).
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
jest.mock('../../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../utils/toast.utils', () => ({ showToast: jest.fn() }));
jest.mock('../../services/purchase.service', () => ({
  identifyPurchasesUser: jest.fn(() => Promise.resolve()),
  logoutPurchasesUser: jest.fn(() => Promise.resolve()),
}));
const mockTrackEvent = jest.fn();
jest.mock('../../services/analytics.service', () => ({
  identifyAnalyticsUser: jest.fn(),
  resetAnalyticsUser: jest.fn(),
  trackEvent: (...args: unknown[]) => { mockTrackEvent(...args); },
}));
jest.mock('../../services/errorReporting', () => ({ reportAppError: jest.fn() }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
  AFTER_FIRST_UNLOCK: 0,
}));
jest.mock('../../config/storage', () => ({
  createAppStorage: () => {
    const map = new Map<string, string>();
    return {
      getString: (key: string) => map.get(key),
      set: (key: string, value: unknown) => { map.set(key, String(value)); },
      delete: (key: string) => { map.delete(key); },
    };
  },
}));
const mockPost = jest.fn<Promise<unknown>, unknown[]>();
const mockGet = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('../../config/api', () => ({
  api: {
    post: (...args: unknown[]) => mockPost(...args),
    get: (...args: unknown[]) => mockGet(...args),
    patch: jest.fn(() => Promise.resolve({ data: {} })),
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
  },
}));
const mockInvalidate = jest.fn(() => Promise.resolve());
jest.mock('../../config/queryClient', () => ({
  queryClient: { invalidateQueries: () => mockInvalidate(), cancelQueries: jest.fn(), clear: jest.fn(), getQueryData: jest.fn(), setQueryData: jest.fn() },
  queryPersister: { removeClient: jest.fn() },
}));
// O RootNavigator real com o native-stack trocado por uma lista dos nomes
// das telas registradas (o ramo escolhido é o que interessa).
jest.mock('@react-navigation/native-stack', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { Text } = require('react-native');
  return {
    createNativeStackNavigator: () => ({
      Navigator: ({ children }: { children: unknown }) => children,
      Screen: ({ name }: { name: string }) => <Text>{`screen:${name}`}</Text>,
    }),
  };
});
// CP-N3.5: o TutorialProvider envolve o stack raiz. Aqui ele só mostra se
// está ligado (o motor de verdade tem os próprios testes).
jest.mock('../tutorial/TutorialProvider', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { Text } = require('react-native');
  return {
    TutorialProvider: ({ active, children }: { active: boolean; children: unknown }) => (
      <>
        <Text>{`tutorial:${String(active)}`}</Text>
        {children}
      </>
    ),
  };
});
jest.mock('../tutorial/TutorialsScreen', () => ({ TutorialsScreen: () => null }));
jest.mock('../../navigation/AppNavigator', () => ({ AppNavigator: () => null }));
jest.mock('../../navigation/AuthNavigator', () => ({ AuthNavigator: () => null }));
jest.mock('../../navigation/OnboardingNavigator', () => ({ OnboardingNavigator: () => null }));
jest.mock('../../screens/CompleteProfileScreen', () => ({ CompleteProfileScreen: () => null }));
jest.mock('../../screens/NutritionGoalsScreen', () => ({ NutritionGoalsScreen: () => null }));
jest.mock('../../screens/AllergiesScreen', () => ({ AllergiesScreen: () => null }));
jest.mock('../../screens/ProfileNameScreen', () => ({ ProfileNameScreen: () => null }));
jest.mock('../../screens/UpgradeScreen', () => ({ UpgradeScreen: () => null }));
jest.mock('../../screens/WeeklyReportScreen', () => ({ WeeklyReportScreen: () => null }));

import { HEALTH_DATA_CONSENT_VERSION } from '@blendi/shared';
import { RootNavigator } from '../../navigation/RootNavigator';
import type { AuthUser } from '../../services/auth.service';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import { HealthDataConsentGateScreen } from './HealthDataConsentGateScreen';
import { HealthDataPrivacyScreen } from './HealthDataPrivacyScreen';
import { HEALTH_DATA_CONSENT_ROUTE, submitHealthDataConsent } from './healthDataConsent.service';

const USER = { id: 'user-A', name: 'Ana', timezone: 'America/Sao_Paulo', totalXP: 0 } as unknown as AuthUser;

function consentResponse(status: 'granted' | 'declined') {
  return {
    data: {
      success: true,
      data: {
        healthDataConsent: { status, version: HEALTH_DATA_CONSENT_VERSION, at: '2026-12-17T12:00:00.000Z', changedAt: null, previousStatus: null },
        cleared: status === 'declined' ? ['weight', 'height'] : [],
      },
    },
  };
}

function signIn(
  user: Partial<AuthUser>,
  { online = true, token = 'access', networkKnown = true }: { online?: boolean; token?: string | null; networkKnown?: boolean } = {}
) {
  act(() => {
    useAuthStore.setState({
      user: { ...USER, ...user },
      accessToken: token,
      isAuthenticated: true,
      isNewUser: false,
      isRestoringSession: false,
      isSessionPending: token === null,
    });
    useNetworkStore.setState({ isConnected: online, isInternetReachable: online, isNetworkKnown: networkKnown });
  });
}

function setOnline(online: boolean) {
  act(() => {
    useNetworkStore.setState({ isConnected: online, isInternetReachable: online, isNetworkKnown: true });
  });
}

beforeEach(() => {
  mockPost.mockReset();
  mockGet.mockReset().mockRejectedValue(new Error('sem perfil'));
  mockInvalidate.mockClear();
  mockTrackEvent.mockReset();
});

describe('RootNavigator — tela única de consentimento (ramo próprio, C10)', () => {
  it('conta com healthDataConsentRequired e rede: só o ramo do consentimento (sem AppFlow para notificação abrir)', () => {
    signIn({ healthDataConsentRequired: true });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:HealthDataConsentGate')).toBeTruthy();
    expect(queryByText('screen:AppFlow')).toBeNull();
    expect(queryByText('screen:HealthDataPrivacy')).toBeNull();
  });

  it('sem rede: não mostra — o app abre normalmente (nunca prende)', () => {
    signIn({ healthDataConsentRequired: true }, { online: false });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });

  it('sessão pendente (sem token): não mostra', () => {
    signIn({ healthDataConsentRequired: true }, { token: null });
    const { queryByText } = render(<RootNavigator />);
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });

  it('já respondeu (ou API sem o campo): AppFlow com a Privacidade registrada', () => {
    signIn({ healthDataConsentRequired: false });
    const { getByText } = render(<RootNavigator />);
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(getByText('screen:HealthDataPrivacy')).toBeTruthy();
  });

  it('rede ainda não confirmada (NetInfo não respondeu): app, sem piscar a tela', () => {
    signIn({ healthDataConsentRequired: true }, { networkKnown: false });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });

  it('abriu offline e a rede voltou com o AppFlow montado: continua no app (tela na próxima abertura)', () => {
    signIn({ healthDataConsentRequired: true }, { online: false });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:AppFlow')).toBeTruthy();

    setOnline(true);
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });

  it('decidiu pela tela e a rede caiu: a tela fica (não troca de ramo); respondeu → app', () => {
    signIn({ healthDataConsentRequired: true });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:HealthDataConsentGate')).toBeTruthy();

    setOnline(false);
    expect(getByText('screen:HealthDataConsentGate')).toBeTruthy();
    expect(queryByText('screen:AppFlow')).toBeNull();

    act(() => {
      const current = useAuthStore.getState().user;
      useAuthStore.setState({ user: current ? { ...current, healthDataConsentRequired: false } : null });
    });
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });

  it('ficou online durante o splash (AppFlow ainda não montado): a decisão sai com a rede confirmada', () => {
    signIn({ healthDataConsentRequired: true }, { online: false });
    act(() => { useAuthStore.setState({ isRestoringSession: true }); });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(queryByText('screen:AppFlow')).toBeNull();

    setOnline(true);
    act(() => { useAuthStore.setState({ isRestoringSession: false }); });
    expect(getByText('screen:HealthDataConsentGate')).toBeTruthy();
  });

  it('onboarding aberto tem prioridade (o consentimento é um passo dele)', () => {
    signIn({ healthDataConsentRequired: true });
    act(() => { useAuthStore.setState({ isNewUser: true }); });
    const { getByText, queryByText } = render(<RootNavigator />);
    expect(getByText('screen:OnboardingFlow')).toBeTruthy();
    expect(queryByText('screen:HealthDataConsentGate')).toBeNull();
  });
});

// CP-N3.5 — a página Tutoriais é rota da raiz: o TutorialProvider envolve o
// stack raiz inteiro (antes ficava só no AppFlow e a página lia o contexto
// vazio: "Carregando" para sempre). O motor só liga no ramo do app.
describe('RootNavigator — tutorial em volta do stack raiz (CP-N3.5)', () => {
  it('ramo do app: tutorial ligado e a rota Tutorials dentro dele', () => {
    signIn({ healthDataConsentRequired: false });
    const { getByText } = render(<RootNavigator />);
    expect(getByText('tutorial:true')).toBeTruthy();
    expect(getByText('screen:AppFlow')).toBeTruthy();
    expect(getByText('screen:Tutorials')).toBeTruthy();
  });

  it('tela de consentimento: tutorial desligado', () => {
    signIn({ healthDataConsentRequired: true });
    const { getByText } = render(<RootNavigator />);
    expect(getByText('screen:HealthDataConsentGate')).toBeTruthy();
    expect(getByText('tutorial:false')).toBeTruthy();
  });

  it('onboarding: tutorial desligado', () => {
    signIn({});
    act(() => { useAuthStore.setState({ isNewUser: true }); });
    const { getByText } = render(<RootNavigator />);
    expect(getByText('tutorial:false')).toBeTruthy();
  });

  it('sem login: tutorial desligado', () => {
    act(() => {
      useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: false, isNewUser: false, isRestoringSession: false });
    });
    const { getByText } = render(<RootNavigator />);
    expect(getByText('screen:AuthFlow')).toBeTruthy();
    expect(getByText('tutorial:false')).toBeTruthy();
  });
});

describe('HealthDataConsentGateScreen', () => {
  it('Aceitar: POST com a versão do shared; o perfil perde o "required" e o ramo sai', async () => {
    signIn({ healthDataConsentRequired: true });
    mockPost.mockResolvedValue(consentResponse('granted'));
    const { getByTestId } = render(<HealthDataConsentGateScreen />);

    fireEvent.press(getByTestId('consent-gate-accept'));

    await waitFor(() => expect(useAuthStore.getState().user?.healthDataConsentRequired).toBe(false));
    expect(mockPost).toHaveBeenCalledWith(HEALTH_DATA_CONSENT_ROUTE, { status: 'granted', version: HEALTH_DATA_CONSENT_VERSION });
    expect(useAuthStore.getState().user?.healthDataConsent?.status).toBe('granted');
  });

  it('"Não aceitar": um toque só abre a confirmação; "Cancelar" não manda nada; só a confirmação grava', async () => {
    signIn({ healthDataConsentRequired: true });
    mockPost.mockResolvedValue(consentResponse('declined'));
    mockGet.mockResolvedValue({ data: { data: { user: { ...USER, preferredLanguage: 'pt-BR', healthDataConsentRequired: false } } } });
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { getByTestId } = render(<HealthDataConsentGateScreen />);

    fireEvent.press(getByTestId('consent-gate-decline'));
    expect(mockPost).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('consent.gate.confirmDeclineTitle', 'consent.gate.confirmDeclineBody', expect.any(Array));

    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    const cancel = buttons.find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe('common.actions.cancel');
    act(() => { cancel?.onPress?.(); });
    expect(mockPost).not.toHaveBeenCalled();
    expect(useAuthStore.getState().user?.healthDataConsentRequired).toBe(true);

    const confirm = buttons.find((button) => button.style === 'destructive');
    expect(confirm?.text).toBe('consent.gate.confirmDeclineConfirm');
    act(() => { confirm?.onPress?.(); });

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith(HEALTH_DATA_CONSENT_ROUTE, { status: 'declined', version: HEALTH_DATA_CONSENT_VERSION }));
    expect(mockPost).toHaveBeenCalledTimes(1);
    // PostHog: uma vez, só o status, depois de gravar.
    expect(mockTrackEvent).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).toHaveBeenCalledWith('health_data_consent_answered', { status: 'declined' });
    alertSpy.mockRestore();
  });

  it('falha: mostra o erro e continua na tela', async () => {
    signIn({ healthDataConsentRequired: true });
    mockPost.mockRejectedValue(new Error('500'));
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { getByTestId, findByText } = render(<HealthDataConsentGateScreen />);

    fireEvent.press(getByTestId('consent-gate-decline'));
    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    act(() => { buttons.find((button) => button.style === 'destructive')?.onPress?.(); });

    expect(await findByText('consent.healthData.error')).toBeTruthy();
    expect(useAuthStore.getState().user?.healthDataConsentRequired).toBe(true);
    // Falhou ao gravar: nada vai ao PostHog (a pessoa ainda vai responder).
    expect(mockTrackEvent).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});

describe('HealthDataPrivacyScreen (Perfil → Privacidade)', () => {
  const navigation = { goBack: jest.fn() } as never;

  it('aceito: mostra o status e "Deixar de aceitar" pede confirmação antes de gravar', async () => {
    signIn({ healthDataConsent: { status: 'granted', version: 1, at: '2026-12-01T10:00:00.000Z', changedAt: null, previousStatus: null } });
    mockPost.mockResolvedValue(consentResponse('declined'));
    const alertSpy = jest.spyOn(Alert, 'alert');
    const { getByTestId, getByText } = render(<HealthDataPrivacyScreen navigation={navigation} route={{} as never} />);

    expect(getByText('consent.privacy.statusGranted')).toBeTruthy();
    fireEvent.press(getByTestId('privacy-decline'));
    expect(mockPost).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('consent.privacy.confirmDeclineTitle', 'consent.privacy.confirmDeclineBody', expect.any(Array));

    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    act(() => { buttons.find((button) => button.style === 'destructive')?.onPress?.(); });

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith(HEALTH_DATA_CONSENT_ROUTE, { status: 'declined', version: HEALTH_DATA_CONSENT_VERSION }));
    await waitFor(() => expect(useAuthStore.getState().user?.healthDataConsent?.status).toBe('declined'));
    expect(mockInvalidate).toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it('não aceito: "Aceitar" grava direto (sem confirmação)', async () => {
    signIn({ healthDataConsent: { status: 'declined', version: 1, at: '2026-12-01T10:00:00.000Z', changedAt: null, previousStatus: 'granted' } });
    mockPost.mockResolvedValue(consentResponse('granted'));
    const { getByTestId, queryByTestId } = render(<HealthDataPrivacyScreen navigation={navigation} route={{} as never} />);

    expect(queryByTestId('privacy-decline')).toBeNull();
    fireEvent.press(getByTestId('privacy-accept'));

    await waitFor(() => expect(useAuthStore.getState().user?.healthDataConsent?.status).toBe('granted'));
  });

  it('sem rede: não chama a API e explica', () => {
    signIn({ healthDataConsent: null }, { online: false });
    const { getByTestId, getByText } = render(<HealthDataPrivacyScreen navigation={navigation} route={{} as never} />);

    expect(getByText('consent.privacy.statusPending')).toBeTruthy();
    fireEvent.press(getByTestId('privacy-accept'));
    expect(mockPost).not.toHaveBeenCalled();
    expect(getByText('consent.healthData.needsInternet')).toBeTruthy();
  });
});

describe('submitHealthDataConsent', () => {
  it('recusa: relê o perfil (metas padrão do servidor) e invalida as queries', async () => {
    signIn({ healthDataConsentRequired: true, dailyCalorieTarget: 1800 });
    mockPost.mockResolvedValue(consentResponse('declined'));
    mockGet.mockResolvedValue({
      data: { data: { user: { ...USER, preferredLanguage: 'pt-BR', dailyCalorieTarget: 2000, healthDataConsentRequired: false } } },
    });

    const result = await submitHealthDataConsent('declined');

    expect(result.cleared).toEqual(['weight', 'height']);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user?.dailyCalorieTarget).toBe(2000);
    expect(useAuthStore.getState().user?.healthDataConsentRequired).toBe(false);
  });
});
