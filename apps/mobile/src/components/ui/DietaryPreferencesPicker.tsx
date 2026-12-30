// apps/mobile/src/components/ui/DietaryPreferencesPicker.tsx
// Múltipla escolha das 4 restrições alimentares (dairy_free, vegan, nut_free,
// no_added_sugar) + o alerta de que são preferências, não garantia para
// alergias. Fonte única das opções, dos textos (chaves onboarding.diet.*) e
// do alerta: usado pela tela de dieta do onboarding e pela tela "Minhas
// metas" — quem usa só decide o que acontece ao tocar num card.
//
// CP-R3 — cards do kit (OptionCard com a caixinha ✓ da múltipla escolha; o
// papel lido pelo leitor de tela é o mesmo de antes: botão com selecionado) e
// o alerta no InlineNotice.

import { StyleSheet, View } from 'react-native';

import { spacing, type DietaryPreference } from '@blendi/shared';

import { InlineNotice, OptionCard } from '../surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { TranslationKey } from '../../locales/i18n';

export const DIET_OPTIONS: ReadonlyArray<{
  key: DietaryPreference;
  titleKey: TranslationKey;
  descKey: TranslationKey;
}> = [
  { key: 'dairy_free', titleKey: 'onboarding.diet.dairyFree', descKey: 'onboarding.diet.dairyFreeDesc' },
  { key: 'vegan', titleKey: 'onboarding.diet.vegan', descKey: 'onboarding.diet.veganDesc' },
  { key: 'nut_free', titleKey: 'onboarding.diet.nutFree', descKey: 'onboarding.diet.nutFreeDesc' },
  { key: 'no_added_sugar', titleKey: 'onboarding.diet.noAddedSugar', descKey: 'onboarding.diet.noAddedSugarDesc' },
];

export interface DietaryPreferencesPickerProps {
  selected: readonly DietaryPreference[];
  onToggle: (preference: DietaryPreference) => void;
}

export function DietaryPreferencesPicker({ selected, onToggle }: DietaryPreferencesPickerProps) {
  const { t } = useAppTranslation();

  return (
    <View style={styles.root}>
      <View style={styles.cardList}>
        {DIET_OPTIONS.map(({ key, titleKey, descKey }) => (
          <OptionCard
            key={key}
            testID={`diet-option-${key}`}
            role="button"
            mark="check"
            title={t(titleKey)}
            description={t(descKey)}
            selected={selected.includes(key)}
            onPress={() => { onToggle(key); }}
          />
        ))}
      </View>
      <InlineNotice tone="info" text={t('onboarding.diet.disclaimer')} testID="diet-disclaimer" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.lg },
  cardList: { gap: spacing.md },
});
