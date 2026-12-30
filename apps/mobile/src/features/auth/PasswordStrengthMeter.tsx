// CP-R3 — Medidor de força da senha (cadastro e nova senha). Antes havia uma
// cópia em cada tela; os critérios são os mesmos: tamanho mínimo, maiúscula,
// número e tamanho ideal. Só informa — quem valida é o schema do shared.
//
// Cores: os traços acendem nos tons do tema (vermelho, âmbar, âmbar, verde:
// marcas ≥ 3:1). O rótulo ("Fraca", "Forte") fica no texto secundário: o âmbar
// e o verde de antes ficavam em ~2,2:1 sobre o branco do tema claro.
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { borderRadius, fontSizes, fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const UPPERCASE = /[A-Z]/;
const DIGIT = /\d/;

/** Quantos dos 4 critérios a senha cumpre. */
export function passwordStrength(password: string): number {
  return [
    password.length >= surface.passwordMeter.minLength,
    UPPERCASE.test(password),
    DIGIT.test(password),
    password.length >= surface.passwordMeter.idealLength,
  ].filter(Boolean).length;
}

export function PasswordStrengthMeter({ password, testID }: { password: string; testID?: string }) {
  const colors = useColors();
  const tones = colors.surface.tones;
  const { t } = useAppTranslation();
  const strength = passwordStrength(password);
  const lit = useMemo(() => [tones.red.fg, tones.amber.fg, tones.amber.fg, tones.green.fg], [tones]);
  const segments = useRef(lit.map((_, index) => new Animated.Value(index < strength ? 1 : 0))).current;

  useEffect(() => {
    segments.forEach((value, index) => {
      Animated.timing(value, {
        toValue: index < strength ? 1 : 0,
        duration: surface.motion.passwordMeterMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }).start();
    });
  }, [segments, strength]);

  const label =
    password.length === 0
      ? ''
      : strength <= 1
        ? t('auth.passwordStrengthWeak')
        : strength === 2
          ? t('auth.passwordStrengthFair')
          : strength === 3
            ? t('auth.passwordStrengthGood')
            : t('auth.passwordStrengthStrong');

  return (
    <View style={styles.block} testID={testID}>
      <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {segments.map((value, index) => (
          <Animated.View
            key={index}
            style={[
              styles.segment,
              { backgroundColor: value.interpolate({ inputRange: [0, 1], outputRange: [colors.surface.track, lit[index] ?? colors.surface.track] }) },
            ]}
          />
        ))}
      </View>
      {/* Anunciado ao mudar: a pessoa ouve a força enquanto digita. */}
      <Animated.Text accessibilityLiveRegion="polite" style={[styles.label, { color: colors.text.secondary }]}>
        {label}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
  segments: { flexDirection: 'row', gap: spacing.sm },
  segment: { flex: 1, height: surface.passwordMeter.height, borderRadius: borderRadius.full },
  label: { minHeight: fontSizes.xs, fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.medium },
});
