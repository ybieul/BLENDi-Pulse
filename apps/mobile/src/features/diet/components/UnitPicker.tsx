// apps/mobile/src/features/diet/components/UnitPicker.tsx
// CP-N3.2 (decisão 4) — Seletor de unidade de um item: SÓ as unidades que dão
// conta para o alimento (listResolvableUnits do shared → resolveAmount, a
// mesma conta da API) e as porções pelo RÓTULO ("fatia média"). Chips em
// linha (sem Modal: o seletor fica dentro de telas e folhas — iOS não abre
// Modal sobre Modal). A unidade padrão ao adicionar vem de
// useDefaultUnitChoice (pelo sistema da conta: métrico → g, imperial → oz).

import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  defaultUnitFor,
  listResolvableUnits,
  type DietFoodWithServingLabels,
  type DietUnitChoice,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useUnits } from '../../../hooks/useUnits';
import { useDietFormat } from '../hooks/useDietFormat';
import { useDietFormStyles } from './useDietFormStyles';

export interface UnitPickerProps {
  /** O alimento (UserFoodResponse serve direto). */
  food: DietFoodWithServingLabels;
  value: DietUnitChoice | null;
  /** Para o plural do rótulo ("2 fatias"); padrão 1. */
  quantity?: number;
  onChange: (choice: DietUnitChoice) => void;
  disabled?: boolean;
  testID?: string;
}

function sameChoice(a: DietUnitChoice | null, b: DietUnitChoice): boolean {
  return a !== null && a.unit === b.unit && (a.servingId ?? null) === (b.servingId ?? null);
}

/** Unidade marcada ao adicionar o alimento (sistema da conta). null = nada dá conta. */
export function useDefaultUnitChoice(food: DietFoodWithServingLabels | null | undefined): DietUnitChoice | null {
  const { unitSystem } = useUnits();
  return useMemo(() => (food ? defaultUnitFor(unitSystem, food) : null), [food, unitSystem]);
}

export function UnitPicker({ food, value, quantity = 1, onChange, disabled = false, testID = 'unit-picker' }: UnitPickerProps) {
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const { unitLabel } = useDietFormat();
  const { units, servings } = useMemo(() => listResolvableUnits(food), [food]);

  if (units.length === 0 && servings.length === 0) {
    return (
      <Text style={styles.warning} testID={`${testID}-empty`}>
        {t('diet.unitPicker.noUnits')}
      </Text>
    );
  }

  const choices: Array<{ key: string; choice: DietUnitChoice; label: string }> = [
    ...servings.map(serving => ({
      key: `serving:${serving.id}`,
      choice: { unit: 'serving' as const, servingId: serving.id },
      label: serving.label,
    })),
    ...units.map(unit => ({ key: unit, choice: { unit }, label: unitLabel(unit, quantity) })),
  ];

  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('diet.unitPicker.title')} testID={testID}>
      {choices.map(({ key, choice, label }) => {
        const selected = sameChoice(value, choice);
        return (
          <Pressable
            key={key}
            testID={`${testID}-${key}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={label}
            disabled={disabled}
            onPress={() => onChange(choice)}
            style={[styles.chip, selected && styles.chipSelected, disabled && styles.disabled]}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
