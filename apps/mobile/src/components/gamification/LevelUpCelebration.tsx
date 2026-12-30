import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, fonts, fontWeights, surface, surfaceShadows } from '@blendi/shared';

import { useAuthStore } from '../../store/auth.store';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { type LevelUpData, useGamificationStore } from '../../store/gamification.store';
import { generateAndShare } from '../../utils/shareCard.utils';
import {
  AchievementShareCard,
  type AchievementShareCardHandle,
} from '../shareCards/AchievementShareCard';
import type { TranslationKey } from '../../locales/i18n';
import { AppIcon } from '../surface';

// CP-R2: só tokens (surface.levelUp e surface.motion.levelUp*), os mesmos
// valores de antes; a animação não muda.
const LEVEL_UP = surface.levelUp;
const MOTION = surface.motion;
const PARTICLE_COUNT = LEVEL_UP.particleCount;
const PARTICLE_DISTANCE_Y = LEVEL_UP.particleDistanceY;
const PARTICLE_DISTANCE_X = LEVEL_UP.particleDistanceX;
const PARTICLE_DURATION = MOTION.levelUpParticleMs;
const PARTICLE_STAGGER = MOTION.levelUpParticleStaggerMs;
const SETTLE_DELAY = MOTION.levelUpSettleDelayMs;
const PARTICLE_START_DELAY = MOTION.levelUpParticleDelayMs;
const SHARE_START_DELAY = MOTION.levelUpShareDelayMs;
// Transparência embutida na própria cor, não na opacidade animada (ver nota
// no JSX do backdrop) — 0.82 deixa a tela de trás perceptível como pano de
// fundo escurecido, sem apagá-la por completo.
const OVERLAY_COLOR = colors.overlay.black[82];
const CARD_BORDER_COLOR = colors.decorative.levelUpCardBorder;
const CARD_SHADOW_COLOR = colors.overlay.black[100];
const PARTICLE_COLORS = [
  colors.brand.pulse,
  colors.overlay.warning[90],
  colors.overlay.success[80],
] as const;

type AnimationEndCallback = NonNullable<Parameters<Animated.CompositeAnimation['start']>[0]>;

type ParticleAnimationValues = {
  translateY: Animated.Value;
  translateX: Animated.Value;
  opacity: Animated.Value;
  scale: Animated.Value;
};

function createParticleAnimationValues(): ParticleAnimationValues {
  return {
    translateY: new Animated.Value(0),
    translateX: new Animated.Value(0),
    opacity: new Animated.Value(0),
    scale: new Animated.Value(0),
  };
}

function getParticleColor(index: number): string {
  return PARTICLE_COLORS[index % PARTICLE_COLORS.length] ?? colors.brand.pulse;
}

export function LevelUpCelebration() {
  const colors = useColors();
  const { t } = useAppTranslation();
  const authUser = useAuthStore((state) => state.user);
  const levelUpData = useGamificationStore((state) => state.levelUpData);
  const dismissLevelUp = useGamificationStore((state) => state.dismissLevelUp);

  const cardScale = useRef(new Animated.Value(0));
  const shareCardRef = useRef<AchievementShareCardHandle | null>(null);
  const particles = useRef(
    Array.from({ length: PARTICLE_COUNT }, () => createParticleAnimationValues())
  );

  const activeAnimationsRef = useRef<Animated.CompositeAnimation[]>([]);
  const settleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const particlesTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);
  const isShareQueuedRef = useRef(false);
  const closeCompletionActionRef = useRef<(() => void) | null>(null);
  const [pendingShareData, setPendingShareData] = useState<LevelUpData | null>(null);

  const clearOverlayTimers = useCallback(() => {
    if (settleTimeoutRef.current) {
      clearTimeout(settleTimeoutRef.current);
      settleTimeoutRef.current = null;
    }

    if (particlesTimeoutRef.current) {
      clearTimeout(particlesTimeoutRef.current);
      particlesTimeoutRef.current = null;
    }
  }, []);

  const clearShareTimer = useCallback(() => {
    if (shareTimeoutRef.current) {
      clearTimeout(shareTimeoutRef.current);
      shareTimeoutRef.current = null;
    }
  }, []);

  const stopAnimations = useCallback(() => {
    activeAnimationsRef.current.forEach((animation) => {
      animation.stop();
    });

    activeAnimationsRef.current = [];
  }, []);

  const resetAnimatedValues = useCallback(() => {
    cardScale.current.setValue(0);

    particles.current.forEach((particle) => {
      particle.translateY.setValue(0);
      particle.translateX.setValue(0);
      particle.opacity.setValue(0);
      particle.scale.setValue(0);
    });
  }, []);

  const startTrackedAnimation = useCallback(
    (animation: Animated.CompositeAnimation, onComplete?: AnimationEndCallback) => {
      activeAnimationsRef.current.push(animation);

      animation.start((result) => {
        activeAnimationsRef.current = activeAnimationsRef.current.filter(
          (trackedAnimation) => trackedAnimation !== animation
        );

        onComplete?.(result);
      });
    },
    []
  );

  const finishClose = useCallback(() => {
    stopAnimations();
    resetAnimatedValues();
    isClosingRef.current = false;
    dismissLevelUp();
    const completionAction = closeCompletionActionRef.current;
    closeCompletionActionRef.current = null;
    completionAction?.();
  }, [dismissLevelUp, resetAnimatedValues, stopAnimations]);

  // Fecha imediatamente — não há mais fade de opacidade pra esperar (ver
  // nota no JSX sobre opacity fixa em 1). finishClose() já cuida de parar
  // animações em andamento, resetar os valores e disparar onComplete.
  const handleClose = useCallback((onComplete?: () => void) => {
    if (levelUpData === null || isClosingRef.current) {
      return;
    }

    isClosingRef.current = true;
    closeCompletionActionRef.current = onComplete ?? null;
    clearOverlayTimers();
    finishClose();
  }, [clearOverlayTimers, finishClose, levelUpData]);

  const handleShareMoment = useCallback(() => {
    if (levelUpData === null || isClosingRef.current) {
      return;
    }

    isShareQueuedRef.current = true;
    setPendingShareData({
      newLevel: levelUpData.newLevel,
      newLevelNameKey: levelUpData.newLevelNameKey,
    });

    handleClose(() => {
      shareTimeoutRef.current = setTimeout(() => {
        shareTimeoutRef.current = null;

        void (async () => {
          await generateAndShare(shareCardRef);
          isShareQueuedRef.current = false;
          setPendingShareData(null);
        })();
      }, SHARE_START_DELAY);
    });
  }, [handleClose, levelUpData]);

  // Renderizado como View absoluta comum (ver JSX abaixo), não <Modal> —
  // mesma técnica do MissionCompletionToast. A opacidade do backdrop/card é
  // fixa (ver JSX); só a escala do card é animada aqui.
  useEffect(() => {
    if (levelUpData === null) {
      clearOverlayTimers();
      stopAnimations();
      resetAnimatedValues();
      isClosingRef.current = false;

      if (!isShareQueuedRef.current && closeCompletionActionRef.current === null) {
        clearShareTimer();
        setPendingShareData(null);
      }

      return undefined;
    }

    isClosingRef.current = false;
    clearOverlayTimers();
    stopAnimations();
    resetAnimatedValues();

    startTrackedAnimation(
      Animated.spring(cardScale.current, {
        toValue: LEVEL_UP.popScale,
        ...MOTION.levelUpPopSpring,
        useNativeDriver: true,
      })
    );

    settleTimeoutRef.current = setTimeout(() => {
      if (isClosingRef.current) {
        return;
      }

      startTrackedAnimation(
        Animated.spring(cardScale.current, {
          toValue: 1,
          ...MOTION.levelUpSettleSpring,
          useNativeDriver: true,
        })
      );
    }, SETTLE_DELAY);

    particlesTimeoutRef.current = setTimeout(() => {
      if (isClosingRef.current) {
        return;
      }

      particles.current.forEach((particle, index) => {
        const angle = (index * 2 * Math.PI) / PARTICLE_COUNT;

        particle.translateY.setValue(0);
        particle.translateX.setValue(0);
        particle.opacity.setValue(1);
        particle.scale.setValue(1);

        startTrackedAnimation(
          Animated.parallel([
            Animated.timing(particle.translateY, {
              toValue: PARTICLE_DISTANCE_Y,
              duration: PARTICLE_DURATION,
              delay: index * PARTICLE_STAGGER,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(particle.translateX, {
              toValue: Math.cos(angle) * PARTICLE_DISTANCE_X,
              duration: PARTICLE_DURATION,
              delay: index * PARTICLE_STAGGER,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(particle.opacity, {
              toValue: 0,
              duration: PARTICLE_DURATION,
              delay: index * PARTICLE_STAGGER,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(particle.scale, {
              toValue: LEVEL_UP.particleEndScale,
              duration: PARTICLE_DURATION,
              delay: index * PARTICLE_STAGGER,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ])
        );
      });
    }, PARTICLE_START_DELAY);

    return () => {
      clearOverlayTimers();
      if (!isShareQueuedRef.current) {
        clearShareTimer();
      }
      stopAnimations();
      isClosingRef.current = false;
    };
  }, [clearOverlayTimers, clearShareTimer, levelUpData, resetAnimatedValues, startTrackedAnimation, stopAnimations]);

  // Repõe, sem <Modal>, a interceptação do botão voltar do Android que
  // <Modal onRequestClose> fazia antes — agora via handleClose(), que anima
  // a saída (o onRequestClose antigo pulava direto para dismissLevelUp(),
  // sem animação, inconsistente com o toque fora do card).
  useEffect(() => {
    if (levelUpData === null) {
      return undefined;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });

    return () => {
      subscription.remove();
    };
  }, [handleClose, levelUpData]);

  if (levelUpData === null && pendingShareData === null) {
    return null;
  }

  const styles = StyleSheet.create({
    overlay: {
      ...StyleSheet.absoluteFillObject,
      zIndex: LEVEL_UP.layer,
      elevation: LEVEL_UP.layer,
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: OVERLAY_COLOR,
    },
    centerContent: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
    },
    card: {
      width: LEVEL_UP.cardWidth,
      padding: LEVEL_UP.padding,
      borderRadius: LEVEL_UP.radius,
      backgroundColor: colors.background.tertiary,
      borderWidth: LEVEL_UP.border,
      borderColor: CARD_BORDER_COLOR,
      alignItems: 'center',
      shadowColor: CARD_SHADOW_COLOR,
      ...surfaceShadows.levelUp,
    },
    closeButton: {
      position: 'absolute',
      top: LEVEL_UP.closeInset,
      right: LEVEL_UP.closeInset,
      width: LEVEL_UP.closeSize,
      height: LEVEL_UP.closeSize,
      alignItems: 'center',
      justifyContent: 'center',
    },
    levelNumber: {
      color: colors.brand.pulse,
      fontFamily: fonts.display,
      fontSize: LEVEL_UP.number,
      fontWeight: fontWeights.bold,
      letterSpacing: LEVEL_UP.numberLetterSpacing,
      textAlign: 'center',
    },
    levelName: {
      marginTop: LEVEL_UP.nameGap,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: LEVEL_UP.name,
      fontWeight: fontWeights.bold,
      textAlign: 'center',
    },
    levelUpTitle: {
      marginTop: LEVEL_UP.titleGap,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: LEVEL_UP.title,
      fontWeight: fontWeights.medium,
      textAlign: 'center',
      opacity: LEVEL_UP.titleOpacity,
    },
    shareButton: {
      marginTop: LEVEL_UP.shareGap,
      paddingVertical: LEVEL_UP.sharePaddingY,
      paddingHorizontal: LEVEL_UP.sharePaddingX,
    },
    shareButtonText: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: LEVEL_UP.shareFont,
      fontWeight: fontWeights.medium,
      textAlign: 'center',
    },
    particle: {
      position: 'absolute',
      top: '50%',
      left: '50%',
      width: LEVEL_UP.particle,
      height: LEVEL_UP.particle,
      borderRadius: LEVEL_UP.particle / 2,
      marginTop: -LEVEL_UP.particle / 2,
      marginLeft: -LEVEL_UP.particle / 2,
    },
  });

  return (
    <>
      {levelUpData ? (
        <Pressable
          accessibilityViewIsModal
          onPress={() => handleClose()}
          style={styles.overlay}
        >
          {/* View comum, não Animated — testes confirmaram que animar a
              opacidade do backdrop nunca converge de verdade no device real
              (trava num valor intermediário indefinidamente, independente de
              Modal, native driver ou timing). A transparência vem só do
              alpha embutido em OVERLAY_COLOR. */}
          <View style={styles.backdrop} />
          <View style={styles.centerContent}>
            {particles.current.map((particle, index) => (
              <Animated.View
                key={`level-up-particle-${index}`}
                style={[
                  styles.particle,
                  {
                    backgroundColor: getParticleColor(index),
                    opacity: particle.opacity,
                    transform: [
                      { translateY: particle.translateY },
                      { translateX: particle.translateX },
                      { scale: particle.scale },
                    ],
                  },
                ]}
              />
            ))}

            <Pressable onPress={() => {}}>
              {/* Sem opacity animada — mesmo motivo do backdrop acima.
                  O fundo do card já é opaco de propósito (precisa ser
                  sólido/legível); só a escala é animada. */}
              <Animated.View
                style={[
                  styles.card,
                  { transform: [{ scale: cardScale.current }] },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.actions.close')}
                  onPress={() => handleClose()}
                  style={styles.closeButton}
                  hitSlop={LEVEL_UP.closeHitSlop}
                >
                  <AppIcon name="close" size={LEVEL_UP.closeIcon} color={colors.text.primary} />
                </Pressable>

                <Text style={styles.levelNumber}>{levelUpData.newLevel}</Text>
                <Text style={styles.levelName}>
                  {t(levelUpData.newLevelNameKey as TranslationKey, { level: levelUpData.newLevel })}
                </Text>
                <Text style={styles.levelUpTitle}>{t('gamification.levelUpTitle')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleShareMoment}
                  // 44 pt de toque sem mudar o desenho (CP-R2, acessibilidade).
                  hitSlop={LEVEL_UP.closeHitSlop}
                  style={styles.shareButton}
                >
                  <Text style={styles.shareButtonText}>{t('share.shareMoment')}</Text>
                </Pressable>
              </Animated.View>
            </Pressable>
          </View>
        </Pressable>
      ) : null}

      {pendingShareData ? (
        <AchievementShareCard
          ref={shareCardRef}
          level={pendingShareData.newLevel}
          levelNameKey={pendingShareData.newLevelNameKey}
          user={{
            userId: authUser?.id,
            name: authUser?.name ?? '',
            hasProfilePhoto: authUser?.hasProfilePhoto ?? false,
            profilePhotoUpdatedAt: authUser?.profilePhotoUpdatedAt ?? null,
          }}
        />
      ) : null}
    </>
  );
}
