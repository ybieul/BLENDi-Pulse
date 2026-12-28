// CP-N4.1 — Card de seção do redesign: borda translúcida, raio grande, título
// com o ⓘ ao lado e uma linha de explicação.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dataviz, fontSizes, fonts, fontWeights, lineHeights, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { WithInfo } from '../ui/InfoButton';

export interface SectionCardProps {
  title: string;
  subtitle?: string;
  /** Botão ⓘ da seção. */
  info?: ReactNode;
  children: ReactNode;
  testID?: string;
}

export function SectionCard({ title, subtitle, info, children, testID }: SectionCardProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const heading = (
    <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
      {title}
    </Text>
  );
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: palette.card, borderColor: palette.cardBorder }]}>
      <View style={styles.header}>
        {info ? <WithInfo info={info}>{heading}</WithInfo> : heading}
        {subtitle ? <Text style={[styles.subtitle, { color: colors.text.secondary }]}>{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: dataviz.card.radius,
    borderWidth: sizes.hairline,
    padding: dataviz.card.padding,
    gap: dataviz.card.gap,
    overflow: 'hidden',
  },
  header: { gap: spacing.sm },
  title: { fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
});
