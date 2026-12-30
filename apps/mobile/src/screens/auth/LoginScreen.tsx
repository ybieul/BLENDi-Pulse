// CP-R3 — Login no visual do redesign (decisão 2): marca, título grande,
// subtítulo, campos do kit, "Entrar" com degradê fixo embaixo e links do kit.
// Os botões da Apple e do Google seguem o desenho oficial de cada empresa.
// Validação, mensagens, carregando e destino depois do login: iguais.
import { useRef, useState } from 'react';
import axios from 'axios';
import { StyleSheet, View, type TextInput as RNTextInput } from 'react-native';
import { loginSchema, spacing } from '@blendi/shared';

import { AppleSignInButton, GoogleSignInButton } from '../../components/ui';
import { DividerLabel, FlowScreen, InlineNotice, LinkButton, PrimaryButton, TextField } from '../../components/surface';
import { AuthWordmark } from '../../features/auth/AuthWordmark';
import { useAuthMessage } from '../../features/auth/useAuthMessage';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useAppleAuth } from '../../hooks/useAppleAuth';
import { useGoogleAuth } from '../../hooks/useGoogleAuth';
import { useAuthStore } from '../../store/auth.store';
import { getAxiosErrorTranslationKey } from '../../utils/error.utils';
import type { AuthScreenProps } from '../../navigation/types';

interface ApiErrorResponse {
  code?: string;
}

export function LoginScreen({ navigation }: AuthScreenProps<'Login'>) {
  const { t } = useAppTranslation();
  const translateKey = useAuthMessage();
  const login = useAuthStore((state) => state.login);
  const isSubmitting = useAuthStore((state) => state.isLoading);
  const {
    signInWithGoogle,
    isLoading: isGoogleLoading,
    error: googleError,
    clearError: clearGoogleError,
  } = useGoogleAuth();
  const {
    signInWithApple,
    isLoading: isAppleLoading,
    error: appleError,
    clearError: clearAppleError,
  } = useAppleAuth();

  const passwordInputRef = useRef<RNTextInput | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const clearFormErrors = () => {
    setEmailError(null);
    setPasswordError(null);
    setFormError(null);
  };

  const handleChangeEmail = (nextEmail: string) => {
    setEmail(nextEmail);
    clearFormErrors();
    clearGoogleError();
    clearAppleError();
  };

  const handleChangePassword = (nextPassword: string) => {
    setPassword(nextPassword);
    clearFormErrors();
    clearGoogleError();
    clearAppleError();
  };

  const handleForgotPassword = () => {
    clearFormErrors();
    clearGoogleError();
    clearAppleError();
    navigation.navigate('ForgotPassword');
  };

  const handleNavigateToRegister = () => {
    clearFormErrors();
    clearGoogleError();
    clearAppleError();
    navigation.navigate('Register');
  };

  const handleLogin = async () => {
    clearFormErrors();
    clearGoogleError();
    clearAppleError();

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const message = translateKey(issue);

        if (issue.path[0] === 'email') {
          setEmailError(message);
        }

        if (issue.path[0] === 'password') {
          setPasswordError(message);
        }
      }

      return;
    }

    try {
      await login(parsed.data);
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as ApiErrorResponse | undefined;
        const translationKey = getAxiosErrorTranslationKey(error);
        const translatedMessage = translateKey(translationKey);

        if (responseData?.code === 'auth/invalid-credentials') {
          setPasswordError(translatedMessage);
          return;
        }

        setFormError(translatedMessage);
        return;
      }

      setFormError(translateKey('errors.network_internal_server_error'));
    }
  };

  const handleGoogleSignIn = async () => {
    clearFormErrors();
    clearAppleError();
    await signInWithGoogle();
    // Quando o Google login conclui, o RootNavigator troca para o AppFlow.
    // O AppNavigator já entra em Home como rota inicial por enquanto.
  };

  const handleAppleSignIn = async () => {
    clearFormErrors();
    clearGoogleError();
    await signInWithApple();
    // Mesmo destino pós-login do Google — ver comentário acima.
  };

  const shownError =
    formError ?? (googleError ? translateKey(googleError) : null) ?? (appleError ? translateKey(appleError) : null);

  return (
    <FlowScreen
      testID="login-screen"
      header={<AuthWordmark />}
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={
        <>
          <PrimaryButton
            size="tall"
            label={t('auth.loginCta')}
            onPress={() => void handleLogin()}
            loading={isSubmitting}
            testID="login-submit"
          />
          <View style={styles.centered}>
            <LinkButton
              lead={t('auth.noAccount')}
              label={t('auth.registerHere')}
              onPress={handleNavigateToRegister}
              testID="login-register-link"
            />
          </View>
        </>
      }
    >
      <View style={styles.form}>
        <TextField
          label={t('auth.emailLabel')}
          value={email}
          onChangeText={handleChangeEmail}
          error={emailError ?? undefined}
          icon="mail"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="next"
          onSubmitEditing={() => passwordInputRef.current?.focus()}
          testID="login-email"
        />

        <TextField
          ref={passwordInputRef}
          label={t('auth.passwordLabel')}
          value={password}
          onChangeText={handleChangePassword}
          error={passwordError ?? undefined}
          icon="password"
          passwordToggle={{ show: t('auth.showPassword'), hide: t('auth.hidePassword'), testID: 'login-password-toggle' }}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          autoComplete="password"
          returnKeyType="done"
          onSubmitEditing={() => void handleLogin()}
          testID="login-password"
        />

        <View style={styles.forgot}>
          <LinkButton label={t('auth.forgotPassword')} onPress={handleForgotPassword} testID="login-forgot-password" />
        </View>

        {shownError ? <InlineNotice tone="danger" strong accessibilityRole="alert" text={shownError} testID="login-form-error" /> : null}
      </View>

      <View style={styles.social}>
        <DividerLabel label={t('common.or')} />
        <AppleSignInButton onPress={() => void handleAppleSignIn()} isLoading={isAppleLoading} />
        <GoogleSignInButton onPress={() => void handleGoogleSignIn()} isLoading={isGoogleLoading} />
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.xl, marginTop: spacing.md },
  forgot: { alignItems: 'flex-end', marginTop: -spacing.md },
  social: { gap: spacing.lg },
  centered: { alignItems: 'center' },
});
