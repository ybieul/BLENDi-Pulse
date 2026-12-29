// Missão do dia na Home (CP-R1, redesign): uma linha num bloco interno com o
// anel de progresso, o título (riscado quando feita), o progresso e o XP.
// O anel usa a cor da série quando a missão é de proteína ou água e verde
// quando está feita. Os dados são os mesmos de antes (GET /daily-missions).
// CP-R1 (ajuste 1) — Volta a animação de conclusão: o bloco muda de cor, o
// ícone do anel troca (alvo → ✓) e o anel anda até o progresso novo
// (durações em surface.motion).
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, spacing, surface, textLines } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { DailyMissionItem } from '../../services/dailyMission.service';
import type { TranslationKey } from '../../locales/i18n';
import { AppIcon } from '../surface/icons';
import { ProgressRing } from '../surface/Progress';

interface MissionCardProps {
  mission: DailyMissionItem;
}

export function missionProgress(mission: Pick<DailyMissionItem, 'completed' | 'progress' | 'requirement'>): number {
  if (mission.completed) return 1;
  return Math.max(0, Math.min(mission.progress / Math.max(1, mission.requirement), 1));
}

export function MissionCard({ mission }: MissionCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const target = missionProgress(mission);

  // Estado 0 → 1 (pendente → feita): cor do bloco e troca do ícone.
  const doneState = useRef(new Animated.Value(mission.completed ? 1 : 0)).current;
  const iconState = useRef(new Animated.Value(mission.completed ? 1 : 0)).current;
  // O anel é SVG: o valor animado vira estado a cada quadro (só enquanto anda).
  const progressValue = useRef(new Animated.Value(target)).current;
  const [fraction, setFraction] = useState(target);

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(doneState, {
        toValue: mission.completed ? 1 : 0,
        duration: surface.motion.missionMs,
        easing: Easing.out(Easing.ease),
        useNativeDriver: false,
      }),
      Animated.timing(iconState, {
        toValue: mission.completed ? 1 : 0,
        duration: surface.motion.missionIconMs,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [doneState, iconState, mission.completed]);

  useEffect(() => {
    const id = progressValue.addListener(({ value }) => setFraction(value));
    const animation = Animated.timing(progressValue, {
      toValue: target,
      duration: surface.motion.missionMs,
      easing: Easing.out(Easing.ease),
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      progressValue.removeListener(id);
    };
  }, [progressValue, target]);

  const backgroundColor = doneState.interpolate({ inputRange: [0, 1], outputRange: [palette.inner, palette.missionDoneBg] });
  const pendingIconOpacity = iconState.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  const ringColor = mission.completed
    ? palette.missionDone
    : mission.type === 'hitProteinGoal'
      ? colors.dataviz.protein
      : mission.type === 'hitHydrationGoal'
        ? colors.dataviz.water
        : palette.tones.pink.fg;
  const title = t(mission.titleKey as TranslationKey);
  const progress = mission.completed
    ? t('missions.done')
    : t('missions.progressOf', { progress: mission.progress, requirement: mission.requirement });
  const xp = t('missions.xpReward', { xp: mission.xpReward });

  return (
    <View accessible accessibilityLabel={t('missions.rowA11y', { title, progress, xp })} testID={`mission-${mission.missionId}`}>
      <Animated.View style={[styles.row, { backgroundColor }]} testID={`mission-${mission.missionId}-block`}>
        <ProgressRing
          fraction={fraction}
          size={surface.ring.missionSize}
          stroke={surface.ring.missionStroke}
          track={palette.track}
          color={ringColor}
          testID={`mission-${mission.missionId}-ring`}
        >
          <View style={styles.iconSlot}>
            <Animated.View style={[styles.iconLayer, { opacity: pendingIconOpacity }]}>
              <AppIcon name="targets" size={surface.ring.missionIcon} color={ringColor} />
            </Animated.View>
            <Animated.View style={[styles.iconLayer, { opacity: iconState }]}>
              <AppIcon name="check" size={surface.ring.missionIcon} color={palette.missionDone} />
            </Animated.View>
          </View>
        </ProgressRing>
        <View style={styles.texts}>
          <Text
            numberOfLines={textLines.double}
            style={[
              styles.title,
              mission.completed && styles.done,
              { color: mission.completed ? palette.missionDoneText : colors.text.primary },
            ]}
          >
            {title}
          </Text>
          <Text style={[styles.progress, { color: colors.text.secondary }]} numberOfLines={textLines.single}>
            {progress}
          </Text>
        </View>
        <View style={[styles.xp, { backgroundColor: palette.xpBg }]}>
          <Text style={[styles.xpText, { color: palette.xpText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {xp}
          </Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    borderRadius: surface.inner.radius,
    padding: surface.inner.padding,
  },
  iconSlot: { width: surface.ring.missionIcon, height: surface.ring.missionIcon },
  iconLayer: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  done: { textDecorationLine: 'line-through' },
  progress: { fontFamily: fonts.body, fontSize: surface.type.caption },
  xp: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: surface.card.radius,
  },
  xpText: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
});
