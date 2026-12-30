// CP-R3 — Nova senha no visual do redesign: título grande, campos do kit com
// "mostrar senha", medidor de força compartilhado e o botão fixo embaixo.
// A animação de sucesso (esmaecer, onda, ✓ com mola e o texto subindo) é a
// mesma, com as durações e medidas em surface.motion.reset* / surface.resetSuccess,
// e agora é anunciada ao leitor de tela. Sem voltar (como antes); depois do
// sucesso volta ao login no mesmo tempo.
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  useWindowDimensions,
  View,
  type TextInput as RNTextInput,
} from 'react-native';
import { fonts, fontSizes, fontWeights, resetPasswordSchema, spacing, surface } from '@blendi/shared';

import { AppIcon, FlowHeading, FlowScreen, InlineNotice, PrimaryButton, TextField } from '../../components/surface';
import { PasswordStrengthMeter } from '../../features/auth/PasswordStrengthMeter';
import { useAuthMessage } from '../../features/auth/useAuthMessage';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { resetPassword } from '../../services/auth.service';
import { getAxiosErrorTranslationKey } from '../../utils/error.utils';
import type { AuthScreenProps } from '../../navigation/types';

type ResetPasswordRequest = (input: { resetToken: string; newPassword: string }) => Promise<void>;

export function ResetPasswordScreen({ navigation, route }: AuthScreenProps<'ResetPassword'>) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { height } = useWindowDimensions();
  const isMountedRef = useRef(true);
  const confirmPasswordInputRef = useRef<RNTextInput | null>(null);
  const requestResetPassword: ResetPasswordRequest = resetPassword;

  const contentOpacity = useRef(new Animated.Value(1)).current;
  const celebrationOpacity = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0)).current;
  const waveScale = useRef(new Animated.Value(0)).current;
  const waveOpacity = useRef(new Animated.Value(0)).current;
  const successTextOpacity = useRef(new Animated.Value(0)).current;
  const successTextTranslateY = useRef(new Animated.Value(surface.motion.resetTextDistance)).current;

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const translateKey = useAuthMessage();
  const passwordsDiffer =
    newPassword.length > 0 && confirmPassword.length > 0 && newPassword !== confirmPassword;
  const passwordStrongEnough = resetPasswordSchema.shape.newPassword.safeParse(newPassword).success;
  const isButtonDisabled =
    isSubmitting ||
    isSuccess ||
    !passwordStrongEnough ||
    passwordsDiffer ||
    newPassword.length === 0 ||
    confirmPassword.length === 0;

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isSuccess) {
      return;
    }

    const timeoutId = setTimeout(() => {
      navigation.reset({
        index: 0,
        routes: [{ name: 'Login' }],
      });
    }, surface.motion.resetReturnDelayMs);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [isSuccess, navigation]);

  const validatePassword = (value: string): string | null => {
    if (value.length === 0) {
      return translateKey('errors.validation.required');
    }

    const parsed = resetPasswordSchema.shape.newPassword.safeParse(value);
    if (parsed.success) {
      return null;
    }

    return translateKey(parsed.error.issues[0] ?? 'errors.validation.required');
  };

  const getConfirmPasswordError = (passwordValue: string, confirmValue: string): string | null => {
    if (confirmValue.length === 0) {
      return null;
    }

    if (passwordValue !== confirmValue) {
      return t('auth.passwordsMismatch');
    }

    return null;
  };

  const handleChangeNewPassword = (nextValue: string) => {
    setNewPassword(nextValue);
    setFormError(null);

    if (passwordError) {
      setPasswordError(validatePassword(nextValue));
    }

    if (confirmPassword.length > 0) {
      setConfirmPasswordError(getConfirmPasswordError(nextValue, confirmPassword));
    }
  };

  const handleChangeConfirmPassword = (nextValue: string) => {
    setConfirmPassword(nextValue);
    setFormError(null);
    setConfirmPasswordError(getConfirmPasswordError(newPassword, nextValue));
  };

  const runSuccessAnimation = () => {
    setIsSuccess(true);
    // CP-R3 — quem usa leitor de tela ouve o sucesso (antes era só visual).
    AccessibilityInfo.announceForAccessibility(t('auth.passwordResetSuccess'));

    celebrationOpacity.setValue(0);
    checkScale.setValue(0);
    waveScale.setValue(0);
    waveOpacity.setValue(1);
    successTextOpacity.setValue(0);
    successTextTranslateY.setValue(surface.motion.resetTextDistance);

    Animated.parallel([
      Animated.timing(contentOpacity, {
        toValue: 0,
        duration: surface.motion.resetFadeMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(celebrationOpacity, {
        toValue: 1,
        duration: surface.motion.resetFadeMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => {
      Animated.spring(checkScale, {
        toValue: surface.motion.resetCheckScale,
        ...surface.motion.resetCheckSpring,
        useNativeDriver: true,
      }).start(() => {
        Animated.timing(checkScale, {
          toValue: 1,
          duration: surface.motion.resetCheckSettleMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      });

      Animated.parallel([
        Animated.timing(waveScale, {
          toValue: 1,
          duration: surface.motion.resetWaveMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(waveOpacity, {
          toValue: 0,
          duration: surface.motion.resetWaveMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(successTextOpacity, {
          toValue: 1,
          duration: surface.motion.resetTextMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(successTextTranslateY, {
          toValue: 0,
          duration: surface.motion.resetTextMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  const handleSubmit = async () => {
    const parsed = resetPasswordSchema.safeParse({
      resetToken: route.params.resetToken,
      newPassword,
    });

    const mismatchError = getConfirmPasswordError(newPassword, confirmPassword);
    setConfirmPasswordError(mismatchError);

    if (!parsed.success) {
      const issue = parsed.error.issues[0] ?? 'errors.validation.required';
      setPasswordError(translateKey(issue));
      return;
    }

    if (mismatchError) {
      return;
    }

    setPasswordError(null);
    setFormError(null);
    setIsSubmitting(true);

    try {
      await requestResetPassword(parsed.data);

      if (!isMountedRef.current) {
        return;
      }

      setIsSubmitting(false);
      runSuccessAnimation();
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }

      if (axios.isAxiosError(error)) {
        const translationKey = getAxiosErrorTranslationKey(error);
        setFormError(translateKey(translationKey));
      } else {
        setFormError(translateKey('errors.network_internal_server_error'));
      }
    } finally {
      if (isMountedRef.current && !isSuccess) {
        setIsSubmitting(false);
      }
    }
  };

  const success = palette.tones.green.fg;
  const minHeight = Math.max(height * surface.resetSuccess.minHeightRatio, surface.resetSuccess.minHeight);

  return (
    <FlowScreen
      testID="reset-password-screen"
      footer={
        <Animated.View style={{ opacity: contentOpacity }}>
          <PrimaryButton
            size="tall"
            label={t('auth.resetPasswordCta')}
            onPress={() => void handleSubmit()}
            loading={isSubmitting}
            disabled={isButtonDisabled}
            testID="reset-password-submit"
          />
        </Animated.View>
      }
    >
      <View style={[styles.container, { minHeight }]}>
        <Animated.View
          style={[styles.form, { opacity: contentOpacity }]}
          importantForAccessibility={isSuccess ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={isSuccess}
        >
          <FlowHeading title={t('auth.resetPasswordTitle')} subtitle={t('auth.resetPasswordDescription')} />

          <View style={styles.passwordGroup}>
            <TextField
              label={t('auth.newPasswordLabel')}
              value={newPassword}
              onChangeText={handleChangeNewPassword}
              onBlur={() => setPasswordError(validatePassword(newPassword))}
              error={passwordError ?? undefined}
              icon="password"
              passwordToggle={{ show: t('auth.showPassword'), hide: t('auth.hidePassword'), testID: 'reset-password-new-toggle' }}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
              returnKeyType="next"
              onSubmitEditing={() => confirmPasswordInputRef.current?.focus()}
              testID="reset-password-new"
            />

            <PasswordStrengthMeter password={newPassword} testID="reset-password-strength" />
          </View>

          <TextField
            ref={confirmPasswordInputRef}
            label={t('auth.confirmPasswordLabel')}
            value={confirmPassword}
            onChangeText={handleChangeConfirmPassword}
            onBlur={() => setConfirmPasswordError(getConfirmPasswordError(newPassword, confirmPassword))}
            error={confirmPasswordError ?? undefined}
            icon="password"
            passwordToggle={{ show: t('auth.showPassword'), hide: t('auth.hidePassword'), testID: 'reset-password-confirm-toggle' }}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            autoComplete="new-password"
            returnKeyType="done"
            onSubmitEditing={() => void handleSubmit()}
            testID="reset-password-confirm"
          />

          {formError ? <InlineNotice tone="danger" strong accessibilityRole="alert" text={formError} testID="reset-password-error" /> : null}
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.successOverlay, { opacity: celebrationOpacity }]}
          importantForAccessibility={isSuccess ? 'auto' : 'no-hide-descendants'}
          accessibilityElementsHidden={!isSuccess}
          testID="reset-password-success"
        >
          <View style={styles.successVisual}>
            <Animated.View
              style={[styles.successWave, { borderColor: success, opacity: waveOpacity, transform: [{ scale: waveScale }] }]}
            />

            <Animated.View style={{ transform: [{ scale: checkScale }] }}>
              <AppIcon name="success" size={surface.resetSuccess.icon} color={success} />
            </Animated.View>
          </View>

          <Animated.Text
            accessibilityRole="header"
            style={[
              styles.successText,
              { color: colors.text.primary, opacity: successTextOpacity, transform: [{ translateY: successTextTranslateY }] },
            ]}
          >
            {t('auth.passwordResetSuccess')}
          </Animated.Text>
        </Animated.View>
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  container: { position: 'relative', justifyContent: 'center' },
  form: { gap: surface.screen.gap },
  passwordGroup: { gap: spacing.md },
  successOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  successVisual: {
    width: surface.resetSuccess.wave,
    height: surface.resetSuccess.wave,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing['3xl'],
  },
  successWave: {
    position: 'absolute',
    width: surface.resetSuccess.wave,
    height: surface.resetSuccess.wave,
    borderRadius: surface.resetSuccess.wave / 2,
    borderWidth: surface.stroke.hairline,
  },
  successText: {
    fontFamily: fonts.display,
    fontSize: fontSizes['2xl'],
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
});
