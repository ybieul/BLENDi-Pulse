// CP-R1 — Botões do redesign: principal (degradê), secundário (card com
// borda), compacto (Marcar / + 250 ml) e tracejado ("Copiar o dia",
// "+ Adicionar refeição"). Recebem o texto pronto.
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

interface BaseButtonProps {
  label: string;
  onPress: () => void;
  icon?: AppIconName;
  /** Cor do ícone (padrão: a do texto). */
  iconColor?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrimaryButton({
  tone = 'primary',
  size = 'md',
  label,
  onPress,
  icon,
  accessibilityLabel,
  accessibilityHint,
  disabled,
  loading,
  style,
  testID,
}: BaseButtonProps & {
  /** 'danger': ação destrutiva (degradê vermelho). */
  tone?: 'primary' | 'danger';
  /** CP-R3 — 'tall': botão fixo embaixo (onboarding, login, paywall), 58 pt. */
  size?: 'md' | 'tall';
}) {
  const { surface: palette } = useColors();
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primaryShell,
        size === 'tall' && styles.tallShell,
        (pressed || inactive) && { opacity: inactive ? opacities.disabled : opacities.pressed },
        style,
      ]}
    >
      <LinearGradient
        colors={palette[tone].colors}
        start={GRADIENT_START}
        end={GRADIENT_END}
        style={[styles.primary, size === 'tall' && styles.tall]}
      >
        {loading ? (
          <ActivityIndicator color={palette.primaryText} />
        ) : (
          <View style={styles.content}>
            {icon ? <AppIcon name={icon} size={sizes.iconMd} color={palette.primaryText} /> : null}
            <Text style={[styles.primaryLabel, { color: palette.primaryText }]} numberOfLines={1}>
              {label}
            </Text>
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress, icon, iconColor, accessibilityLabel, disabled, style, testID }: BaseButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.secondary,
        { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder },
        (pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={sizes.iconMd} color={iconColor ?? colors.text.primary} /> : null}
      <Text style={[styles.secondaryLabel, { color: colors.text.primary }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Botão pequeno: 'primary' (degradê, "Marcar") ou 'tone' (fundo translúcido, "+ 250 ml"). */
export function CompactButton({
  label,
  onPress,
  variant = 'primary',
  tone,
  accessibilityLabel,
  disabled,
  testID,
}: BaseButtonProps & { variant?: 'primary' | 'tone'; tone?: { bg: string; fg: string } }) {
  const { surface: palette } = useColors();
  const text = (
    <Text
      style={[styles.compactLabel, { color: variant === 'tone' && tone ? tone.fg : palette.primaryText }]}
      numberOfLines={1}
      maxFontSizeMultiplier={surface.type.maxFontScale}
    >
      {label}
    </Text>
  );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={COMPACT_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [(pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed }]}
    >
      {variant === 'tone' && tone ? (
        <View style={[styles.compact, { backgroundColor: tone.bg }]}>{text}</View>
      ) : (
        <LinearGradient colors={palette.primary.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.compact}>
          {text}
        </LinearGradient>
      )}
    </Pressable>
  );
}

export function DashedButton({
  label,
  onPress,
  icon,
  accessibilityLabel,
  disabled,
  size = 'md',
  style,
  testID,
  children,
}: BaseButtonProps & { size?: 'md' | 'lg'; children?: ReactNode }) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.dashed,
        size === 'lg' ? styles.dashedLarge : styles.dashedMedium,
        { borderColor: colors.surface.dashed },
        (pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={sizes.iconSm} color={colors.text.primary} /> : null}
      <Text style={[styles.dashedLabel, { color: colors.text.primary }]} numberOfLines={1}>
        {label}
      </Text>
      {children}
    </Pressable>
  );
}

// Compacto: 36 pt + 4 pt em cima e embaixo = 44 pt de toque.
const COMPACT_HIT_SLOP = {
  top: (sizes.touchTarget - surface.button.compactHeight) / 2,
  bottom: (sizes.touchTarget - surface.button.compactHeight) / 2,
};

const styles = StyleSheet.create({
  primaryShell: { borderRadius: surface.button.radius, overflow: 'hidden' },
  primary: {
    minHeight: surface.button.height,
    borderRadius: surface.button.radius,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  tallShell: { borderRadius: surface.button.tallRadius },
  tall: { minHeight: surface.button.tallHeight, borderRadius: surface.button.tallRadius },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  primaryLabel: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  secondary: {
    minHeight: surface.button.secondaryHeight,
    borderRadius: surface.button.secondaryRadius,
    borderWidth: sizes.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  secondaryLabel: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  compact: {
    minHeight: surface.button.compactHeight,
    paddingHorizontal: surface.button.compactPaddingX,
    borderRadius: surface.button.compactRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  dashed: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    borderWidth: sizes.hairline,
    borderStyle: 'dashed',
    paddingHorizontal: spacing.lg,
  },
  dashedMedium: { minHeight: surface.button.dashedHeight, borderRadius: surface.button.dashedRadius },
  dashedLarge: { minHeight: surface.button.addHeight, borderRadius: surface.button.addRadius },
  dashedLabel: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
});
