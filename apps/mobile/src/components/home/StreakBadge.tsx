// Card de streak da Home (CP-R1, redesign): chama num quadrado, o número de
// dias seguidos e os 7 dias da semana (segunda a domingo).
// • Os pontos saem só do streak que o app já tem (streakWeekDays, shared):
//   feito = cheio; hoje = degradê com brilho (contorno se ainda sem
//   registro); passado fora do streak e futuro = tracejado.
// • Estágios de antes mantidos: abaixo de 7 dias a chama fica mais apagada;
//   com 30+ ela gira devagar.
// O leitor de tela ouve um texto só (dias seguidos + dias da semana).

import { useEffect, useRef } from 'react';
import { Animated, Easing, InteractionManager, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import {
  fontWeights,
  fonts,
  spacing,
  streakWeekDays,
  surface,
  surfaceShadows,
  type LocalDate,
  type StreakWeekDayState,
} from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { localDateFormat } from '../../utils/localDateFormat';
import { AppIcon } from '../surface/icons';
import { SurfaceCard } from '../surface/SurfaceCard';

const { motion, streak } = surface;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const ACTIVE_STATES: ReadonlySet<StreakWeekDayState> = new Set(['done', 'todayDone']);

export interface StreakBadgeProps {
  streakDays: number;
  /** Hoje já tem registro (comida, blend, água ou suplemento). */
  todayActive: boolean;
  today: LocalDate;
}

export function StreakBadge({ streakDays, todayActive, today }: StreakBadgeProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t, locale } = useAppTranslation();
  const entryOpacity = useRef(new Animated.Value(0)).current;
  const entryScale = useRef(new Animated.Value(motion.streakEntryScale)).current;
  const rotation = useRef(new Animated.Value(0)).current;

  const isLegendaryStage = streakDays >= streak.legendaryDays;
  const week = streakWeekDays(streakDays, todayActive, today);
  const format = localDateFormat(locale);
  const activeCount = week.filter(day => ACTIVE_STATES.has(day.state)).length;

  useEffect(() => {
    let entryAnimation: Animated.CompositeAnimation | null = null;
    const interactionTask = InteractionManager.runAfterInteractions(() => {
      entryAnimation = Animated.parallel([
        Animated.timing(entryOpacity, {
          toValue: 1,
          duration: motion.streakEntryMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(entryScale, {
          toValue: 1,
          duration: motion.streakEntryMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      entryAnimation.start();
    });
    return () => {
      interactionTask.cancel();
      entryAnimation?.stop();
      entryOpacity.stopAnimation();
      entryScale.stopAnimation();
    };
  }, [entryOpacity, entryScale]);

  useEffect(() => {
    if (!isLegendaryStage) {
      rotation.stopAnimation();
      rotation.setValue(0);
      return;
    }
    rotation.setValue(0);
    const animation = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: motion.streakSpinMs,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    animation.start();
    return () => {
      animation.stop();
      rotation.stopAnimation();
    };
  }, [isLegendaryStage, rotation]);

  const rotationValue = rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const flameOpacity = streakDays >= streak.steadyDays ? 1 : streak.earlyOpacity;

  const flame = (
    <View style={[styles.flame, { backgroundColor: palette.streakBg }]}>
      <View style={{ opacity: flameOpacity }} testID="home-streak-flame">
        <AppIcon name="streak" size={surface.square.hero.icon} color={palette.streakFlame} />
      </View>
    </View>
  );

  return (
    <Animated.View style={{ opacity: entryOpacity, transform: [{ scale: entryScale }] }}>
      <SurfaceCard style={styles.card} testID="home-streak-card">
        {isLegendaryStage ? <Animated.View style={{ transform: [{ rotate: rotationValue }] }}>{flame}</Animated.View> : flame}

        <View
          style={styles.body}
          accessible
          accessibilityLabel={t('home.streakWeekA11y', { days: streakDays, active: activeCount, total: week.length })}
        >
          <View style={styles.countRow}>
            <Text style={[styles.count, { color: colors.text.primary }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {streakDays}
            </Text>
            <Text style={[styles.label, { color: colors.text.primary }]} numberOfLines={1}>
              {t('home.dayStreak')}
            </Text>
          </View>

          <View style={styles.week}>
            {week.map(day => {
              const isToday = day.state === 'today' || day.state === 'todayDone';
              return (
                <View key={day.localDate} style={styles.day} testID={`home-streak-day-${day.state}`}>
                  {day.state === 'todayDone' ? (
                    <LinearGradient
                      colors={palette.streakToday.colors}
                      start={GRADIENT_START}
                      end={GRADIENT_END}
                      style={[styles.dot, styles.todayGlow, { shadowColor: palette.streakTodayGlow }]}
                    />
                  ) : (
                    <View
                      style={[
                        styles.dot,
                        day.state === 'done'
                          ? { backgroundColor: palette.streakDone }
                          : [styles.dashed, { borderColor: isToday ? palette.streakDone : palette.dashed }],
                      ]}
                    />
                  )}
                  <Text
                    style={[styles.weekday, isToday && styles.weekdayToday, { color: colors.text.secondary }]}
                    maxFontSizeMultiplier={surface.type.maxFontScale}
                  >
                    {format.weekdayInitial(day.localDate)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </SurfaceCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  flame: {
    width: surface.square.hero.size,
    height: surface.square.hero.size,
    borderRadius: surface.square.hero.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, minWidth: 0, gap: spacing.md },
  countRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  count: {
    fontFamily: fonts.display,
    fontSize: surface.type.streakNumber,
    lineHeight: surface.type.streakNumberLineHeight,
    fontWeight: fontWeights.extrabold,
  },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  week: { flexDirection: 'row', gap: surface.week.gap },
  day: { alignItems: 'center', gap: spacing.sm },
  dot: { width: surface.week.dot, height: surface.week.dot, borderRadius: surface.week.dot / 2 },
  dashed: { borderWidth: surface.stroke.dashed, borderStyle: 'dashed' },
  todayGlow: surfaceShadows.streakToday,
  weekday: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.medium },
  weekdayToday: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
});
