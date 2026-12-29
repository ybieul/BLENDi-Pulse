// CP-R1 — Controle segmentado ÚNICO do redesign (Dia | Progresso | Listas,
// Treino | Descanso, Por totais | Por alimentos…). Trilho translúcido com a
// opção escolhida numa pílula sólida. `renderSlot` deixa quem usa envolver um
// segmento (ex.: âncora do tutorial) sem o controle saber disso.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Rótulo falado (padrão: o label). */
  accessibilityLabel?: string;
  locked?: boolean;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  /** 'tablist' troca o conteúdo da tela; 'radiogroup' escolhe um valor. */
  role?: 'tablist' | 'radiogroup';
  /** Prefixo do testID de cada segmento: `${testIDPrefix}-${value}`. */
  testIDPrefix: string;
  renderSlot?: (value: T, segment: ReactNode) => ReactNode;
  testID?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  role = 'tablist',
  testIDPrefix,
  renderSlot,
  testID,
}: SegmentedControlProps<T>) {
  const colors = useColors();
  const palette = colors.surface;
  const itemRole = role === 'tablist' ? 'tab' : 'radio';
  return (
    <View
      testID={testID}
      style={[styles.track, { backgroundColor: palette.segmentTrack }]}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
    >
      {options.map(option => {
        const selected = option.value === value;
        const color = selected ? palette.pillOnText : colors.text.secondary;
        const segment = (
          <Pressable
            testID={`${testIDPrefix}-${option.value}`}
            accessibilityRole={itemRole}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected, checked: role === 'radiogroup' ? selected : undefined, disabled: option.disabled }}
            disabled={option.disabled}
            hitSlop={HIT_SLOP}
            onPress={() => onChange(option.value)}
            style={[styles.item, selected && { backgroundColor: palette.pillOn }]}
          >
            {option.locked ? <AppIcon name="lock" size={sizes.iconXs} color={color} /> : null}
            <Text
              style={[styles.label, selected && styles.labelSelected, { color }]}
              numberOfLines={1}
              maxFontSizeMultiplier={surface.type.maxFontScale}
            >
              {option.label}
            </Text>
          </Pressable>
        );
        return (
          <View key={option.value} style={styles.slot}>
            {renderSlot ? renderSlot(option.value, segment) : segment}
          </View>
        );
      })}
    </View>
  );
}

// Segmento de 36 pt + o respiro do trilho em cima e embaixo = 44 pt de toque.
const HIT_SLOP = { top: surface.segmented.padding, bottom: surface.segmented.padding };

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: surface.segmented.padding,
    borderRadius: surface.segmented.radius,
  },
  slot: { flex: 1 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: surface.segmented.itemHeight,
    paddingHorizontal: spacing.md,
    borderRadius: surface.segmented.itemRadius,
  },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
  labelSelected: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
});
