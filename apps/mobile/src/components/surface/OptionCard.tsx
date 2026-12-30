// CP-R1 — Cartão de opção com rádio (modos de Minhas metas; nas próximas
// rodadas, o onboarding). Marcado: borda rosa e degradê translúcido.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fontWeights, fonts, lineHeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface OptionCardProps {
  title: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Abaixo da descrição (selo, aviso). */
  children?: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Padrão 'radio'. 'button' (com selecionado) para listas que já eram botões. */
  role?: 'radio' | 'button';
  testID?: string;
}

export function OptionCard({
  title,
  description,
  selected,
  onPress,
  disabled,
  children,
  accessibilityLabel,
  accessibilityHint,
  role = 'radio',
  testID,
}: OptionCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const content = (
    <>
      <Radio selected={selected} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color: colors.text.primary }]}>{title}</Text>
        {description ? (
          <Text style={[styles.description, { color: selected ? colors.text.secondary : palette.textMuted }]}>{description}</Text>
        ) : null}
        {children}
      </View>
    </>
  );
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? (description ? `${title}. ${description}` : title)}
      accessibilityHint={accessibilityHint}
      accessibilityState={role === 'radio' ? { checked: selected, selected, disabled } : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      // Travada (sem internet, carregando): só as outras esmaecem; a marcada
      // continua nítida para a pessoa ver o que está valendo.
      style={({ pressed }) => [
        disabled && !selected && { opacity: opacities.disabled },
        pressed && !disabled && { opacity: opacities.pressed },
      ]}
    >
      {selected ? (
        <LinearGradient
          colors={palette.optionOn.colors}
          start={GRADIENT_START}
          end={GRADIENT_END}
          style={[styles.card, styles.cardSelected, { borderColor: palette.optionOnBorder }]}
        >
          {content}
        </LinearGradient>
      ) : (
        <View style={[styles.card, { borderColor: palette.optionOffBorder }]}>{content}</View>
      )}
    </Pressable>
  );
}

export function Radio({ selected }: { selected: boolean }) {
  const palette = useColors().surface;
  return (
    <View style={[styles.radio, { borderColor: selected ? palette.optionOnBorder : palette.radioOff }]}>
      {selected ? <View style={[styles.dot, { backgroundColor: palette.optionOnBorder }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: surface.option.gap,
    padding: surface.option.padding,
    borderRadius: surface.option.radius,
    borderWidth: sizes.hairline,
  },
  cardSelected: { borderWidth: surface.stroke.selected },
  texts: { flex: 1, gap: spacing.xs },
  title: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  description: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
  radio: {
    width: surface.radio.size,
    height: surface.radio.size,
    borderRadius: surface.radio.size / 2,
    borderWidth: surface.stroke.radio,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  dot: { width: surface.radio.dot, height: surface.radio.dot, borderRadius: surface.radio.dot / 2 },
});
