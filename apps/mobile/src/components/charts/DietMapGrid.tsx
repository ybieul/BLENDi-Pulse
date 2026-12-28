// CP-N4.4 — Mapa da dieta: refeições (linhas) × dias (colunas). Cada célula
// diz o que aconteceu com a refeição naquele dia, pela FORMA e não só pela cor:
// comi = cheia; em parte = translúcida com o rosa subindo de baixo e o sinal
// da fração; desviei = âmbar com "≈"; pulei = contorno tracejado; sem marcar =
// contorno fino; sem dieta ou fora do plano = pontinho apagado.
// Cada célula é lida sozinha no leitor de tela (o texto vem pronto de fora).
import { memo, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import {
  DIET_MAP_DEVIATED_GLYPH,
  DIET_MAP_PARTIAL_GLYPHS,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  spacing,
  type DietMapCellStatus,
} from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const { map } = dataviz.report;
const { stroke, type } = dataviz;

export interface DietMapGridCell {
  status: DietMapCellStatus;
  fraction?: number;
  accessibilityLabel: string;
}

export interface DietMapGridRow {
  key: string;
  label: string;
  cells: readonly DietMapGridCell[];
}

export interface DietMapGridProps {
  rows: readonly DietMapGridRow[];
  width: number;
  testID?: string;
}

/** Largura do rótulo e lado da célula para `columns` dias em `width`. */
export function dietMapMetrics(width: number, columns: number): { label: number; cell: number } {
  const label = width * map.labelShare;
  const free = width - label - map.gap * columns;
  return { label, cell: columns > 0 ? Math.max(0, Math.min(map.maxCell, free / columns)) : 0 };
}

/** A fração mais perto (¼, ½, ¾): o sinal e o nome (o app escreve "comi metade"). */
export function nearestPartial(fraction: number | undefined): (typeof DIET_MAP_PARTIAL_GLYPHS)[number] {
  const value = fraction ?? DIET_MAP_PARTIAL_GLYPHS[1].fraction;
  return DIET_MAP_PARTIAL_GLYPHS.reduce<(typeof DIET_MAP_PARTIAL_GLYPHS)[number]>(
    (best, item) => (Math.abs(item.fraction - value) < Math.abs(best.fraction - value) ? item : best),
    DIET_MAP_PARTIAL_GLYPHS[0],
  );
}

export const DietMapCell = memo(function DietMapCell({ cell, size, testID }: { cell: DietMapGridCell; size: number; testID: string }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const box = { width: size, height: size, borderRadius: map.radius };
  const glyph = (text: string, color: string) => (
    <Text style={[styles.glyph, { color }]} maxFontSizeMultiplier={type.maxFontScale}>
      {text}
    </Text>
  );
  let body: ReactNode = null;
  let look: ViewStyle = {};
  switch (cell.status) {
    case 'eaten':
      look = { backgroundColor: palette.mapEaten };
      break;
    case 'partial': {
      const fill = Math.min(1, Math.max(0, cell.fraction ?? 0));
      look = { backgroundColor: palette.mapPartialBase };
      body = (
        <>
          <View style={[styles.partialFill, { height: size * fill, backgroundColor: palette.dietPartial }]} />
          {glyph(nearestPartial(cell.fraction).glyph, colors.text.primary)}
        </>
      );
      break;
    }
    case 'deviated':
      look = { backgroundColor: palette.dietDeviated };
      body = glyph(DIET_MAP_DEVIATED_GLYPH, palette.mapDeviatedGlyph);
      break;
    case 'skipped':
      look = { borderWidth: stroke.selection, borderStyle: 'dashed', borderColor: palette.emptyStroke };
      break;
    case 'unmarked':
      look = { borderWidth: stroke.hairline, borderColor: palette.emptyStroke };
      break;
    default: {
      const dot = size * map.dotRatio;
      body = <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: palette.doseOff }} />;
    }
  }
  return (
    <View testID={testID} accessible accessibilityLabel={cell.accessibilityLabel} style={[styles.cell, box, look]}>
      {body}
    </View>
  );
});

export const DietMapGrid = memo(function DietMapGrid({ rows, width, testID = 'diet-map' }: DietMapGridProps) {
  const colors = useColors();
  const columns = rows[0]?.cells.length ?? 0;
  const { label, cell } = dietMapMetrics(width, columns);
  if (width <= 0) return null;
  return (
    <View testID={testID} style={styles.grid}>
      {rows.map((row, rowIndex) => (
        <View key={row.key} style={styles.row}>
          <Text
            style={[styles.label, { width: label, color: colors.text.secondary }]}
            numberOfLines={1}
            maxFontSizeMultiplier={type.maxFontScale}
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {row.label}
          </Text>
          {row.cells.map((item, column) => (
            <DietMapCell key={column} cell={item} size={cell} testID={`${testID}-cell-${rowIndex}-${column}`} />
          ))}
        </View>
      ))}
    </View>
  );
});

/** Legenda com a MESMA célula do desenho (forma, não só cor). */
export function DietMapLegend({ items }: { items: ReadonlyArray<{ status: DietMapCellStatus; label: string; fraction?: number }> }) {
  const colors = useColors();
  return (
    <View style={styles.legend} accessible accessibilityLabel={items.map(item => item.label).join(', ')}>
      {items.map(item => (
        <View key={item.status} style={styles.legendItem} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <DietMapCell cell={{ status: item.status, fraction: item.fraction, accessibilityLabel: item.label }} size={map.minCell} testID={`diet-map-legend-${item.status}`} />
          <Text style={[styles.legendLabel, { color: colors.text.secondary }]}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  legendLabel: { fontFamily: fonts.body, fontSize: dataviz.type.legendSize },
  grid: { gap: map.gap },
  row: { flexDirection: 'row', alignItems: 'center', gap: map.gap },
  label: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  cell: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  partialFill: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  glyph: { fontFamily: fonts.body, fontSize: map.glyphSize, fontWeight: fontWeights.bold },
});
