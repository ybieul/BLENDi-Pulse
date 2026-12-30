// CP-R3 — Código de verificação no visual do redesign: voltar, título grande,
// e-mail destacado, seis caixas do kit (mesmas medidas, pulso, tremor e borda
// de erro de antes, pelos tokens surface.otp), contador e "Reenviar código".
// O campo escondido que recebe os dígitos agora tem nome para o leitor de tela
// e o erro é anunciado. Envio automático no 6º dígito, reenvio e destino: iguais.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Animated, Easing, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  fonts,
  fontSizes,
  fontWeights,
  forgotPasswordSchema,
  spacing,
  surface,
  verifyOtpSchema,
} from '@blendi/shared';

import { FlowScreen, LinkButton, PrimaryButton } from '../../components/surface';
import { AuthBackHeader } from '../../features/auth/AuthBackHeader';
import { useAuthMessage } from '../../features/auth/useAuthMessage';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { forgotPassword, verifyOtp } from '../../services/auth.service';
import { getAxiosErrorTranslationKey } from '../../utils/error.utils';
import { showToast } from '../../utils/toast.utils';
import type { AuthScreenProps } from '../../navigation/types';

type ApiErrorResponse = { code?: string };
type VerifyOtpRequest = (input: { email: string; otp: string }) => Promise<string>;
type ForgotPasswordRequest = (input: { email: string }) => Promise<void>;

function maskEmail(email: string): string {
  const [localPart, domain] = email.split('@');

  if (!localPart || !domain) {
    return email;
  }

  const visiblePrefix = localPart.slice(0, 2);
  const maskedLength = Math.max(localPart.length - visiblePrefix.length, 3);
  return `${visiblePrefix}${'*'.repeat(maskedLength)}@${domain}`;
}

export function VerifyOtpScreen({ navigation, route }: AuthScreenProps<'VerifyOtp'>) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const inputRef = useRef<TextInput | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const errorBorderOpacity = useRef(new Animated.Value(0)).current;
  const resendOpacity = useRef(new Animated.Value(0)).current;
  const pulseAnimation = useRef(new Animated.Value(0)).current;
  const requestVerifyOtp: VerifyOtpRequest = verifyOtp;
  const requestForgotPassword: ForgotPasswordRequest = forgotPassword;

  const [otpCode, setOtpCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(surface.otp.resendSeconds);
  const [otpErrorMessage, setOtpErrorMessage] = useState<string | null>(null);

  const translateKey = useAuthMessage();
  const maskedEmail = useMemo(() => maskEmail(route.params.email), [route.params.email]);
  const digits = otpCode.split('');
  const activeIndex = otpCode.length >= surface.otp.length ? -1 : otpCode.length;
  const pulseScale = pulseAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [1, surface.otp.pulseScale],
  });

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnimation, {
          toValue: 1,
          duration: surface.otp.pulseMs / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnimation, {
          toValue: 0,
          duration: surface.otp.pulseMs / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    pulseLoop.start();

    return () => {
      pulseLoop.stop();
      isMountedRef.current = false;
    };
  }, [pulseAnimation]);

  useEffect(() => {
    if (secondsRemaining <= 0) {
      return;
    }

    const timeoutId = setTimeout(() => {
      setSecondsRemaining((current) => Math.max(0, current - 1));
    }, 1000);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [secondsRemaining]);

  useEffect(() => {
    Animated.timing(resendOpacity, {
      toValue: secondsRemaining === 0 ? 1 : 0,
      duration: surface.otp.resendFadeMs,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [resendOpacity, secondsRemaining]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const focusInput = useCallback(() => {
    inputRef.current?.focus();
  }, []);

  const triggerInvalidCodeFeedback = useCallback(() => {
    const oscillationDuration = surface.otp.shakeMs / surface.otp.shakeSteps;

    errorBorderOpacity.setValue(1);

    Animated.parallel([
      Animated.sequence([
        Animated.timing(shakeAnimation, {
          toValue: -surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: -surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: -surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: surface.otp.shakeDistance,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnimation, {
          toValue: 0,
          duration: oscillationDuration,
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(errorBorderOpacity, {
        toValue: 0,
        duration: surface.otp.errorBorderMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  }, [errorBorderOpacity, shakeAnimation]);

  const clearOtpState = useCallback(() => {
    setOtpCode('');
    focusInput();
  }, [focusInput]);

  const handleChangeOtp = (value: string) => {
    const sanitizedValue = value.replace(/\D/g, '').slice(0, surface.otp.length);
    setOtpCode(sanitizedValue);

    if (otpErrorMessage) {
      setOtpErrorMessage(null);
    }
  };

  const submitOtpCode = useCallback(async (submittedOtp: string): Promise<void> => {
    if (isSubmittingRef.current) {
      return;
    }

    const parsed = verifyOtpSchema.safeParse({ email: route.params.email, otp: submittedOtp });
    if (!parsed.success) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setOtpErrorMessage(null);

    try {
      const resetToken = await requestVerifyOtp(parsed.data);

      if (!isMountedRef.current) {
        return;
      }

      navigation.navigate('ResetPassword', { resetToken });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }

      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as ApiErrorResponse | undefined;
        const translationKey = getAxiosErrorTranslationKey(error);
        const translatedMessage = translateKey(translationKey);

        setOtpErrorMessage(translatedMessage);

        if (
          responseData?.code === 'auth/otp-invalid' ||
          responseData?.code === 'auth/otp-expired' ||
          responseData?.code === 'auth/otp-max-attempts'
        ) {
          if (
            responseData.code === 'auth/otp-expired' ||
            responseData.code === 'auth/otp-max-attempts'
          ) {
            setSecondsRemaining(0);
          }

          triggerInvalidCodeFeedback();
          clearOtpState();
          setIsSubmitting(false);
          return;
        }
      } else {
        setOtpErrorMessage(translateKey('errors.network_internal_server_error'));
      }
    } finally {
      if (isMountedRef.current) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [clearOtpState, navigation, requestVerifyOtp, route.params.email, translateKey, triggerInvalidCodeFeedback]);

  useEffect(() => {
    if (otpCode.length !== surface.otp.length) {
      return;
    }

    void submitOtpCode(otpCode);
  }, [otpCode, submitOtpCode]);

  const handleResendCode = async () => {
    const parsed = forgotPasswordSchema.safeParse({ email: route.params.email });
    if (!parsed.success || isResending) {
      return;
    }

    setIsResending(true);
    setOtpErrorMessage(null);

    try {
      await requestForgotPassword({ email: parsed.data.email });

      // Só reseta o countdown e limpa o campo depois de confirmar que o
      // e-mail foi de fato reenviado — em falha, o código antigo (e o que
      // o usuário já digitou) continuam válidos.
      if (isMountedRef.current) {
        clearOtpState();
        setSecondsRemaining(surface.otp.resendSeconds);
      }
    } catch (error) {
      if (isMountedRef.current) {
        const translationKey = axios.isAxiosError(error)
          ? getAxiosErrorTranslationKey(error)
          : 'errors.network_internal_server_error';
        showToast({ message: translateKey(translationKey), tone: 'error' });
      }
    } finally {
      if (isMountedRef.current) {
        setIsResending(false);
      }
    }
  };

  const otpLength = surface.otp.length;

  return (
    <FlowScreen
      testID="verify-otp-screen"
      header={<AuthBackHeader />}
      title={t('auth.verifyOtpTitle')}
      subtitle={t('auth.verifyOtpDescription')}
      footer={
        <PrimaryButton
          size="tall"
          label={t('auth.verifyOtpCta')}
          onPress={focusInput}
          disabled={!isSubmitting}
          loading={isSubmitting}
          testID="verify-otp-submit"
        />
      }
    >
      <Text style={[styles.email, { color: palette.accentText }]} testID="verify-otp-email">
        {maskedEmail}
      </Text>

      <View style={styles.otpSection}>
        <Pressable
          onPress={focusInput}
          style={styles.otpPressable}
          accessible={false}
          importantForAccessibility="no"
        >
          <Animated.View
            style={[styles.otpBoxesRow, { transform: [{ translateX: shakeAnimation }] }]}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            {Array.from({ length: otpLength }, (_, index) => {
              const isActive = index === activeIndex && !isSubmitting;

              return (
                <Animated.View
                  key={`otp-box-${index}`}
                  testID={`verify-otp-box-${index}`}
                  style={[
                    styles.otpBox,
                    {
                      backgroundColor: palette.field,
                      borderColor: isActive ? palette.optionOnBorder : palette.fieldBorder,
                    },
                    isActive && { transform: [{ scale: pulseScale }] },
                  ]}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.otpBoxError, { borderColor: palette.fieldError, opacity: errorBorderOpacity }]}
                  />
                  <Text
                    style={[styles.otpDigit, { color: colors.text.primary }]}
                    maxFontSizeMultiplier={surface.type.maxFontScale}
                  >
                    {digits[index] ?? ''}
                  </Text>
                </Animated.View>
              );
            })}
          </Animated.View>

          <TextInput
            ref={inputRef}
            style={styles.hiddenInput}
            value={otpCode}
            onChangeText={handleChangeOtp}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            returnKeyType="done"
            maxLength={otpLength}
            autoFocus
            caretHidden
            contextMenuHidden
            selectionColor={palette.optionOnBorder}
            accessibilityLabel={t('auth.otpInputA11y', { length: otpLength })}
            accessibilityHint={otpErrorMessage ?? t('auth.otpEntered', { count: otpCode.length, length: otpLength })}
            testID="verify-otp-input"
          />
        </Pressable>

        <View style={styles.timerBlock}>
          {secondsRemaining > 0 ? (
            <Text style={[styles.timerText, { color: palette.textMuted }]} testID="verify-otp-countdown">
              {t('auth.resendCodeIn', { seconds: secondsRemaining })}
            </Text>
          ) : null}

          <Animated.View
            pointerEvents={secondsRemaining === 0 ? 'auto' : 'none'}
            style={{ opacity: resendOpacity }}
            accessibilityElementsHidden={secondsRemaining > 0}
            importantForAccessibility={secondsRemaining > 0 ? 'no-hide-descendants' : 'auto'}
          >
            <LinkButton
              label={t('auth.resendCode')}
              onPress={() => void handleResendCode()}
              disabled={isResending}
              testID="verify-otp-resend"
            />
          </Animated.View>

          {otpErrorMessage ? (
            <Text
              style={[styles.errorText, { color: palette.fieldError }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              testID="verify-otp-error"
            >
              {otpErrorMessage}
            </Text>
          ) : null}
        </View>
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  email: {
    marginTop: -spacing.md,
    fontFamily: fonts.body,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
  },
  otpSection: { alignItems: 'center', marginTop: spacing.xl },
  otpPressable: { width: '100%', alignItems: 'center' },
  otpBoxesRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.md },
  otpBox: {
    width: surface.otp.boxWidth,
    height: surface.otp.boxHeight,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: surface.field.radius,
    borderWidth: surface.stroke.selected,
  },
  otpBoxError: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: surface.field.radius,
    borderWidth: surface.stroke.selected,
  },
  otpDigit: {
    fontFamily: fonts.display,
    fontSize: surface.type.otpDigit,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  hiddenInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    opacity: 0,
  },
  timerBlock: {
    width: '100%',
    alignItems: 'center',
    marginTop: spacing['3xl'],
    minHeight: surface.otp.timerMinHeight,
  },
  timerText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
  errorText: {
    marginTop: spacing.md,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
    lineHeight: surface.type.bodyLineHeight,
    textAlign: 'center',
  },
});
