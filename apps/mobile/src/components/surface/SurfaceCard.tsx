// CP-R1 — Cartão do redesign (o mesmo fundo e borda do card do Progresso) e o
// bloco interno (missão, quadro de meta, suplemento).
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { sizes, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface SurfaceCardProps {
  children: ReactNode;
  /** 'md' = raio 24 e respiro 18 (Home); 'sm' = raio 22 e respiro 16 (listas). */
  size?: 'md' | 'sm';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SurfaceCard({ children, size = 'md', style, testID }: SurfaceCardProps) {
  const { dataviz } = useColors();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        size === 'sm' ? styles.small : styles.medium,
        { backgroundColor: dataviz.card, borderColor: dataviz.cardBorder },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface InnerBlockProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function InnerBlock({ children, style, testID }: InnerBlockProps) {
  const { surface: palette } = useColors();
  return (
    <View testID={testID} style={[styles.inner, { backgroundColor: palette.inner }, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: sizes.hairline, overflow: 'hidden' },
  medium: { borderRadius: surface.card.radius, padding: surface.card.padding },
  small: { borderRadius: surface.card.radiusSm, padding: surface.card.paddingSm },
  inner: { borderRadius: surface.inner.radius, padding: surface.inner.padding },
});
