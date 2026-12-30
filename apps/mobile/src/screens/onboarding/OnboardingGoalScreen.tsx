// apps/mobile/src/screens/onboarding/OnboardingGoalScreen.tsx
// Passo 2 do fluxo de onboarding: seleção do objetivo principal do usuário.
//
// O usuário escolhe entre Muscle, Wellness, Energy, Recovery ou Weight Loss.
// O CTA só fica habilitado após a seleção; ao confirmar, o valor é gravado no
// onboarding store e o fluxo avança para o plano alimentar (CP-N3.4). Weight
// Loss já grava weightGoal 'lose' no store (setGoal, onboarding.store.ts).
//
// CP-R3 — visual do mockup: OptionCard com quadrado de ícone e rádio, e o
// "Continuar" fixo embaixo (OnboardingStepLayout).

import { StyleSheet, View } from 'react-native';
import { spacing, type SurfaceToneKey, type UserGoal } from '@blendi/shared';

import { OptionCard, PrimaryButton, type AppIconName } from '../../components/surface';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { useOnboardingStore } from '../../store/onboarding.store';

type OnboardingGoalScreenProps = {
  navigation: {
    navigate: (screen: 'OnboardingPlanFollowing') => void;
  };
};

const GOALS: ReadonlyArray<{
  key: UserGoal;
  titleKey: `onboarding.goal${UserGoal}`;
  descKey: `onboarding.goal${UserGoal}Desc`;
  icon: AppIconName;
  tone: SurfaceToneKey;
}> = [
  { key: 'Muscle', titleKey: 'onboarding.goalMuscle', descKey: 'onboarding.goalMuscleDesc', icon: 'goalMuscle', tone: 'blue' },
  { key: 'Wellness', titleKey: 'onboarding.goalWellness', descKey: 'onboarding.goalWellnessDesc', icon: 'goalWellness', tone: 'pink' },
  { key: 'Energy', titleKey: 'onboarding.goalEnergy', descKey: 'onboarding.goalEnergyDesc', icon: 'goalEnergy', tone: 'amber' },
  { key: 'Recovery', titleKey: 'onboarding.goalRecovery', descKey: 'onboarding.goalRecoveryDesc', icon: 'goalRecovery', tone: 'plum' },
  { key: 'WeightLoss', titleKey: 'onboarding.goalWeightLoss', descKey: 'onboarding.goalWeightLossDesc', icon: 'goalWeightLoss', tone: 'green' },
];

export function OnboardingGoalScreen({ navigation }: OnboardingGoalScreenProps) {
  const { t } = useAppTranslation();
  const selectedGoal = useOnboardingStore((state) => state.selectedGoal);
  const setGoal = useOnboardingStore((state) => state.setGoal);

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingGoal')}
      title={t('onboarding.goal.title')}
      subtitle={t('onboarding.goal.subtitle')}
      testID="onboarding-goal-screen"
      footer={(
        <PrimaryButton
          size="tall"
          label={t('onboarding.continue')}
          disabled={selectedGoal === null}
          onPress={() => { navigation.navigate('OnboardingPlanFollowing'); }}
          testID="onboarding-goal-continue"
        />
      )}
    >
      <View style={styles.cardList}>
        {GOALS.map(({ key, titleKey, descKey, icon, tone }) => (
          <OptionCard
            key={key}
            testID={`onboarding-goal-${key}`}
            role="button"
            title={t(titleKey)}
            description={t(descKey)}
            icon={icon}
            iconTone={tone}
            selected={selectedGoal === key}
            onPress={() => { setGoal(key); }}
          />
        ))}
      </View>
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  cardList: { gap: spacing.lg },
});
