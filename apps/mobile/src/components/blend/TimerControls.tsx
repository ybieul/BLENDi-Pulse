// CP-R2 — Controles do timer no kit, com o comportamento de antes:
// pronto/parado = −5 s, tempo, +5 s e "Iniciar"; batendo = "Parar"; no fim,
// nada. Os ±5 s ganharam rótulo falado (antes só tinham o ícone).
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { IconButton, PrimaryButton } from '../surface';
import type { TimerCircleStatus } from './TimerCircle';

const SECONDS_PER_MINUTE = 60;

export interface TimerControlsProps {
  status: TimerCircleStatus;
  duration: number;
  onAdjust: (deltaSeconds: 5 | -5) => void;
  onStart: () => void;
  onStop: () => void;
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function TimerControls({
  status,
  duration,
  onAdjust,
  onStart,
  onStop,
}: TimerControlsProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const handleAdjust = async (deltaSeconds: 5 | -5) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onAdjust(deltaSeconds);
  };

  if (status === 'completed') {
    return null;
  }

  if (status === 'running') {
    return (
      <View style={styles.container}>
        <PrimaryButton label={t('blend.stop')} icon="close" onPress={onStop} testID="blend-stop" />
      </View>
    );
  }

  const durationText = formatDuration(duration);

  return (
    <View style={styles.container}>
      <View style={styles.adjustRow}>
        <IconButton
          icon="remove"
          accessibilityLabel={t('blend.adjustMinus')}
          onPress={() => {
            void handleAdjust(-5);
          }}
          testID="blend-adjust-minus"
        />

        <Text
          style={[styles.durationLabel, { color: colors.text.primary }]}
          accessibilityLabel={t('blend.durationA11y', { value: durationText })}
          maxFontSizeMultiplier={surface.type.maxFontScale}
        >
          {durationText}
        </Text>

        <IconButton
          icon="add"
          accessibilityLabel={t('blend.adjustPlus')}
          onPress={() => {
            void handleAdjust(5);
          }}
          testID="blend-adjust-plus"
        />
      </View>

      <PrimaryButton label={t('blend.start')} icon="blend" onPress={onStart} testID="blend-start" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', gap: spacing.xl },
  adjustRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  durationLabel: {
    minWidth: surface.blend.durationMinWidth,
    textAlign: 'center',
    fontFamily: fonts.mono,
    fontSize: surface.type.stat,
    lineHeight: surface.type.statLineHeight,
    fontWeight: fontWeights.medium,
  },
});
