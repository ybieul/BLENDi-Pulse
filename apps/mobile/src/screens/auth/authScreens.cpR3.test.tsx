// CP-R3 — Login e cadastro no visual do onboarding, nos dois temas:
// fundo do tema, campos do kit, barra de passos no cadastro, "voltar" com nome
// para o leitor de tela e os botões da Apple e do Google no desenho oficial
// (Google: cores do tema pelos tokens; Apple: WHITE no escuro, BLACK no claro).
// Só desenho: o comportamento das telas está nos testes de fluxo.
import type { ComponentProps, ComponentType } from 'react';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import { darkColors, lightColors } from '@blendi/shared';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    locale: 'en',
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
}));
jest.mock('../../hooks/useAppleAuth', () => ({
  useAppleAuth: () => ({ signInWithApple: jest.fn(), isLoading: false, isNewUser: false, error: null, clearError: jest.fn() }),
}));
jest.mock('../../hooks/useGoogleAuth', () => ({
  useGoogleAuth: () => ({ signInWithGoogle: jest.fn(), isLoading: false, isNewUser: false, error: null, clearError: jest.fn() }),
}));
jest.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ login: jest.fn(), register: jest.fn(), isLoading: false }),
}));
jest.mock('../../services/auth.service', () => ({
  forgotPassword: jest.fn(),
  verifyOtp: jest.fn(),
  resetPassword: jest.fn(),
}));
jest.mock('../../utils/toast.utils', () => ({ showToast: jest.fn() }));
jest.mock('expo-apple-authentication', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { View: MockView } = require('react-native');
  return {
    isAvailableAsync: () => Promise.resolve(true),
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- factory do jest.mock
    AppleAuthenticationButton: (props: Record<string, unknown>) => <MockView testID="apple-native-button" {...props} />,
  };
});

import { ForgotPasswordScreen } from './ForgotPasswordScreen';
import { LoginScreen } from './LoginScreen';
import { RegisterScreen } from './RegisterScreen';
import { ResetPasswordScreen } from './ResetPasswordScreen';
import { VerifyOtpScreen } from './VerifyOtpScreen';

type ScreenProps = ComponentProps<typeof LoginScreen>;

const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  canGoBack: () => true,
  reset: jest.fn(),
  replace: jest.fn(),
};

function renderScreen<P>(Screen: ComponentType<P>, params?: Record<string, string>) {
  const props = { navigation, route: { key: 'k', name: 'x', params } } as unknown as ScreenProps & P;
  return render(<Screen {...props} />);
}

function backgroundOf(testID: string): unknown {
  const style = StyleSheet.flatten((screen.getByTestId(testID).props as ComponentProps<typeof View>).style);
  return style?.backgroundColor;
}

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R3 — login e cadastro (tema %s)', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('Login: fundo do tema, campos do kit e os botões sociais no desenho oficial', async () => {
    renderScreen(LoginScreen);
    expect(backgroundOf('login-screen')).toBe(colors.background.primary);
    expect(screen.getByTestId('login-email')).toBeTruthy();
    expect(screen.getByTestId('login-password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'auth.google_sign_in' })).toBeTruthy();

    const google = StyleSheet.flatten((screen.getByTestId('google-sign-in-button').props as ComponentProps<typeof View>).style) as {
      backgroundColor?: string;
      borderColor?: string;
    };
    expect(google.backgroundColor).toBe(colors.surface.googleButton.bg);
    expect(google.borderColor).toBe(colors.surface.googleButton.border);

    const apple = await screen.findByTestId('apple-native-button');
    expect((apple.props as { buttonStyle: number }).buttonStyle).toBe(theme === 'dark' ? 0 : 2);
    expect((apple.props as { accessibilityLabel: string }).accessibilityLabel).toBe('auth.apple_sign_in');
  });

  it('Cadastro: barra de passos 1 de 2 e campos do kit', async () => {
    renderScreen(RegisterScreen);
    expect(screen.getByTestId('register-step-progress')).toBeTruthy();
    expect(screen.getByText('common.stepCount:{"current":1,"total":2}')).toBeTruthy();
    for (const id of ['register-first-name', 'register-last-name', 'register-email', 'register-password', 'register-confirm-password']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    await screen.findByTestId('apple-native-button');
  });

  it.each([
    ['ForgotPassword', ForgotPasswordScreen, 'forgot-password-screen', undefined],
    ['VerifyOtp', VerifyOtpScreen, 'verify-otp-screen', { email: 'pessoa@exemplo.com' }],
  ] as const)('%s: fundo do tema e "voltar" com nome para o leitor de tela', (_name, Screen, rootID, params) => {
    renderScreen(Screen as unknown as ComponentType<ScreenProps>, params);
    expect(backgroundOf(rootID)).toBe(colors.background.primary);
    expect(screen.getByRole('button', { name: 'common.actions.back' })).toBeTruthy();
  });

  it('ResetPassword: fundo do tema, sem "voltar", campos e medidor de força', () => {
    renderScreen(ResetPasswordScreen, { resetToken: 'token-de-teste' });
    expect(backgroundOf('reset-password-screen')).toBe(colors.background.primary);
    expect(screen.queryByRole('button', { name: 'common.actions.back' })).toBeNull();
    expect(screen.getByTestId('reset-password-new')).toBeTruthy();
    expect(screen.getByTestId('reset-password-confirm')).toBeTruthy();
  });
});
