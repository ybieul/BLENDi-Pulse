// CP-R3 — "Esqueci a senha" no visual do redesign: voltar, quadrado do ícone
// do kit, título grande, campo do kit e o botão fixo embaixo. O tempo mínimo
// de carregando (surface.motion.forgotMinLoadingMs) e o destino são os mesmos;
// a próxima tela abre mesmo se a API falhar (de propósito, como antes).
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { forgotPasswordSchema, spacing, surface } from '@blendi/shared';

import { FlowScreen, IconSquare, PrimaryButton, TextField } from '../../components/surface';
import { AuthBackHeader } from '../../features/auth/AuthBackHeader';
import { useAuthMessage } from '../../features/auth/useAuthMessage';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { forgotPassword } from '../../services/auth.service';
import type { AuthScreenProps } from '../../navigation/types';

type ForgotPasswordRequest = (input: { email: string }) => Promise<void>;

export function ForgotPasswordScreen({ navigation }: AuthScreenProps<'ForgotPassword'>) {
  const { t } = useAppTranslation();
  const isMountedRef = useRef(true);
  const requestForgotPassword: ForgotPasswordRequest = forgotPassword;

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const translateKey = useAuthMessage();

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const validateEmail = (value: string): string | null => {
    if (value.trim().length === 0) {
      return translateKey('errors.validation.required');
    }

    const parsed = forgotPasswordSchema.shape.email.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.required');
  };

  const handleChangeEmail = (nextValue: string) => {
    setEmail(nextValue);

    if (emailError) {
      setEmailError(validateEmail(nextValue));
    }
  };

  const sendRecoveryCode = async (nextEmail: string): Promise<void> => {
    try {
      await requestForgotPassword({ email: nextEmail });
    } catch {
      // O fluxo é intencionalmente resiliente: a próxima tela abre mesmo se a API falhar.
    }
  };

  const handleSubmit = async () => {
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      const issue = parsed.error.issues[0] ?? 'errors.validation.required';
      setEmailError(translateKey(issue));
      return;
    }

    setEmailError(null);
    setIsSubmitting(true);

    void sendRecoveryCode(parsed.data.email);

    await new Promise((resolve) => {
      setTimeout(resolve, surface.motion.forgotMinLoadingMs);
    });

    if (!isMountedRef.current) {
      return;
    }

    navigation.navigate('VerifyOtp', { email: parsed.data.email });
  };

  return (
    <FlowScreen
      testID="forgot-password-screen"
      header={
        <>
          <AuthBackHeader />
          <IconSquare icon="mail" tone="plum" size="xl" />
        </>
      }
      title={t('auth.forgotPasswordTitle')}
      subtitle={t('auth.forgotPasswordDescription')}
      footer={
        <PrimaryButton
          size="tall"
          label={t('auth.forgotPasswordCta')}
          onPress={() => void handleSubmit()}
          loading={isSubmitting}
          testID="forgot-password-submit"
        />
      }
    >
      <View style={styles.form}>
        <TextField
          label={t('auth.emailLabel')}
          value={email}
          onChangeText={handleChangeEmail}
          onBlur={() => setEmailError(validateEmail(email))}
          error={emailError ?? undefined}
          icon="mail"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="done"
          onSubmitEditing={() => void handleSubmit()}
          testID="forgot-password-email"
        />
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  form: { marginTop: spacing.md },
});
