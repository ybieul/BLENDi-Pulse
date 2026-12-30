// CP-R2 — Modo Passos no kit: pontos de passo (StepDots), "Passo N de M",
// o texto do passo, o botão Pulsar (com o contador) e Voltar / Avançar.
// Mesma navegação e o mesmo toque leve de antes.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { PulseAiRecipe } from '@blendi/shared';
import { borderRadius, fontSizes, fontWeights, fonts, lineHeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { PrimaryButton, SecondaryButton, StepDots } from '../surface';

export type StepModeViewStep = NonNullable<PulseAiRecipe['steps']>[number];

export interface StepModeViewProps {
  steps: StepModeViewStep[];
  onComplete: () => void;
}

export function StepModeView({ steps, onComplete }: StepModeViewProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const [stepIndex, setStepIndex] = useState(0);
  const [pulseTaps, setPulseTaps] = useState(0);

  const currentStep = steps[stepIndex];
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === steps.length - 1;

  const handleBack = () => {
    if (isFirstStep) return;
    setPulseTaps(0);
    setStepIndex((prev) => prev - 1);
  };

  const handleNext = () => {
    if (isLastStep) {
      onComplete();
      return;
    }
    setPulseTaps(0);
    setStepIndex((prev) => prev + 1);
  };

  const handlePulseTap = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPulseTaps((prev) => prev + 1);
  };

  const palette = colors.surface;
  const pulseCounter =
    currentStep.pulseCount !== undefined
      ? t('blend.pulseCounter', { current: pulseTaps, target: currentStep.pulseCount })
      : null;

  return (
    <View style={styles.container}>
      <StepDots total={steps.length} current={stepIndex} testID="blend-step-dots" />
      <Text style={[styles.counter, { color: colors.text.secondary }]}>
        {t('blend.stepCounter', { current: stepIndex + 1, total: steps.length })}
      </Text>

      <Text style={[styles.stepText, { color: colors.text.primary }]} accessibilityRole="header">
        {currentStep.text}
      </Text>

      {pulseCounter !== null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('blend.pulseButton')}
          accessibilityValue={{ text: pulseCounter }}
          onPress={() => {
            void handlePulseTap();
          }}
          style={({ pressed }) => [
            styles.pulseButton,
            { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder },
            pressed && styles.pressed,
          ]}
          testID="blend-pulse"
        >
          <Text style={[styles.pulseButtonLabel, { color: palette.accentText }]}>{t('blend.pulseButton')}</Text>
          <Text style={[styles.pulseCounter, { color: colors.text.secondary }]}>{pulseCounter}</Text>
        </Pressable>
      )}

      <View style={styles.navRow}>
        <SecondaryButton label={t('blend.stepBack')} onPress={handleBack} disabled={isFirstStep} style={styles.navButton} />
        <PrimaryButton label={t('blend.stepNext')} onPress={handleNext} style={styles.nextButton} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl,
  },
  counter: {
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontWeight: fontWeights.medium,
  },
  stepText: {
    fontFamily: fonts.display,
    fontSize: fontSizes['2xl'],
    fontWeight: fontWeights.bold,
    lineHeight: fontSizes['2xl'] * lineHeights.relaxed,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  pulseButton: {
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: surface.blend.pulseMinWidth,
    minHeight: sizes.touchTarget,
    borderRadius: borderRadius.full,
    borderWidth: sizes.hairline,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  pressed: { opacity: opacities.pressed },
  pulseButtonLabel: { fontFamily: fonts.body, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  pulseCounter: { fontFamily: fonts.body, fontSize: surface.type.caption },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    width: '100%',
  },
  navButton: { flex: 1 },
  nextButton: { flex: 1 },
});
