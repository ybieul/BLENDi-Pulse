// CP-R3 — Cadastro no visual do redesign (decisão 2): voltar + barra "1 de 2",
// título grande, campos do kit, medidor de força compartilhado, "Criar conta"
// com degradê fixo embaixo. O aviso dos Termos e da Privacidade mantém o mesmo
// texto (chaves auth.termsNotice/termsOfService/termsConnector/privacyPolicy).
// Validação, payload do cadastro, mensagens e destino: iguais.
import { useRef, useState } from 'react';
import axios from 'axios';
import { Linking, StyleSheet, Text, View, type TextInput as RNTextInput } from 'react-native';
import {
  FIRST_NAME_MAX_LENGTH,
  firstNameSchema,
  fonts,
  fontWeights,
  LAST_NAME_MAX_LENGTH,
  lastNameSchema,
  registerSchema,
  spacing,
  surface,
} from '@blendi/shared';

import { AppleSignInButton, GoogleSignInButton } from '../../components/ui';
import {
  DividerLabel,
  FlowScreen,
  InlineNotice,
  LinkButton,
  PrimaryButton,
  StepHeader,
  TextField,
} from '../../components/surface';
import { TERMS_URL, PRIVACY_URL } from '../../config/legal';
import { PasswordStrengthMeter } from '../../features/auth/PasswordStrengthMeter';
import { useAuthMessage } from '../../features/auth/useAuthMessage';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useAppleAuth } from '../../hooks/useAppleAuth';
import { useColors } from '../../hooks/useColors';
import { useGoogleAuth } from '../../hooks/useGoogleAuth';
import { useAuthStore } from '../../store/auth.store';
import { getAxiosErrorTranslationKey } from '../../utils/error.utils';
import type { AuthScreenProps } from '../../navigation/types';

/** O cadastro é o passo 1 de 2 (o 2 é o código enviado por e-mail). */
const REGISTER_STEP = 1;
const REGISTER_TOTAL_STEPS = 2;

// Nome e sobrenome separados (teste no build EAS 25-26/11): o backend monta
// o nome completo. Sobrenome é opcional.
type FieldName = 'firstName' | 'lastName' | 'email' | 'password' | 'confirmPassword';

type FieldErrors = Record<FieldName, string | null>;
type FieldTouched = Record<FieldName, boolean>;

interface ApiErrorResponse {
  code?: string;
}

export function RegisterScreen({ navigation }: AuthScreenProps<'Register'>) {
  const { t, locale } = useAppTranslation();
  const translateKey = useAuthMessage();
  const register = useAuthStore((state) => state.register);
  const isLoading = useAuthStore((state) => state.isLoading);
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

  const lastNameInputRef = useRef<RNTextInput | null>(null);
  const emailInputRef = useRef<RNTextInput | null>(null);
  const passwordInputRef = useRef<RNTextInput | null>(null);
  const confirmPasswordInputRef = useRef<RNTextInput | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({
    firstName: null,
    lastName: null,
    email: null,
    password: null,
    confirmPassword: null,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [touchedFields, setTouchedFields] = useState<FieldTouched>({
    firstName: false,
    lastName: false,
    email: false,
    password: false,
    confirmPassword: false,
  });

  const validateFirstName = (value: string): string | null => {
    if (value.trim().length === 0) {
      return translateKey('errors.validation.required');
    }

    const parsed = firstNameSchema.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.required');
  };

  const validateLastName = (value: string): string | null => {
    const parsed = lastNameSchema.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.invalid_option');
  };

  const validateEmail = (value: string): string | null => {
    if (value.trim().length === 0) {
      return translateKey('errors.validation.required');
    }

    const parsed = registerSchema.shape.email.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.required');
  };

  const validatePassword = (value: string): string | null => {
    if (value.length === 0) {
      return translateKey('errors.validation.required');
    }

    const parsed = registerSchema.shape.password.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.required');
  };

  const validateConfirmPassword = (value: string, currentPassword: string): string | null => {
    if (value.length === 0) {
      return translateKey('errors.validation.required');
    }

    if (value !== currentPassword) {
      return t('auth.passwordsMismatch');
    }

    return null;
  };

  const getFieldError = (
    fieldName: FieldName,
    nextValues?: Partial<Record<FieldName, string>>
  ): string | null => {
    const values = {
      firstName,
      lastName,
      email,
      password,
      confirmPassword,
      ...nextValues,
    };

    switch (fieldName) {
      case 'firstName':
        return validateFirstName(values.firstName);
      case 'lastName':
        return validateLastName(values.lastName);
      case 'email':
        return validateEmail(values.email);
      case 'password':
        return validatePassword(values.password);
      case 'confirmPassword':
        return validateConfirmPassword(values.confirmPassword, values.password);
    }
  };

  const setFieldTouched = (fieldName: FieldName) => {
    setTouchedFields((current) => ({ ...current, [fieldName]: true }));
  };

  const updateFieldError = (
    fieldName: FieldName,
    nextValues?: Partial<Record<FieldName, string>>
  ) => {
    const nextError = getFieldError(fieldName, nextValues);
    setFieldErrors((current) => ({ ...current, [fieldName]: nextError }));
    return nextError;
  };

  const handleFirstNameChange = (nextValue: string) => {
    setFirstName(nextValue);
    setFormError(null);
    clearGoogleError();
    clearAppleError();

    if (touchedFields.firstName) {
      updateFieldError('firstName', { firstName: nextValue });
    }
  };

  const handleLastNameChange = (nextValue: string) => {
    setLastName(nextValue);
    setFormError(null);
    clearGoogleError();
    clearAppleError();

    if (touchedFields.lastName) {
      updateFieldError('lastName', { lastName: nextValue });
    }
  };

  const handleEmailChange = (nextValue: string) => {
    setEmail(nextValue);
    setFormError(null);
    clearGoogleError();
    clearAppleError();

    if (touchedFields.email) {
      updateFieldError('email', { email: nextValue });
    }
  };

  const handlePasswordChange = (nextValue: string) => {
    setPassword(nextValue);
    setFormError(null);
    clearGoogleError();
    clearAppleError();

    if (touchedFields.password) {
      updateFieldError('password', { password: nextValue });
    }

    if (touchedFields.confirmPassword) {
      updateFieldError('confirmPassword', {
        password: nextValue,
        confirmPassword,
      });
    }
  };

  const handleConfirmPasswordChange = (nextValue: string) => {
    setConfirmPassword(nextValue);
    setFormError(null);
    clearGoogleError();
    clearAppleError();

    if (touchedFields.confirmPassword) {
      updateFieldError('confirmPassword', { confirmPassword: nextValue });
    }
  };

  const handleSubmit = async () => {
    setFormError(null);

    const nextTouchedFields: FieldTouched = {
      firstName: true,
      lastName: true,
      email: true,
      password: true,
      confirmPassword: true,
    };

    const nextErrors: FieldErrors = {
      firstName: getFieldError('firstName'),
      lastName: getFieldError('lastName'),
      email: getFieldError('email'),
      password: getFieldError('password'),
      confirmPassword: getFieldError('confirmPassword'),
    };

    setTouchedFields(nextTouchedFields);
    setFieldErrors(nextErrors);

    const hasErrors = Object.values(nextErrors).some(Boolean);
    if (hasErrors) {
      return;
    }

    try {
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        password,
        blendiModel: 'Lite',
        goal: 'Wellness',
        preferredLanguage: locale,
        dailyProteinTarget: 120,
        dailyCalorieTarget: 2000,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as ApiErrorResponse | undefined;
        const translationKey = getAxiosErrorTranslationKey(error);
        const translatedMessage = translateKey(translationKey);

        if (responseData?.code === 'auth/email-already-exists') {
          setFieldErrors((current) => ({ ...current, email: translatedMessage }));
          return;
        }

        setFormError(translatedMessage);
        return;
      }

      setFormError(translateKey('errors.network_internal_server_error'));
    }
  };

  const handleOpenExternalUrl = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      // Melhor esforço: se falhar, mantemos o fluxo local da tela intacto.
    }
  };

  const clearManualFormErrors = () => {
    setFormError(null);
    setFieldErrors({ firstName: null, lastName: null, email: null, password: null, confirmPassword: null });
  };

  const handleGoogleSignIn = async () => {
    clearManualFormErrors();
    clearAppleError();
    await signInWithGoogle();
    // Quando o Google login conclui, o RootNavigator troca para o AppFlow
    // (ou para o Onboarding, se isNewUser — ver _setSession em auth.store.ts).
  };

  const handleAppleSignIn = async () => {
    clearManualFormErrors();
    clearGoogleError();
    await signInWithApple();
    // Mesmo destino pós-login do Google — ver comentário acima.
  };

  const colors = useColors();
  const palette = colors.surface;

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const shownError =
    formError ?? (googleError ? translateKey(googleError) : null) ?? (appleError ? translateKey(appleError) : null);

  return (
    <FlowScreen
      testID="register-screen"
      header={
        <StepHeader
          step={REGISTER_STEP}
          total={REGISTER_TOTAL_STEPS}
          countLabel={t('common.stepCount', { current: REGISTER_STEP, total: REGISTER_TOTAL_STEPS })}
          progressAccessibilityLabel={t('common.stepCountA11y', { current: REGISTER_STEP, total: REGISTER_TOTAL_STEPS })}
          onBack={handleBack}
          backAccessibilityLabel={t('common.actions.back')}
          testID="register-step"
        />
      }
      title={t('auth.registerTitle')}
      subtitle={t('auth.registerSubtitle')}
      footer={
        <>
          <PrimaryButton
            size="tall"
            label={t('auth.registerCta')}
            onPress={() => void handleSubmit()}
            loading={isLoading}
            testID="register-submit"
          />
          <View style={styles.centered}>
            <LinkButton
              lead={t('auth.alreadyHaveAccount')}
              label={t('auth.signIn')}
              onPress={() => navigation.navigate('Login')}
              testID="register-login-link"
            />
          </View>
        </>
      }
    >
      <View style={styles.form}>
        <TextField
          label={t('auth.firstNameLabel')}
          value={firstName}
          onChangeText={handleFirstNameChange}
          onBlur={() => {
            setFieldTouched('firstName');
            updateFieldError('firstName');
          }}
          error={fieldErrors.firstName ?? undefined}
          maxLength={FIRST_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          textContentType="givenName"
          autoComplete="name-given"
          returnKeyType="next"
          onSubmitEditing={() => lastNameInputRef.current?.focus()}
          testID="register-first-name"
        />

        <TextField
          ref={lastNameInputRef}
          label={t('auth.lastNameLabel')}
          value={lastName}
          onChangeText={handleLastNameChange}
          onBlur={() => {
            setFieldTouched('lastName');
            updateFieldError('lastName');
          }}
          error={fieldErrors.lastName ?? undefined}
          maxLength={LAST_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          textContentType="familyName"
          autoComplete="name-family"
          returnKeyType="next"
          onSubmitEditing={() => emailInputRef.current?.focus()}
          testID="register-last-name"
        />

        <TextField
          ref={emailInputRef}
          label={t('auth.emailLabel')}
          value={email}
          onChangeText={handleEmailChange}
          onBlur={() => {
            setFieldTouched('email');
            updateFieldError('email');
          }}
          error={fieldErrors.email ?? undefined}
          icon="mail"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="next"
          onSubmitEditing={() => passwordInputRef.current?.focus()}
          testID="register-email"
        />

        <View style={styles.passwordGroup}>
          <TextField
            ref={passwordInputRef}
            label={t('auth.passwordLabel')}
            value={password}
            onChangeText={handlePasswordChange}
            onBlur={() => {
              setFieldTouched('password');
              updateFieldError('password');
            }}
            error={fieldErrors.password ?? undefined}
            icon="password"
            passwordToggle={{ show: t('auth.showPassword'), hide: t('auth.hidePassword'), testID: 'register-password-toggle' }}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            autoComplete="new-password"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordInputRef.current?.focus()}
            testID="register-password"
          />

          <PasswordStrengthMeter password={password} testID="register-password-strength" />
        </View>

        <TextField
          ref={confirmPasswordInputRef}
          label={t('auth.confirmPasswordLabel')}
          value={confirmPassword}
          onChangeText={handleConfirmPasswordChange}
          onBlur={() => {
            setFieldTouched('confirmPassword');
            updateFieldError('confirmPassword');
          }}
          error={fieldErrors.confirmPassword ?? undefined}
          icon="password"
          passwordToggle={{ show: t('auth.showPassword'), hide: t('auth.hidePassword'), testID: 'register-confirm-password-toggle' }}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={() => void handleSubmit()}
          testID="register-confirm-password"
        />

        {shownError ? <InlineNotice tone="danger" strong accessibilityRole="alert" text={shownError} testID="register-form-error" /> : null}
      </View>

      <View style={styles.social}>
        <DividerLabel label={t('common.or')} />
        <AppleSignInButton onPress={() => void handleAppleSignIn()} isLoading={isAppleLoading} />
        <GoogleSignInButton onPress={() => void handleGoogleSignIn()} isLoading={isGoogleLoading} />
      </View>

      <Text style={[styles.terms, { color: palette.textMuted }]} testID="register-terms">
        {t('auth.termsNotice')}{' '}
        <Text
          style={[styles.termsLink, { color: palette.accentText }]}
          accessibilityRole="link"
          onPress={() => void handleOpenExternalUrl(TERMS_URL)}
        >
          {t('auth.termsOfService')}
        </Text>{' '}
        {t('auth.termsConnector')}{' '}
        <Text
          style={[styles.termsLink, { color: palette.accentText }]}
          accessibilityRole="link"
          onPress={() => void handleOpenExternalUrl(PRIVACY_URL)}
        >
          {t('auth.privacyPolicy')}
        </Text>
        .
      </Text>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.xl, marginTop: spacing.md },
  passwordGroup: { gap: spacing.md },
  social: { gap: spacing.lg },
  centered: { alignItems: 'center' },
  terms: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    fontWeight: fontWeights.regular,
    lineHeight: surface.type.captionLineHeight,
    textAlign: 'center',
  },
  termsLink: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
});
