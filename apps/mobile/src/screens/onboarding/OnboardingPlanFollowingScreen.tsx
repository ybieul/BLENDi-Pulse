// apps/mobile/src/screens/onboarding/OnboardingPlanFollowingScreen.tsx
// CP-N3.4 — Passo "Você segue um plano alimentar?" (Da nutricionista / O meu
// próprio / Não), logo depois do objetivo.
//
// A resposta fica no onboarding store (memória) e vai no PATCH final
// (planFollowing, OnboardingMacrosScreen). Ela decide o card "Cadastrar minha
// dieta agora" do fim e, com "Da nutricionista", a dieta nova já nasce com o
// autor nutricionista. Não vai para log; no analytics, só o valor da lista.
//
// CP-R3 — visual do mockup ("3 de 7"): OptionCard com quadrado de ícone
// (N rosa, M âmbar, — azul) e o "Continuar" fixo embaixo.

import { StyleSheet, View } from 'react-native';

import { PLAN_FOLLOWING_ANSWERS, spacing, type PlanFollowingAnswer, type SurfaceToneKey } from '@blendi/shared';
import { OptionCard, PrimaryButton, type AppIconName } from '../../components/surface';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { trackEvent } from '../../services/analytics.service';
import { useOnboardingStore } from '../../store/onboarding.store';

type OnboardingPlanFollowingScreenProps = {
  navigation: {
    navigate: (screen: 'OnboardingDiet') => void;
  };
};

const ANSWER_UI: Record<
  PlanFollowingAnswer,
  {
    titleKey: `onboardingPlan.${PlanFollowingAnswer}`;
    descKey: `onboardingPlan.${PlanFollowingAnswer}Desc`;
    icon: AppIconName;
    tone: SurfaceToneKey;
  }
> = {
  nutritionist: { titleKey: 'onboardingPlan.nutritionist', descKey: 'onboardingPlan.nutritionistDesc', icon: 'planNutritionist', tone: 'plum' },
  self: { titleKey: 'onboardingPlan.self', descKey: 'onboardingPlan.selfDesc', icon: 'planSelf', tone: 'amber' },
  none: { titleKey: 'onboardingPlan.none', descKey: 'onboardingPlan.noneDesc', icon: 'planNone', tone: 'blue' },
};

export function OnboardingPlanFollowingScreen({ navigation }: OnboardingPlanFollowingScreenProps) {
  const { t } = useAppTranslation();
  const planFollowing = useOnboardingStore((state) => state.planFollowing);
  const setPlanFollowing = useOnboardingStore((state) => state.setPlanFollowing);

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingPlanFollowing')}
      title={t('onboardingPlan.title')}
      subtitle={t('onboardingPlan.subtitle')}
      testID="onboarding-plan-screen"
      footer={(
        <PrimaryButton
          size="tall"
          label={t('onboarding.continue')}
          disabled={planFollowing === null}
          onPress={() => {
            // PostHog: só a resposta (lista fechada do shared), no "Continuar".
            if (planFollowing !== null) trackEvent('onboarding_diet_answer', { answer: planFollowing });
            navigation.navigate('OnboardingDiet');
          }}
          testID="onboarding-plan-continue"
        />
      )}
    >
      <View style={styles.cardList} accessibilityRole="radiogroup">
        {PLAN_FOLLOWING_ANSWERS.map((answer) => {
          const ui = ANSWER_UI[answer];
          return (
            <OptionCard
              key={answer}
              testID={`plan-following-${answer}`}
              role="button"
              title={t(ui.titleKey)}
              description={t(ui.descKey)}
              icon={ui.icon}
              iconTone={ui.tone}
              selected={planFollowing === answer}
              onPress={() => { setPlanFollowing(answer); }}
            />
          );
        })}
      </View>
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  cardList: { gap: spacing.lg },
});
