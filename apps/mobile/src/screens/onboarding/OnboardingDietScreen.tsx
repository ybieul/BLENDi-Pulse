// apps/mobile/src/screens/onboarding/OnboardingDietScreen.tsx
// Passo do onboarding: restrições alimentares (depois do plano alimentar;
// em seguida, o consentimento de dados de saúde — CP-N3.4).
//
// Múltipla escolha (tocar marca e desmarca) entre dairy_free, vegan, nut_free
// e no_added_sugar. Pode continuar sem marcar nada — o botão deixa isso claro.
// As escolhas ficam no onboarding store e vão no PATCH final do
// OnboardingMacrosScreen; a Pulse AI e o Pantry Scanner aplicam pelo prompt.
//
// CP-B6: logo abaixo, a pergunta OPCIONAL "Você tem alguma alergia?" (os 8
// botões e o campo livre, AllergiesPicker). Pular = não marcar nada; vai no
// mesmo PATCH final só quando há alguma alergia.
//
// CP-R3 — visual do redesign: cards do kit, alergias no desenho do kit
// (appearance="surface", o mesmo da tela Alergias) e o botão fixo embaixo.

import { StyleSheet, Text, View } from 'react-native';

import { fontSizes, fonts, fontWeights, lineHeights, spacing, surface } from '@blendi/shared';
import { AllergiesPicker } from '../../components/allergies/AllergiesPicker';
import { PrimaryButton } from '../../components/surface';
import { DietaryPreferencesPicker } from '../../components/ui/DietaryPreferencesPicker';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { useOnboardingStore } from '../../store/onboarding.store';

type OnboardingDietScreenProps = {
  navigation: {
    navigate: (screen: 'OnboardingHealthConsent') => void;
  };
};

export function OnboardingDietScreen({ navigation }: OnboardingDietScreenProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const dietaryPreferences = useOnboardingStore((state) => state.dietaryPreferences);
  const toggleDietaryPreference = useOnboardingStore((state) => state.toggleDietaryPreference);
  const allergies = useOnboardingStore((state) => state.allergies);
  const setAllergies = useOnboardingStore((state) => state.setAllergies);

  const hasSelection = dietaryPreferences.length > 0;

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingDiet')}
      title={t('onboarding.diet.title')}
      subtitle={t('onboarding.diet.subtitle')}
      testID="onboarding-diet-screen"
      footer={(
        <PrimaryButton
          size="tall"
          label={hasSelection ? t('onboarding.continue') : t('onboarding.diet.continueNoRestrictions')}
          onPress={() => { navigation.navigate('OnboardingHealthConsent'); }}
          testID="onboarding-diet-continue"
        />
      )}
    >
      <DietaryPreferencesPicker selected={dietaryPreferences} onToggle={toggleDietaryPreference} />
      <View style={styles.allergySection} testID="onboarding-allergies-section">
        <Text style={[styles.allergyTitle, { color: colors.text.primary }]} accessibilityRole="header">
          {t('allergies.picker.title')}
        </Text>
        <Text style={[styles.allergySubtitle, { color: colors.text.secondary }]}>{t('allergies.picker.subtitle')}</Text>
        <AllergiesPicker value={allergies} onChange={setAllergies} appearance="surface" />
      </View>
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  allergySection: { gap: spacing.md, paddingTop: spacing.md },
  allergyTitle: {
    fontFamily: fonts.display,
    fontWeight: fontWeights.bold,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
  },
  allergySubtitle: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: fontSizes.md * lineHeights.normal },
});
