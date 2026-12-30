// CP-R2 — Botão só com ícone (favoritar, enviar, compartilhar, ±5 s) e o
// chip de sugestão (boas-vindas do Pulse AI).
// • IconButton: 'primary' (degradê), 'outline' (borda do cartão) ou 'ghost'
//   (sem fundo). Rótulo falado obrigatório; mínimo de 44 pt.
// • Chip: botão em pílula com contorno.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { borderRadius, fontSizes, fonts, opacities, sizes, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface IconButtonProps {
  icon: AppIconName;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  variant?: 'primary' | 'outline' | 'ghost';
  /** md = 44 pt (cartões); lg = 48 pt (campo do chat). */
  size?: 'md' | 'lg';
  /** Cor do ícone (padrão: texto do botão). */
  iconColor?: string;
  disabled?: boolean;
  loading?: boolean;
  /** Estado de botão que liga/desliga (favoritar). */
  selected?: boolean;
  testID?: string;
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  variant = 'outline',
  size = 'md',
  iconColor,
  disabled,
  loading,
  selected,
  testID,
}: IconButtonProps) {
  const colors = useColors();
  const palette = colors.surface;
  const side = size === 'lg' ? surface.chat.inputHeight : sizes.touchTarget;
  const radius = size === 'lg' ? surface.chat.inputRadius : surface.segmented.radius;
  const inactive = disabled || loading;
  const color = iconColor ?? (variant === 'primary' ? palette.primaryText : colors.text.primary);
  const content = loading ? <ActivityIndicator color={color} /> : <AppIcon name={icon} size={sizes.iconMd} color={color} />;
  const box = { width: side, height: side, borderRadius: radius };
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading, selected }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [(pressed || inactive) && { opacity: inactive ? opacities.disabled : opacities.pressed }]}
    >
      {variant === 'primary' ? (
        <LinearGradient colors={palette.primary.colors} start={GRADIENT_START} end={GRADIENT_END} style={[styles.box, box]}>
          {content}
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.box,
            box,
            variant === 'outline' && [styles.outline, { borderColor: colors.dataviz.cardBorder }],
          ]}
        >
          {content}
        </View>
      )}
    </Pressable>
  );
}

export interface ChipProps {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}

export function Chip({ label, onPress, accessibilityLabel, disabled, testID }: ChipProps) {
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
        styles.chip,
        { borderColor: colors.dataviz.cardBorder },
        (pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed },
      ]}
    >
      <Text style={[styles.chipLabel, { color: colors.text.secondary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: sizes.hairline },
  chip: {
    minHeight: sizes.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: surface.pill.paddingXSm,
    borderRadius: borderRadius.full,
    borderWidth: sizes.hairline,
  },
  chipLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
