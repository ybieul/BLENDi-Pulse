// CP-R3 — Conta e consentimento no visual novo, nos dois temas: portão do
// consentimento, Privacidade dos dados de saúde, Tutoriais e Completar perfil.
// Fundo do tema, título como cabeçalho, "voltar" com nome para o leitor de
// tela e as ações principais presentes. Só desenho: o comportamento está nos
// testes de cada tela.
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import { darkColors, lightColors } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    locale: 'en',
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../store/auth.store', () => {
  const state = { user: { healthDataConsent: null }, updateUserProfile: jest.fn() };
  const useAuthStore = (selector: (s: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
jest.mock('../store/network.store', () => ({
  useNetworkStore: (selector: (s: Record<string, boolean>) => unknown) =>
    selector({ isConnected: true, isInternetReachable: true }),
}));
jest.mock('../features/consent/healthDataConsent.service', () => ({ submitHealthDataConsent: jest.fn() }));
jest.mock('../utils/toast.utils', () => ({ showToast: jest.fn() }));
jest.mock('../config/api', () => ({ api: { get: jest.fn(), patch: jest.fn() } }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: undefined, isLoading: false }),
  useQueryClient: () => ({}),
}));
jest.mock('../features/tutorial/tutorialContext', () => ({
  useTutorial: () => ({
    replay: jest.fn(),
    startTopic: jest.fn(),
    topics: [{ topic: 'home', steps: 3 }, { topic: 'diet', steps: 2 }],
    fullTourSteps: 5,
  }),
}));

import { HealthDataConsentGateScreen } from '../features/consent/HealthDataConsentGateScreen';
import { HealthDataPrivacyScreen } from '../features/consent/HealthDataPrivacyScreen';
import { TutorialsScreen } from '../features/tutorial/TutorialsScreen';
import { CompleteProfileScreen } from './CompleteProfileScreen';

const navigation = { goBack: jest.fn(), canGoBack: () => true, navigate: jest.fn() };
/** navigation + route de mentira, no tipo de props da tela. */
function screenProps<P>(): P {
  return { navigation, route: { key: 'k', name: 'x' } } as unknown as P;
}

function backgroundOf(testID: string): unknown {
  return StyleSheet.flatten((screen.getByTestId(testID).props as ComponentProps<typeof View>).style)?.backgroundColor;
}

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R3 — conta e consentimento (tema %s)', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('portão do consentimento: fundo do tema, título, aceitar e recusar', () => {
    render(<HealthDataConsentGateScreen />);
    expect(backgroundOf('health-data-consent-gate')).toBe(colors.background.primary);
    expect(screen.getByRole('header', { name: 'consent.healthData.title' })).toBeTruthy();
    expect(screen.getByTestId('consent-gate-accept')).toBeTruthy();
    expect(screen.getByTestId('consent-gate-decline')).toBeTruthy();
  });

  it('Privacidade: fundo do tema, voltar com nome, estado e as duas ações', () => {
    render(<HealthDataPrivacyScreen {...screenProps<ComponentProps<typeof HealthDataPrivacyScreen>>()} />);
    expect(backgroundOf('health-data-privacy-screen')).toBe(colors.background.primary);
    expect(screen.getByRole('button', { name: 'common.actions.back' })).toBeTruthy();
    expect(screen.getByTestId('privacy-consent-status')).toBeTruthy();
    expect(screen.getByTestId('privacy-accept')).toBeTruthy();
  });

  it('Tutoriais: fundo do tema, voltar com nome e um botão por item', () => {
    render(<TutorialsScreen {...screenProps<ComponentProps<typeof TutorialsScreen>>()} />);
    expect(backgroundOf('tutorials-screen')).toBe(colors.background.primary);
    expect(screen.getByRole('button', { name: 'common.actions.back' })).toBeTruthy();
    for (const key of ['full', 'home', 'diet']) {
      expect(screen.getByTestId(`tutorials-row-${key}`).props.accessibilityRole).toBe('button');
    }
  });

  it('Completar perfil: fundo do tema, voltar com nome, unidades como rádio e salvar', () => {
    render(<CompleteProfileScreen {...screenProps<ComponentProps<typeof CompleteProfileScreen>>()} />);
    expect(backgroundOf('complete-profile-screen')).toBe(colors.background.primary);
    expect(screen.getByRole('button', { name: 'common.actions.back' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'onboarding.unitSystemMetric', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'onboarding.unitSystemImperial', checked: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common.actions.save' })).toBeTruthy();
  });
});
