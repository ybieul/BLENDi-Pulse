// CP-N4.1 — Card de destaque: degradê diagonal, brilho no canto, rótulo em
// maiúsculas, UM número grande e, embaixo, os blocos de número.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { dataviz, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { WithInfo } from '../ui/InfoButton';
import { RadialGlow } from './RadialGlow';

const { card, glow, type } = dataviz;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface HeroCardProps {
  overline: string;
  info?: ReactNode;
  value: string;
  unit: string;
  /** Linha de leitura do número (meta, comparação). */
  caption?: ReactNode;
  children?: ReactNode;
  testID?: string;
}

export function HeroCard({ overline, info, value, unit, caption, children, testID }: HeroCardProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const heading = (
    <Text style={[styles.overline, { color: colors.text.secondary }]} accessibilityRole="header">
      {overline}
    </Text>
  );
  return (
    <LinearGradient
      testID={testID}
      colors={palette.heroGradient}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[styles.card, { borderColor: palette.heroBorder }]}
    >
      <RadialGlow glow={palette.heroGlow} originX={glow.heroOriginX} originY={glow.heroOriginY} radius={glow.heroRadius} />
      {info ? <WithInfo info={info}>{heading}</WithInfo> : heading}
      <View style={styles.valueRow} accessible accessibilityLabel={`${value} ${unit}`}>
        <Text
          style={[styles.value, { color: colors.text.primary }]}
          maxFontSizeMultiplier={type.maxFontScale}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {value}
        </Text>
        <Text style={[styles.unit, { color: colors.text.secondary }]}>{unit}</Text>
      </View>
      {caption}
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: card.radius, borderWidth: sizes.hairline, padding: card.padding, gap: card.gap, overflow: 'hidden' },
  overline: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: type.overlineLetterSpacing,
    textTransform: 'uppercase',
  },
  valueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md },
  value: {
    flexShrink: 1,
    fontFamily: fonts.display,
    fontSize: type.heroSize,
    lineHeight: type.heroLineHeight,
    fontWeight: fontWeights.extrabold,
    letterSpacing: type.heroLetterSpacing,
  },
  unit: { fontFamily: fonts.body, fontSize: fontSizes.md },
});
