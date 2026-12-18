// apps/mobile/src/screens/onboarding/OnboardingPlanFollowingScreen.tsx
// CP-N3.4 — Passo "Você segue um plano alimentar?" (Da nutricionista / O meu
// próprio / Não), logo depois do objetivo.
//
// A resposta fica no onboarding store (memória) e vai no PATCH final
// (planFollowing, OnboardingMacrosScreen). Ela decide o card "Cadastrar minha
// dieta agora" do fim e, com "Da nutricionista", a dieta nova já nasce com o
// autor nutricionista. Não vai para log; no analytics, só o valor da lista.

import { StyleSheet, Text, View, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

import { fontSizes, fonts, lineHeights, PLAN_FOLLOWING_ANSWERS, sizes, spacing } from '@blendi/shared';
import type { PlanFollowingAnswer } from '@blendi/shared';
import { AuthButton } from '../../components/ui/AuthButton';
import { OnboardingLayout } from '../../components/ui/OnboardingLayout';
import { SelectionCard } from '../../components/ui/SelectionCard';
import { useOnboardingEntryAnimation } from '../../features/onboarding/useOnboardingEntryAnimation';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { trackEvent } from '../../services/analytics.service';
import { useOnboardingStore } from '../../store/onboarding.store';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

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
    iconName: IoniconName;
  }
> = {
  nutritionist: { titleKey: 'onboardingPlan.nutritionist', descKey: 'onboardingPlan.nutritionistDesc', iconName: 'medkit-outline' },
  self: { titleKey: 'onboardingPlan.self', descKey: 'onboardingPlan.selfDesc', iconName: 'create-outline' },
  none: { titleKey: 'onboardingPlan.none', descKey: 'onboardingPlan.noneDesc', iconName: 'close-circle-outline' },
};

export function OnboardingPlanFollowingScreen({ navigation }: OnboardingPlanFollowingScreenProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const planFollowing = useOnboardingStore((state) => state.planFollowing);
  const setPlanFollowing = useOnboardingStore((state) => state.setPlanFollowing);
  const { opacity, translateY } = useOnboardingEntryAnimation();

  const styles = StyleSheet.create({
    container: {
      flex: 1,
    },
    topContent: {
      gap: spacing.lg,
    },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes['4xl'],
      lineHeight: fontSizes['4xl'] * lineHeights.tight,
    },
    subtitle: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      lineHeight: fontSizes.md * lineHeights.normal,
    },
    cardList: {
      gap: spacing.md,
      paddingTop: spacing.sm,
    },
  });

  return (
    <Animated.View style={[styles.container, { opacity, transform: [{ translateY }] }]}>
      <OnboardingLayout
        step={onboardingStepOf('OnboardingPlanFollowing')}
        topContent={(
          <View style={styles.topContent}>
            <Text style={styles.title} accessibilityRole="header">{t('onboardingPlan.title')}</Text>
            <Text style={styles.subtitle}>{t('onboardingPlan.subtitle')}</Text>
            <View style={styles.cardList} accessibilityRole="radiogroup">
              {PLAN_FOLLOWING_ANSWERS.map((answer) => {
                const ui = ANSWER_UI[answer];
                return (
                  <SelectionCard
                    key={answer}
                    testID={`plan-following-${answer}`}
                    title={t(ui.titleKey)}
                    subtitle={t(ui.descKey)}
                    icon={<Ionicons name={ui.iconName} size={sizes.iconLg} color={colors.text.primary} />}
                    selected={planFollowing === answer}
                    onPress={() => { setPlanFollowing(answer); }}
                  />
                );
              })}
            </View>
          </View>
        )}
        bottomContent={(
          <AuthButton
            disabled={planFollowing === null}
            onPress={() => {
              // PostHog: só a resposta (lista fechada do shared), no "Continuar".
              if (planFollowing !== null) trackEvent('onboarding_diet_answer', { answer: planFollowing });
              navigation.navigate('OnboardingDiet');
            }}
          >
            {t('onboarding.continue')}
          </AuthButton>
        )}
      />
    </Animated.View>
  );
}
