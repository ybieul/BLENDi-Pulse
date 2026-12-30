// CP-R3 — Barra de passos ("N de M") e cabeçalho de passo (voltar + barra +
// contador), do onboarding e do cadastro. A conta dos passos é de quem usa
// (navigation/onboardingSteps.ts): aqui só se desenha.
// Não traduz: o contador ("3 de 7") e os rótulos falados chegam prontos.
import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { IconButton } from './IconButton';

export interface StepProgressProps {
  /** Passo atual (1…total). */
  step: number;
  total: number;
  /** Texto falado do progresso (ex.: "Passo 3 de 7"). */
  accessibilityLabel: string;
  testID?: string;
}

/** Segmentos: os feitos e o atual em `stepOn`, o resto em `stepOff`. */
export function StepProgress({ step, total, accessibilityLabel, testID }: StepProgressProps) {
  const palette = useColors().surface;
  const count = Math.max(1, Math.round(total));
  const current = Math.min(Math.max(1, Math.round(step)), count);
  return (
    <View
      testID={testID}
      style={styles.track}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 1, max: count, now: current }}
    >
      {Array.from({ length: count }, (_, index) => (
        <View
          key={index}
          testID={testID ? `${testID}-segment-${index + 1}` : undefined}
          style={[styles.segment, { backgroundColor: index < current ? palette.stepOn : palette.stepOff }]}
        />
      ))}
    </View>
  );
}

export interface StepHeaderProps {
  step: number;
  total: number;
  /** Contador visível ("3 de 7"). */
  countLabel: string;
  /** Texto falado da barra ("Passo 3 de 7"). */
  progressAccessibilityLabel: string;
  onBack: () => void;
  backAccessibilityLabel: string;
  testID?: string;
}

export function StepHeader({
  step,
  total,
  countLabel,
  progressAccessibilityLabel,
  onBack,
  backAccessibilityLabel,
  testID,
}: StepHeaderProps) {
  const colors = useColors();
  return (
    <View style={styles.header} testID={testID}>
      <View style={styles.back}>
        <IconButton
          variant="ghost"
          icon="back"
          onPress={onBack}
          accessibilityLabel={backAccessibilityLabel}
          testID={testID ? `${testID}-back` : undefined}
        />
      </View>
      <View style={styles.progress}>
        <StepProgress
          step={step}
          total={total}
          accessibilityLabel={progressAccessibilityLabel}
          testID={testID ? `${testID}-progress` : undefined}
        />
      </View>
      {/* O contador repete a barra: o leitor já ouve o progresso nela. */}
      <Text
        accessible={false}
        importantForAccessibility="no"
        style={[styles.count, { color: colors.text.secondary }]}
        maxFontSizeMultiplier={surface.type.maxFontScale}
        testID={testID ? `${testID}-count` : undefined}
      >
        {countLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  // O voltar tem 44 pt; puxa para a borda da tela como no mockup.
  back: { marginLeft: -spacing.md },
  progress: { flex: 1 },
  track: { flexDirection: 'row', gap: surface.stepper.gap },
  segment: { flex: 1, height: surface.stepper.segmentHeight, borderRadius: borderRadius.full },
  count: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
