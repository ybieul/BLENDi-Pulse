// CP-R1 — redesign (mockup Diário): card do kit com "Água" e "x de y", os
// copos (cada um = 1/10 da meta, cheio de baixo para cima), os copos do dia
// (children: DiaryWaterEntries) e o botão "+250 ml" no tom da água. O
// gráfico dos últimos 7 dias continua embaixo, menor. Comportamento igual:
// o botão SEMPRE registra (quem recebe decide entre enviar e a fila), a
// confirmação "+250 ml" sobe e a nuvem riscada aparece sem internet.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { fonts, fontWeights, sizes, spacing, surface, QUICK_WATER_GLASS_ML } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useUnits } from '../../hooks/useUnits';
import { getDeviceTimezone } from '../../services/timezone.service';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import type { HydrationHistoryDailyBreakdownItem } from '../../services/hydration.service';
import { StaleDataIndicator } from '../ui/StaleDataIndicator';
import { AppIcon } from '../surface/icons';
import { SectionHeader } from '../surface/ScreenTitle';
import { SurfaceCard } from '../surface/SurfaceCard';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

const HISTORY_DAYS = 7;
const DROPS = Array.from({ length: surface.water.drops }, (_, index) => index);

export interface HydrationSectionProps {
  todayTotal: number;
  dailyTarget: number;
  onLogWater: () => void | Promise<void>;
  history7Days: HydrationHistoryDailyBreakdownItem[];
  dataUpdatedAt: number;
  /** `isPending` da mutation de log de água — desabilita o botão enquanto uma chamada está em voo. */
  isLogWaterPending?: boolean;
  /** CP-R1 — copos do dia (lista), dentro do card, acima do botão. */
  children?: ReactNode;
}

function clampProgress(current: number, target: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(target) || target <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(current / target, 1));
}

function getLocalDateKey(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function buildTrailingSevenDays(
  history: HydrationHistoryDailyBreakdownItem[],
  timezone: string,
): HydrationHistoryDailyBreakdownItem[] {
  const sortedHistory = [...history]
    .filter((item) => typeof item.date === 'string' && item.date.length > 0)
    .sort((left, right) => left.date.localeCompare(right.date));

  const latestDateKey = sortedHistory.at(-1)?.date ?? getLocalDateKey(new Date(), timezone);
  const latestDate = new Date(`${latestDateKey}T00:00:00.000Z`);
  const historyByDate = new Map(sortedHistory.map((item) => [item.date, item]));

  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const date = new Date(latestDate);
    date.setUTCDate(latestDate.getUTCDate() - (HISTORY_DAYS - 1 - index));
    const dateKey = date.toISOString().slice(0, 10);

    return historyByDate.get(dateKey) ?? {
      date: dateKey,
      totalMl: 0,
    };
  });
}

export function HydrationSection({
  todayTotal,
  dailyTarget,
  onLogWater,
  history7Days,
  dataUpdatedAt,
  isLogWaterPending = false,
  children,
}: HydrationSectionProps) {
  const colors = useColors();
  const palette = colors.surface;
  const water = palette.tones.water;

  const { t } = useAppTranslation();
  const { formatWeekdayShort } = useDateFormat();
  const { displayHydration } = useUnits();
  const userTimezone = useAuthStore((state) => state.user?.timezone);
  const historyTimezone = userTimezone ?? getDeviceTimezone();
  // CP-N2.3a: o MESMO critério da fila (isOfflineNow em offlineSubmit.utils):
  // desconectado OU internet inalcançável.
  const isOffline = useNetworkStore((state) => !state.isConnected || !state.isInternetReachable);
  const waterScale = useRef(new Animated.Value(1)).current;
  const waterConfirmationOpacity = useRef(new Animated.Value(0)).current;
  const waterConfirmationTranslateY = useRef(new Animated.Value(0)).current;
  const offlineIndicatorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showOfflineIndicator, setShowOfflineIndicator] = useState(false);
  const barAnimations = useRef(
    Array.from({ length: HISTORY_DAYS }, () => new Animated.Value(0))
  ).current;
  const hasMountedBars = useRef(false);

  const progress = clampProgress(todayTotal, dailyTarget);
  const progressText = t('home.hydrationBar', {
    current: displayHydration(todayTotal),
    target: displayHydration(dailyTarget),
  });
  const quickLogAmount = displayHydration(QUICK_WATER_GLASS_ML);
  const quickLogText = quickLogAmount === '—' ? quickLogAmount : `+${quickLogAmount}`;
  const isGoalReached = dailyTarget > 0 && todayTotal >= dailyTarget;
  const chartData = useMemo(
    () => buildTrailingSevenDays(history7Days, historyTimezone),
    [history7Days, historyTimezone]
  );
  const maxPeriodTotal = useMemo(
    () => Math.max(...chartData.map((item) => item.totalMl), 0),
    [chartData]
  );

  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;

    barAnimations.forEach((animatedValue) => {
      animatedValue.stopAnimation();
    });

    if (!hasMountedBars.current) {
      hasMountedBars.current = true;
      barAnimations.forEach((animatedValue) => {
        animatedValue.setValue(0);
      });
    }

    animation = Animated.parallel(
      chartData.map((item, index) => {
        const targetHeight = maxPeriodTotal > 0
          ? (item.totalMl / maxPeriodTotal) * surface.water.chartHeight
          : 0;

        return Animated.timing(barAnimations[index], {
          toValue: targetHeight,
          duration: surface.motion.levelBarMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        });
      })
    );

    animation.start();

    return () => {
      animation?.stop();
      barAnimations.forEach((animatedValue) => animatedValue.stopAnimation());
    };
  }, [barAnimations, chartData, maxPeriodTotal]);

  useEffect(() => {
    return () => {
      if (offlineIndicatorTimeoutRef.current) {
        clearTimeout(offlineIndicatorTimeoutRef.current);
      }

      waterScale.stopAnimation();
      waterConfirmationOpacity.stopAnimation();
      waterConfirmationTranslateY.stopAnimation();
    };
  }, [waterConfirmationOpacity, waterConfirmationTranslateY, waterScale]);

  const animateWaterConfirmation = (offlineFeedback: boolean) => {
    waterScale.stopAnimation();
    waterConfirmationOpacity.stopAnimation();
    waterConfirmationTranslateY.stopAnimation();

    if (offlineIndicatorTimeoutRef.current) {
      clearTimeout(offlineIndicatorTimeoutRef.current);
    }

    waterScale.setValue(1);
    waterConfirmationOpacity.setValue(1);
    waterConfirmationTranslateY.setValue(0);
    setShowOfflineIndicator(offlineFeedback);

    Animated.sequence([
      Animated.spring(waterScale, {
        toValue: surface.motion.waterIconScale,
        ...surface.motion.waterSpringUp,
        useNativeDriver: true,
      }),
      Animated.spring(waterScale, {
        toValue: 1,
        ...surface.motion.waterSpringDown,
        useNativeDriver: true,
      }),
    ]).start();

    Animated.parallel([
      Animated.timing(waterConfirmationOpacity, {
        toValue: 0,
        duration: surface.motion.waterConfirmMs,
        useNativeDriver: true,
      }),
      Animated.timing(waterConfirmationTranslateY, {
        toValue: -surface.motion.waterConfirmDistance,
        duration: surface.motion.waterConfirmMs,
        useNativeDriver: true,
      }),
    ]).start();

    offlineIndicatorTimeoutRef.current = setTimeout(() => {
      setShowOfflineIndicator(false);
      offlineIndicatorTimeoutRef.current = null;
    }, surface.motion.waterConfirmMs);
  };

  // CP-N2.3a: o botão SEMPRE registra. Quem decide entre enviar e guardar na
  // fila é quem recebe onLogWater (logWaterOrQueue no Diário), e o aviso
  // "Salvo — será enviado quando houver internet" vem de lá.
  // A nuvem riscada ao lado do "+250 ml" continua: diz que o copo foi
  // guardado no aparelho, sem impedir nada.
  const handleLogWater = () => {
    animateWaterConfirmation(isOffline);
    void onLogWater();
  };

  // Cada copo = 1/drops da meta: cheio, parcial (de baixo para cima) ou vazio.
  const dropFill = (index: number) => Math.max(0, Math.min(progress * surface.water.drops - index, 1));

  return (
    <SurfaceCard>
      <SectionHeader
        title={t('track.hydration')}
        right={
          <Text style={[styles.progressText, { color: palette.textMuted }]} numberOfLines={1}>
            {progressText}
          </Text>
        }
      />
      <View style={styles.staleIndicatorAnchor}>
        <StaleDataIndicator dataUpdatedAt={dataUpdatedAt} />
      </View>

      <View
        style={styles.drops}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${t('track.hydration')}. ${progressText}`}
        {...(dailyTarget > 0 && {
          accessibilityValue: { min: 0, max: dailyTarget, now: Math.max(0, Math.min(todayTotal, dailyTarget)) },
        })}
        testID="hydration-drops"
      >
        {DROPS.map((index) => {
          const fill = dropFill(index);
          return (
            <View key={index} style={[styles.drop, { backgroundColor: palette.track }]}>
              {fill > 0 ? (
                <View style={[styles.dropFill, { flex: fill, backgroundColor: water.fg }]} />
              ) : null}
            </View>
          );
        })}
      </View>

      {children}

      <View style={styles.actionRow}>
        <View style={styles.meta}>
          <Text style={[styles.metaLabel, { color: palette.textMuted }]}>{t('track.last7Days')}</Text>
          {isGoalReached ? (
            <Text style={[styles.goalReachedLabel, { color: palette.tones.green.fg }]}>{t('track.goalReached')}</Text>
          ) : null}
        </View>
        <Pressable
          testID="hydration-log-water"
          accessibilityRole="button"
          accessibilityLabel={`${t('track.logWater')} ${quickLogText}`}
          accessibilityState={{ disabled: isLogWaterPending }}
          disabled={isLogWaterPending}
          onPress={handleLogWater}
          hitSlop={LOG_HIT_SLOP}
          style={({ pressed }) => [styles.logButton, { backgroundColor: water.bg }, pressed && styles.pressed]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.waterConfirmation,
              {
                opacity: waterConfirmationOpacity,
                transform: [{ translateY: waterConfirmationTranslateY }],
              },
            ]}
          >
            <Text style={[styles.waterConfirmationText, { color: water.fg }]}>{quickLogText}</Text>
            {showOfflineIndicator ? (
              <AppIcon name="offline" size={sizes.iconXs} color={palette.textMuted} />
            ) : null}
          </Animated.View>
          <Animated.View style={{ transform: [{ scale: waterScale }] }}>
            <AppIcon name="water" size={sizes.iconSm} color={water.fg} />
          </Animated.View>
          <Text style={[styles.logButtonLabel, { color: water.fg }]}>{quickLogText}</Text>
        </Pressable>
      </View>

      <View style={styles.historyRow}>
        {chartData.map((item, index) => {
          const animatedHeight = barAnimations[index];
          const barColor = dailyTarget > 0 && item.totalMl >= dailyTarget ? palette.tones.green.fg : water.fg;

          return (
            <View key={item.date} style={styles.barColumn}>
              <Svg width={surface.water.chartBarWidth} height={surface.water.chartHeight}>
                <AnimatedRect
                  x={0}
                  width={surface.water.chartBarWidth}
                  rx={surface.water.chartBarRadius}
                  fill={barColor}
                  height={animatedHeight}
                  y={animatedHeight.interpolate({
                    inputRange: [0, surface.water.chartHeight],
                    outputRange: [surface.water.chartHeight, 0],
                  })}
                />
              </Svg>
              <Text style={[styles.barLabel, { color: palette.textMuted }]}>{formatWeekdayShort(item.date)}</Text>
            </View>
          );
        })}
      </View>
    </SurfaceCard>
  );
}

// Botão compacto (36 pt) + respiro = 44 pt de toque.
const LOG_HIT_SLOP = {
  top: (sizes.touchTarget - surface.button.compactHeight) / 2,
  bottom: (sizes.touchTarget - surface.button.compactHeight) / 2,
};

const styles = StyleSheet.create({
  progressText: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  staleIndicatorAnchor: { position: 'relative', minHeight: spacing.md },
  drops: { flexDirection: 'row', gap: spacing.sm },
  drop: {
    flex: 1,
    height: surface.water.dropHeight,
    borderRadius: surface.water.dropRadius,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  dropFill: { width: '100%' },
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  meta: { flex: 1, minWidth: 0, gap: spacing.xs },
  metaLabel: { fontFamily: fonts.body, fontSize: surface.type.caption },
  goalReachedLabel: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
  logButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: surface.button.compactHeight,
    paddingHorizontal: surface.button.compactPaddingX,
    borderRadius: surface.button.compactRadius,
    overflow: 'visible',
  },
  pressed: { transform: [{ scale: surface.motion.pressScale }] },
  logButtonLabel: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  waterConfirmation: {
    position: 'absolute',
    top: -spacing.lg,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  waterConfirmationText: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
  historyRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm },
  barColumn: { flex: 1, alignItems: 'center', gap: spacing.xs },
  barLabel: { fontFamily: fonts.body, fontSize: surface.type.caption },
});
