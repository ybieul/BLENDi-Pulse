// CP-R1 — Pílulas do redesign:
// • Pill: escolha que liga/desliga (tipo de dia, "Vale para"); ativa sólida.
// • Tag: selo estático ("Da nutricionista", "versão 2", "32 g proteína").
// • OptionTag: opção de refeição pequena (A ★ / B) na lista da dieta.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

export interface PillProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** 'radio' (escolha única) ou 'checkbox' (várias). */
  role?: 'radio' | 'checkbox';
  /** Mostra ✓ ao lado do rótulo quando marcada (várias escolhas). */
  showCheck?: boolean;
  size?: 'md' | 'sm';
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function Pill({
  label,
  selected,
  onPress,
  role = 'radio',
  showCheck,
  size = 'md',
  disabled,
  accessibilityLabel,
  testID,
}: PillProps) {
  const colors = useColors();
  const palette = colors.surface;
  const color = selected ? palette.pillOnText : colors.text.secondary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked: selected, selected, disabled }}
      disabled={disabled}
      hitSlop={size === 'sm' ? SMALL_HIT_SLOP : MEDIUM_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        size === 'sm' ? styles.small : styles.medium,
        selected ? { backgroundColor: palette.pillOn } : { borderColor: palette.pillOffBorder, borderWidth: sizes.hairline },
        (pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed },
      ]}
    >
      <Text style={[styles.label, selected && styles.labelSelected, { color }]} numberOfLines={1}>
        {label}
      </Text>
      {showCheck && selected ? <AppIcon name="check" size={sizes.iconXs} color={color} /> : null}
    </Pressable>
  );
}

export type TagTone = 'accent' | 'neutral' | 'inner';

export function Tag({ children, tone = 'neutral', testID }: { children: ReactNode; tone?: TagTone; testID?: string }) {
  const colors = useColors();
  const palette = colors.surface;
  const background = tone === 'accent' ? palette.accentBg : tone === 'inner' ? palette.inner : palette.segmentTrack;
  const color = tone === 'accent' ? palette.accentText : tone === 'inner' ? colors.text.primary : colors.text.secondary;
  return (
    <View testID={testID} style={[styles.tag, { backgroundColor: background }]}>
      {typeof children === 'string' ? (
        <Text style={[styles.tagLabel, tone === 'accent' && styles.labelSelected, { color }]} numberOfLines={1}>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

/** Opção da refeição na lista da dieta: principal (A ★) cheia; as outras com contorno. */
export function OptionTag({ label, main, testID }: { label: string; main: boolean; testID?: string }) {
  const colors = useColors();
  const palette = colors.surface;
  return (
    <View
      testID={testID}
      style={[
        styles.optionTag,
        main ? { backgroundColor: palette.tones.pink.bg } : { borderColor: palette.optionOffBorder, borderWidth: sizes.hairline },
      ]}
    >
      <Text style={[styles.optionTagLabel, { color: main ? palette.tones.pink.fg : palette.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      {main ? <AppIcon name="star" size={sizes.iconXs} color={palette.tones.pink.fg} /> : null}
    </View>
  );
}

const halfGap = (height: number) => Math.max(0, (sizes.touchTarget - height) / 2);
const MEDIUM_HIT_SLOP = { top: halfGap(surface.pill.height), bottom: halfGap(surface.pill.height) };
const SMALL_HIT_SLOP = { top: halfGap(surface.pill.heightSm), bottom: halfGap(surface.pill.heightSm) };

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.full },
  medium: { minHeight: surface.pill.height, paddingHorizontal: surface.pill.paddingX },
  small: { minHeight: surface.pill.heightSm, paddingHorizontal: surface.pill.paddingXSm },
  label: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  labelSelected: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: surface.pill.chipPaddingX,
    paddingVertical: surface.pill.chipPaddingY,
    borderRadius: borderRadius.full,
  },
  tagLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  optionTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: surface.pill.tagHeight,
    minWidth: surface.pill.tagHeight,
    paddingHorizontal: surface.pill.tagPaddingX,
    borderRadius: surface.pill.tagRadius,
  },
  // O mockup pede 800; o DM Sans só tem arquivo até 700 (CP-R0).
  optionTagLabel: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
});
