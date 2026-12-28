// CP-N4.1 — Balão do dia escolhido. É um botão: tocar nele abre o dia.
import { Pressable, StyleSheet, Text } from 'react-native';
import { dataviz, fontSizes, fonts, fontWeights, opacities, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const { tooltip, type } = dataviz;

export interface ChartTooltipProps {
  title: string;
  /** O que o toque faz ("Abrir no Diário"). */
  hint: string;
  onPress: () => void;
  /** Centro do item no gráfico e largura do gráfico: o balão não sai da tela. */
  anchorX: number;
  chartWidth: number;
  testID?: string;
}

export function ChartTooltip({ title, hint, onPress, anchorX, chartWidth, testID }: ChartTooltipProps) {
  const { dataviz: palette } = useColors();
  const left = Math.max(0, Math.min(chartWidth - tooltip.width, anchorX - tooltip.width / 2));
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [
        styles.balloon,
        { marginLeft: left, backgroundColor: palette.tooltip, borderColor: palette.cardBorder },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.title, { color: palette.tooltipText }]} maxFontSizeMultiplier={type.maxFontScale} numberOfLines={1} adjustsFontSizeToFit>
        {title}
      </Text>
      <Text style={[styles.hint, { color: palette.tooltipHint }]} maxFontSizeMultiplier={type.maxFontScale} numberOfLines={1}>
        {hint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  balloon: {
    width: tooltip.width,
    minHeight: tooltip.minTouch,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: tooltip.radius,
    borderWidth: dataviz.stroke.hairline,
  },
  pressed: { opacity: opacities.pressed },
  title: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  hint: { fontFamily: fonts.body, fontSize: fontSizes.xs },
});
