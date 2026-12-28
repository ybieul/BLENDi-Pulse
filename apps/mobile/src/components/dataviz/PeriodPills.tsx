// CP-N4.1 — Pílulas de escolha única (o período do Progresso). A opção do Pro
// mostra um cadeado, mas continua tocável: ela abre o exemplo bloqueado.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface PeriodPillOption<T> {
  value: T;
  label: string;
  locked?: boolean;
}

export interface PeriodPillsProps<T> {
  options: ReadonlyArray<PeriodPillOption<T>>;
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  /** Dito depois do rótulo da opção com cadeado. */
  lockedLabel: string;
  testID?: string;
}

export function PeriodPills<T extends string | number>({
  options,
  value,
  onChange,
  accessibilityLabel,
  lockedLabel,
  testID = 'period-pills',
}: PeriodPillsProps<T>) {
  const colors = useColors();
  const palette = colors.dataviz;
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} testID={testID}>
      {options.map(option => {
        const selected = option.value === value;
        const color = selected ? palette.pillSelectedText : colors.text.secondary;
        return (
          <Pressable
            key={option.value}
            testID={`${testID}-${option.value}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={option.locked ? `${option.label}. ${lockedLabel}` : option.label}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={[
              styles.pill,
              { borderColor: palette.cardBorder, backgroundColor: selected ? palette.pillSelected : palette.card },
            ]}
          >
            {option.locked ? <Ionicons name="lock-closed" size={sizes.iconXs} color={color} /> : null}
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: sizes.touchTarget,
    paddingHorizontal: spacing.lg,
    borderRadius: borderRadius.full,
    borderWidth: sizes.hairline,
  },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
});
