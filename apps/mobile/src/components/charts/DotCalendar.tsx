// CP-N4.1 — Calendário de pontos: uma coluna por semana, uma linha por dia
// (segunda em cima). O nível aparece no TAMANHO e na claridade; 0 é um anel
// vazio e o nível máximo brilha.
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { DAYS_PER_WEEK, dataviz, fonts, textLines, type CompletenessLevel } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { circle, groupPaths, roundedRect } from './chartGeometry';

const { dots, stroke, type } = dataviz;
const TOP_LEVEL = dots.diameters.length - 1;

/** Nível do dia; 'future' = ainda não chegou; 'locked' = fora do plano. */
export type DotCell = CompletenessLevel | 'future' | 'locked';

export interface DotCalendarProps {
  /** cells[semana][dia da semana, segunda = 0]. */
  cells: ReadonlyArray<ReadonlyArray<DotCell>>;
  width: number;
  /** Inicial de cada dia, segunda primeiro. */
  weekdayLabels: readonly string[];
  /** Mês escrito embaixo da semana em que ele começa. */
  monthLabels: ReadonlyArray<{ week: number; label: string }>;
  selected?: { week: number; weekday: number } | null;
}

export function dotCalendarMetrics(width: number, weeks: number) {
  const cell = Math.max(0, Math.min(dots.maxCell, (width - dots.weekdayColumn) / Math.max(1, weeks)));
  return { cell, height: cell * DAYS_PER_WEEK + dots.monthRow, gridHeight: cell * DAYS_PER_WEEK };
}

/** Célula sob o toque; null fora da grade. */
export function dotCellAt(x: number, y: number, cell: number, weeks: number): { week: number; weekday: number } | null {
  if (cell <= 0) return null;
  const week = Math.floor((x - dots.weekdayColumn) / cell);
  const weekday = Math.floor(y / cell);
  return week >= 0 && week < weeks && weekday >= 0 && weekday < DAYS_PER_WEEK ? { week, weekday } : null;
}

export const DotCalendar = memo(function DotCalendar({ cells, width, weekdayLabels, monthLabels, selected = null }: DotCalendarProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { cell, height, gridHeight } = dotCalendarMetrics(width, cells.length);

  const { rings, levels, halo, locked } = useMemo(() => {
    const items = cells.flatMap((week, column) =>
      week.map((value, row) => ({ value, cx: cell * column + cell / 2, cy: cell * row + cell / 2 })),
    );
    const radius = (level: number) => (cell * (dots.diameters[level] ?? 0)) / 2;
    const known = items.flatMap(({ value, cx, cy }) => (typeof value === 'number' ? [{ level: value, cx, cy }] : []));
    return {
      rings: known.filter(item => item.level === 0).map(({ cx, cy }) => circle(cx, cy, radius(0))).join(''),
      levels: groupPaths(
        known.filter(item => item.level > 0).map(({ level, cx, cy }) => ({ group: level, d: circle(cx, cy, radius(level)) })),
      ),
      halo: known
        .filter(item => item.level === TOP_LEVEL)
        .map(({ cx, cy }) => circle(cx, cy, (cell * dots.haloRatio) / 2))
        .join(''),
      locked: items
        .filter(item => item.value === 'locked')
        .map(({ cx, cy }) => `M${cx - radius(0)} ${cy}H${cx + radius(0)}`)
        .join(''),
    };
  }, [cell, cells]);

  const label = { color: colors.text.secondary, fontFamily: fonts.body, fontSize: type.axisSize };
  return (
    <View style={{ width, height }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {weekdayLabels.map((text, row) => (
        <Text
          key={row}
          maxFontSizeMultiplier={1}
          style={[styles.weekday, label, { top: cell * row, lineHeight: cell }]}
          numberOfLines={textLines.single}
        >
          {text}
        </Text>
      ))}
      <Svg width={cell * cells.length} height={gridHeight} style={styles.grid}>
        <Path d={halo} fill={palette.glow} />
        <Path d={rings} fill={palette.empty} stroke={palette.emptyStroke} strokeWidth={stroke.hairline} />
        <Path d={locked} stroke={palette.emptyStroke} strokeWidth={stroke.hairline} />
        {levels.map(({ group, d }) => (
          <Path key={group} d={d} fill={palette.sequential[dots.steps[group] ?? 0]} />
        ))}
        {selected ? (
          <Path
            d={roundedRect(cell * selected.week, cell * selected.weekday, cell, cell, cell / 2)}
            fill="none"
            stroke={palette.selection}
            strokeWidth={stroke.selection}
          />
        ) : null}
      </Svg>
      {monthLabels.map(month => (
        <Text
          key={month.week}
          maxFontSizeMultiplier={1}
          style={[styles.month, label, { top: gridHeight, left: dots.weekdayColumn + cell * month.week }]}
        >
          {month.label}
        </Text>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  grid: { position: 'absolute', left: dots.weekdayColumn, top: 0 },
  weekday: { position: 'absolute', left: 0, width: dots.weekdayColumn },
  month: { position: 'absolute', lineHeight: dots.monthRow },
});
