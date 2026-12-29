import { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';

import {
  fonts,
  fontSizes,
  fontWeights,
  lineHeights,
  opacities,
  sizes,
  spacing,
  surface,
} from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { SupplementStackRow } from '../../features/diary/supplementQueue.utils';
import { AppIcon } from '../surface/icons';

// CP-R1 — check quadrado do kit (mockup Diário): 26 pt + hitSlop = 44+ de toque.
const CHECK_CIRCLE_SIZE = surface.square.xs.size;
const CHECK_CIRCLE_RADIUS = surface.square.xs.radius;
const CHECK_CIRCLE_BORDER_WIDTH = surface.stroke.radio;
const ITEM_HEIGHT = spacing['7xl'];
const ITEM_PADDING = spacing.lg + spacing.xs;
const CHECK_ICON_SIZE = sizes.iconSm;
const COUNT_INSIDE_SIZE = sizes.iconXs;
/** CP-N4.2 — medidas do texto em tokens (antes, números soltos). */
const NAME_LINE_HEIGHT = Math.round(fontSizes.md * lineHeights.tight);
const META_LINE_HEIGHT = Math.round(fontSizes.xs * lineHeights.normal);
const FULL_OPACITY = 1;
const LONG_PRESS_DELAY_MS = 220;
const TOGGLE_ANIMATION_DURATION_MS = 200;
const RIGHT_ZONE_WIDTH = 64;
const PROGRESS_SCALE = 1.12;

function triggerLightHaptic() {
  if (Platform.OS === 'web') {
    return;
  }

  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

const TIMING_TRANSLATION_KEYS = {
  morning: 'track.timingMorning',
  preWorkout: 'track.timingPreWorkout',
  postWorkout: 'track.timingPostWorkout',
  evening: 'track.timingEvening',
  withMeal: 'track.timingWithMeal',
} as const;

export interface SupplementCheckItemProps {
  /** CP-N4.2 — com `pendingSync`: há toque esperando internet (nuvem). */
  supplement: SupplementStackRow;
  onIncrement: () => void;
  onDecrement: () => void;
  /** `isPending` da mutation compartilhada de progresso — desabilita o check enquanto uma chamada está em voo. */
  isCheckPending?: boolean;
}

export function SupplementCheckItem({
  supplement,
  onIncrement,
  onDecrement,
  isCheckPending = false,
}: SupplementCheckItemProps) {
  const colors = useColors();
  // CP-R1 — bloco interno do kit; marcado = fundo e check da marcação.
  const palette = colors.surface;
  const CONTAINER_BACKGROUND = palette.inner;
  const CONTAINER_BORDER = palette.divider;
  const UNCHECKED_BORDER = palette.radioOff;

  const { t } = useAppTranslation();
  const rawDailyTargetCount = (supplement as { dailyTargetCount?: unknown }).dailyTargetCount;
  const dailyTargetCount =
    typeof rawDailyTargetCount === 'number'
    && Number.isSafeInteger(rawDailyTargetCount)
    && rawDailyTargetCount >= 1
      ? rawDailyTargetCount
      : 1;
  const rawConsumedTodayCount = (supplement as { consumedTodayCount?: unknown }).consumedTodayCount;
  const fallbackConsumedTodayCount = supplement.checkedToday === true ? dailyTargetCount : 0;
  const normalizedConsumedTodayCount =
    typeof rawConsumedTodayCount === 'number' && Number.isFinite(rawConsumedTodayCount)
      ? Math.floor(rawConsumedTodayCount)
      : fallbackConsumedTodayCount;
  const consumedTodayCount =
    normalizedConsumedTodayCount <= 0
      ? 0
      : normalizedConsumedTodayCount >= dailyTargetCount
        ? dailyTargetCount
        : normalizedConsumedTodayCount;
  const progressRatio = consumedTodayCount / dailyTargetCount;
  const isComplete = consumedTodayCount >= dailyTargetCount;
  const progressValue = useRef(new Animated.Value(progressRatio)).current;
  const progressScale = useRef(new Animated.Value(1)).current;
  const hasMounted = useRef(false);
  const previousConsumedCountRef = useRef(consumedTodayCount);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      progressValue.setValue(progressRatio);
      progressScale.setValue(1);
      previousConsumedCountRef.current = consumedTodayCount;
      return;
    }

    Animated.timing(progressValue, {
      toValue: progressRatio,
      duration: TOGGLE_ANIMATION_DURATION_MS,
      useNativeDriver: false,
    }).start();

    if (consumedTodayCount > previousConsumedCountRef.current) {
      Animated.sequence([
        Animated.spring(progressScale, {
          toValue: PROGRESS_SCALE,
          stiffness: 320,
          damping: 18,
          mass: 0.45,
          useNativeDriver: false,
        }),
        Animated.spring(progressScale, {
          toValue: 1,
          stiffness: 300,
          damping: 20,
          mass: 0.45,
          useNativeDriver: false,
        }),
      ]).start();
    }

    previousConsumedCountRef.current = consumedTodayCount;

    return () => {
      progressScale.stopAnimation();
    };
  }, [consumedTodayCount, progressRatio, progressScale, progressValue]);

  const handleIncrement = () => {
    if (consumedTodayCount >= dailyTargetCount) {
      return;
    }

    triggerLightHaptic();
    onIncrement();
  };

  const handleDecrement = () => {
    if (consumedTodayCount <= 0) {
      return;
    }

    triggerLightHaptic();
    onDecrement();
  };

  const timingLabel = t(TIMING_TRANSLATION_KEYS[supplement.timing]);
  const progressLabel = `${consumedTodayCount}/${dailyTargetCount}`;

  const styles = StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: ITEM_HEIGHT,
      borderRadius: surface.inner.radius,
      borderWidth: sizes.hairline,
      borderColor: CONTAINER_BORDER,
      backgroundColor: CONTAINER_BACKGROUND,
      padding: ITEM_PADDING,
    },
    leftZone: {
      width: CHECK_CIRCLE_SIZE,
      marginRight: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkPressable: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkCircle: {
      width: CHECK_CIRCLE_SIZE,
      height: CHECK_CIRCLE_SIZE,
      borderRadius: CHECK_CIRCLE_RADIUS,
      borderWidth: CHECK_CIRCLE_BORDER_WIDTH,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countInsideText: {
      color: palette.markedText,
      fontFamily: fonts.body,
      fontSize: COUNT_INSIDE_SIZE,
      fontWeight: fontWeights.bold,
    },
    contentZone: {
      flex: 1,
      justifyContent: 'center',
      gap: spacing.xs,
    },
    nameText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
      lineHeight: NAME_LINE_HEIGHT,
    },
    metaText: {
      color: palette.textMuted,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.regular,
      lineHeight: META_LINE_HEIGHT,
    },
    rightZone: {
      width: RIGHT_ZONE_WIDTH,
      marginLeft: spacing.md,
      alignItems: 'flex-end',
      justifyContent: 'flex-end',
    },
    progressCountText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
      opacity: opacities.disabled,
    },
    progressCountTextPartial: {
      color: palette.accentText,
      opacity: FULL_OPACITY,
    },
    progressCountTextComplete: {
      color: palette.tones.green.fg,
      opacity: FULL_OPACITY,
    },
    rightRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
  });

  return (
    <View style={styles.container}>
      <View style={styles.leftZone}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            supplement.pendingSync
              ? `${supplement.name} ${progressLabel}. ${t('track.supplementPendingSync')}`
              : `${supplement.name} ${progressLabel}`
          }
          accessibilityHint={t('track.supplementCheckHint')}
          disabled={isCheckPending}
          hitSlop={spacing.md}
          delayLongPress={LONG_PRESS_DELAY_MS}
          onLongPress={handleDecrement}
          onPress={handleIncrement}
          style={styles.checkPressable}
        >
          <Animated.View
            style={[
              styles.checkCircle,
              {
                borderColor: progressValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: [UNCHECKED_BORDER, palette.markedBg],
                }),
                backgroundColor: progressValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['transparent', palette.markedBg],
                }),
                transform: [{ scale: progressScale }],
              },
            ]}
          >
            {isComplete ? (
              <AppIcon name="check" size={CHECK_ICON_SIZE} color={palette.markedText} />
            ) : consumedTodayCount > 0 ? (
              <Text style={styles.countInsideText}>{consumedTodayCount}</Text>
            ) : null}
          </Animated.View>
        </Pressable>
      </View>

      <View style={styles.contentZone}>
        <Text numberOfLines={1} style={styles.nameText}>
          {supplement.name}
        </Text>

        <Text numberOfLines={1} style={styles.metaText}>
          {`${supplement.dosage} · ${timingLabel}`}
        </Text>
      </View>

      <View style={[styles.rightZone, styles.rightRow]}>
        {supplement.pendingSync ? (
          <View
            testID={`supplement-pending-${supplement.supplementId}`}
            accessible
            accessibilityLabel={t('track.supplementPendingSync')}
          >
            <AppIcon name="offline" size={sizes.iconSm} color={palette.textMuted} />
          </View>
        ) : null}
        <Animated.Text
          numberOfLines={1}
          style={[
            styles.progressCountText,
            isComplete && styles.progressCountTextComplete,
            consumedTodayCount > 0 && !isComplete && styles.progressCountTextPartial,
            { transform: [{ scale: progressScale }] },
          ]}
        >
          {progressLabel}
        </Animated.Text>
      </View>
    </View>
  );
}