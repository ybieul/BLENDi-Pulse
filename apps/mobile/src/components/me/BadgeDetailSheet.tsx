// Detalhe da conquista (Perfil): medalha, descrição, as três faixas e a
// barra até a próxima.
//
// CP-R2: aparência do kit (folha, alça, medalha do BadgeMedal, cores de
// colors.surface). A lógica e a animação são as de antes, com os valores em
// surface.motion. O ícone sai do mapa único (badgeIconOf), não do nome
// guardado no dado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { borderRadius, colors, fontWeights, fonts, spacing, surface, type Colors } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { BadgeStage, UserBadge } from '../../utils/badges.utils';
import type { TranslationKey } from '../../locales/i18n';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { badgeIconOf } from '../../features/me/badgeIcons';
import { AppIcon, MedalArt, SheetHandle, sheetStyles } from '../surface';

const BRONZE_COLOR = colors.badgeTier.bronzeIcon;
const SILVER_COLOR = colors.badgeTier.silverIcon;
const GOLD_COLOR = colors.badgeTier.goldIcon;
const motion = surface.motion;

export interface BadgeDetailSheetProps {
  badge: UserBadge | null;
  onClose: () => void;
}

function getStageLabelKey(stage: UserBadge['currentStage'] | BadgeStage['stage']): TranslationKey {
  switch (stage) {
    case 'bronze':
      return 'me.badges.bronze';
    case 'silver':
      return 'me.badges.silver';
    case 'gold':
      return 'me.badges.gold';
    default:
      return 'me.badges.locked';
  }
}

function getStageColor(stage: BadgeStage['stage'], themeColors: Colors): string {
  switch (stage) {
    case 'bronze':
      return BRONZE_COLOR;
    case 'silver':
      return SILVER_COLOR;
    case 'gold':
      return GOLD_COLOR;
    default:
      return themeColors.text.secondary;
  }
}

function getNextLockedStage(stages: BadgeStage[]): BadgeStage | null {
  return stages.find(stage => !stage.unlocked) ?? null;
}

function getEstimatedRemainingRequirement(nextLockedStage: BadgeStage, progress: number): number {
  const estimatedCurrentValue = Math.max(
    0,
    Math.min(nextLockedStage.requirement, Math.round(nextLockedStage.requirement * progress))
  );

  return Math.max(0, nextLockedStage.requirement - estimatedCurrentValue);
}

export function BadgeDetailSheet({ badge, onClose }: BadgeDetailSheetProps) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const palette = colors.surface;

  const { height } = useWindowDimensions();
  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const progressAnimation = useRef(new Animated.Value(0)).current;

  const [isMounted, setIsMounted] = useState(badge !== null);
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);
  const [renderBadge, setRenderBadge] = useState<UserBadge | null>(badge);
  const [progressTrackWidth, setProgressTrackWidth] = useState(0);

  const visible = badge !== null;

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

  useEffect(() => {
    if (badge) {
      setRenderBadge(badge);
    }
  }, [badge]);

  useEffect(() => {
    if (visible) {
      setIsMounted(true);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: motion.sheetInMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(translateY, { toValue: 0, ...motion.sheetSpring, useNativeDriver: true }),
      ]).start();

      return undefined;
    }

    const animation = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: motion.sheetOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: height,
        duration: motion.sheetSlideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        setIsMounted(false);
      }
    });

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, translateY, visible]);

  const nextLockedStage = useMemo(
    () => (renderBadge && renderBadge.stages.length === 3 ? getNextLockedStage(renderBadge.stages) : null),
    [renderBadge]
  );

  useEffect(() => {
    if (!visible || !renderBadge || !nextLockedStage) {
      progressAnimation.setValue(0);
      return;
    }

    progressAnimation.setValue(0);

    const animation = Animated.timing(progressAnimation, {
      toValue: renderBadge.progress,
      duration: motion.badgeSheetBarMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    animation.start();

    return () => {
      animation.stop();
    };
  }, [nextLockedStage, progressAnimation, renderBadge, visible]);

  if (!isMounted || !renderBadge) {
    return null;
  }

  const translateKey = (key: TranslationKey, options?: Record<string, unknown>) => (
    t(key, options)
  );

  const isEarlyAdopterBadge = renderBadge.id === 'early_adopter';
  const shouldShowStageProgression = renderBadge.stages.length === 3;
  const remainingRequirement = nextLockedStage
    ? getEstimatedRemainingRequirement(nextLockedStage, renderBadge.progress)
    : 0;
  const remainingRequirementLabel = nextLockedStage
    ? translateKey(nextLockedStage.requirementKey, { count: remainingRequirement })
    : '';
  const nextStageLabel = nextLockedStage
    ? translateKey(getStageLabelKey(nextLockedStage.stage))
    : '';
  const progressFillColor = nextLockedStage
    ? getStageColor(nextLockedStage.stage, colors)
    : colors.brand.pulse;
  const progressTranslateX = progressAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [-progressTrackWidth / 2, 0],
  });

  const description = isEarlyAdopterBadge
    ? translateKey('me.badges.earlyAdopterDesc')
    : translateKey(renderBadge.descriptionKey);

  return (
    <Modal transparent visible={isMounted} animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID="badge-detail-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <Animated.View
          accessibilityViewIsModal
          testID="badge-detail-sheet"
          style={[
            sheetStyles.sheet,
            { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, paddingBottom: spacing['4xl'] },
            { transform: [{ translateY }] },
          ]}
        >
          <SheetHandle />

          <View style={styles.header}>
            <MedalArt tier={renderBadge.currentStage} icon={badgeIconOf(renderBadge)} size={surface.badgeSheet.medal} />
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text.primary }]}>
              {translateKey(renderBadge.titleKey)}
            </Text>
            <Text style={[styles.description, { color: colors.text.secondary }]}>{description}</Text>
          </View>

          {shouldShowStageProgression ? (
            <View style={[styles.progression, { backgroundColor: palette.inner }]}>
              <View style={styles.stagesRow}>
                {renderBadge.stages.map(stage => {
                  const stageLabel = translateKey(getStageLabelKey(stage.stage));
                  const requirement = translateKey(stage.requirementKey, { count: stage.requirement });
                  return (
                    <View
                      key={stage.stage}
                      style={styles.stageItem}
                      accessible
                      accessibilityLabel={`${stageLabel}, ${requirement}`}
                      accessibilityState={{ checked: stage.unlocked }}
                    >
                      <AppIcon
                        name={stage.unlocked ? 'checkCircle' : 'circleOutline'}
                        size={surface.badgeSheet.stageIcon}
                        color={stage.unlocked ? getStageColor(stage.stage, colors) : palette.textMuted}
                      />
                      <Text style={[styles.stageTitle, { color: colors.text.primary }]}>{stageLabel}</Text>
                      <Text style={[styles.stageRequirement, { color: palette.textMuted }]}>{requirement}</Text>
                    </View>
                  );
                })}
              </View>

              {nextLockedStage ? (
                <View style={styles.progressBarSection}>
                  <View
                    onLayout={(event) => {
                      setProgressTrackWidth(event.nativeEvent.layout.width);
                    }}
                    style={[styles.progressTrack, { backgroundColor: palette.track }]}
                  >
                    <Animated.View
                      style={[
                        styles.progressFill,
                        {
                          backgroundColor: progressFillColor,
                          transform: [{ translateX: progressTranslateX }, { scaleX: progressAnimation }],
                        },
                      ]}
                    />
                  </View>

                  <Text style={[styles.progressLabel, { color: colors.text.secondary }]}>
                    {translateKey('me.badges.progressLabel', {
                      count: remainingRequirementLabel,
                      stage: nextStageLabel,
                    })}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: spacing.md, paddingBottom: spacing.lg },
  title: {
    fontFamily: fonts.display,
    fontSize: surface.type.sheetTitle,
    lineHeight: surface.type.sheetTitleLineHeight,
    letterSpacing: surface.type.sheetTitleLetterSpacing,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  description: {
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
  progression: { borderRadius: surface.inner.radius, padding: surface.inner.padding, gap: spacing.lg, marginBottom: spacing.lg },
  stagesRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  stageItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  stageTitle: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
    fontWeight: fontWeights.medium,
    textAlign: 'center',
  },
  stageRequirement: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
  progressBarSection: { gap: spacing.sm },
  progressTrack: { height: surface.badgeSheet.barHeight, borderRadius: borderRadius.full, overflow: 'hidden' },
  progressFill: { ...StyleSheet.absoluteFillObject, borderRadius: borderRadius.full },
  progressLabel: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
});
