// apps/mobile/src/features/onboarding/OnboardingStepLayout.tsx
// CP-R3 — Casca de cada passo do onboarding no visual do mockup: voltar, barra
// de passos com "N de M" (pela ordem única em navigation/onboardingSteps.ts),
// título grande, subtítulo, conteúdo e o "Continuar" FIXO embaixo. Entra
// subindo (useOnboardingEntryAnimation). Substitui o OnboardingLayout.
//
// Voltar (igual ao OnboardingLayout de antes): `onBack` da tela, se houver; no
// primeiro passo volta para a entrada (AuthFlow) pelo navegador pai; senão,
// volta uma tela.
import type { ReactNode } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { FlowScreen, StepHeader } from '../../components/surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { ONBOARDING_FIRST_STEP, ONBOARDING_TOTAL_STEPS } from '../../navigation/onboardingSteps';
import { useOnboardingEntryAnimation } from './useOnboardingEntryAnimation';

type RootStackParamList = {
  AuthFlow: undefined;
  OnboardingFlow: undefined;
  AppFlow: undefined;
};

type RootParentNavigation = {
  reset: (state: { index: number; routes: Array<{ name: keyof RootStackParamList }> }) => void;
};

type OnboardingStepNavigation = {
  getParent: () => RootParentNavigation | undefined;
  canGoBack: () => boolean;
  goBack: () => void;
};

export interface OnboardingStepLayoutProps {
  /** Número do passo: use onboardingStepOf('<rota>') (navigation/onboardingSteps.ts). */
  step: number;
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  /** Fica fixo embaixo (o "Continuar" e, se houver, a segunda ação). */
  footer?: ReactNode;
  onBack?: () => void;
  testID?: string;
}

export function OnboardingStepLayout({ step, title, subtitle, children, footer, onBack, testID }: OnboardingStepLayoutProps) {
  const { t } = useAppTranslation();
  const navigation: OnboardingStepNavigation = useNavigation();
  const { opacity, translateY } = useOnboardingEntryAnimation();

  const handleGoBack = () => {
    if (onBack) {
      onBack();
      return;
    }

    if (step === ONBOARDING_FIRST_STEP) {
      const parentNavigation = navigation.getParent();
      if (parentNavigation) {
        parentNavigation.reset({ index: 0, routes: [{ name: 'AuthFlow' }] });
        return;
      }
    }

    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const counter = { current: step, total: ONBOARDING_TOTAL_STEPS };

  return (
    <Animated.View style={[styles.flex, { opacity, transform: [{ translateY }] }]}>
      <FlowScreen
        testID={testID}
        header={
          <StepHeader
            step={step}
            total={ONBOARDING_TOTAL_STEPS}
            countLabel={t('common.stepCount', counter)}
            progressAccessibilityLabel={t('common.stepCountA11y', counter)}
            onBack={handleGoBack}
            backAccessibilityLabel={t('common.actions.back')}
            testID="onboarding-step"
          />
        }
        title={title}
        subtitle={subtitle}
        footer={footer}
      >
        {children}
      </FlowScreen>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
