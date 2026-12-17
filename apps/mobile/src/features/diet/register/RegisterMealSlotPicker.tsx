// apps/mobile/src/features/diet/register/RegisterMealSlotPicker.tsx
// CP-N3.3 (Tarefa 6) — "Em qual refeição?" dos passos do "+" (Meus alimentos
// e Refeições salvas): os MEAL_SLOTS em chips (como o registro rápido), já com
// a sugerida marcada (pela hora local, ou pela refeição salva).

import { Pressable, Text, View } from 'react-native';
import { MEAL_SLOTS, type MealSlot } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useDietFormStyles } from '../components/useDietFormStyles';

export interface RegisterMealSlotPickerProps {
  value: MealSlot;
  onChange: (slot: MealSlot) => void;
  testID: string;
}

export function RegisterMealSlotPicker({ value, onChange, testID }: RegisterMealSlotPickerProps) {
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  return (
    <View>
      <Text style={form.label}>{t('register.diet.meal')}</Text>
      <View style={form.chips} accessibilityRole="radiogroup" accessibilityLabel={t('register.diet.meal')} testID={testID}>
        {MEAL_SLOTS.map(slot => {
          const selected = slot === value;
          return (
            <Pressable
              key={slot}
              testID={`${testID}-${slot}`}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={t(`diary.meals.${slot}`)}
              onPress={() => onChange(slot)}
              style={[form.chip, selected && form.chipSelected]}
            >
              <Text style={[form.chipText, selected && form.chipTextSelected]}>{t(`diary.meals.${slot}`)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
