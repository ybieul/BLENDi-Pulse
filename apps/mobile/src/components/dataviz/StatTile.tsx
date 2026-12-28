// CP-N4.1 — Bloco de número: valor em cima, rótulo embaixo, lido de uma vez.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dataviz, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const { card, type } = dataviz;

export interface StatTileProps {
  value: string;
  label: string;
  /** O que o leitor de tela diz (padrão: valor + rótulo). */
  accessibilityLabel?: string;
  testID?: string;
}

export function StatTile({ value, label, accessibilityLabel, testID }: StatTileProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={accessibilityLabel ?? `${value} ${label}`}
      style={[styles.tile, { backgroundColor: palette.tile, borderColor: palette.tileBorder }]}
    >
      <Text
        style={[styles.value, { color: colors.text.primary }]}
        maxFontSizeMultiplier={type.maxFontScale}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={[styles.label, { color: colors.text.secondary }]} maxFontSizeMultiplier={type.maxFontScale}>
        {label}
      </Text>
    </View>
  );
}

/** Blocos lado a lado, com a mesma largura. */
export function StatRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  tile: {
    flex: 1,
    minHeight: card.tileMinHeight,
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: card.tileRadius,
    borderWidth: sizes.hairline,
  },
  value: {
    fontFamily: fonts.display,
    fontSize: type.statSize,
    lineHeight: type.statLineHeight,
    fontWeight: fontWeights.bold,
  },
  label: { fontFamily: fonts.body, fontSize: fontSizes.xs },
});
