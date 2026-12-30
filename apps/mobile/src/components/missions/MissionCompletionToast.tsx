// "Missão concluída · +XP" no topo da Home: entra, fica 2 s e sai.
// CP-R9 — cores da paleta (verde da faixa "conectado", contraste testado),
// ícone pelo mapa, medidas e tempos pelos tokens (os mesmos valores de antes)
// e anúncio ao leitor de tela quando aparece.
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AppIcon } from '../surface/icons';

interface MissionCompletionToastProps {
  xpAmount: number;
  visible: boolean;
  onDismiss: () => void;
}

const motion = surface.motion;
const ENTRY_DURATION = motion.missionToastInMs;
const VISIBLE_DURATION = motion.missionToastVisibleMs;
const EXIT_DURATION = motion.missionToastOutMs;
const HIDDEN_TRANSLATE_Y = motion.missionToastOffset;

export function MissionCompletionToast({ xpAmount, visible, onDismiss }: MissionCompletionToastProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const message = t('home.missionComplete', { xp: xpAmount });
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(HIDDEN_TRANSLATE_Y)).current;
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const latestOnDismissRef = useRef(onDismiss);

  latestOnDismissRef.current = onDismiss;

  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current !== null) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }

      activeAnimationRef.current?.stop();
      activeAnimationRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hideTimeoutRef.current !== null) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }

    activeAnimationRef.current?.stop();
    activeAnimationRef.current = null;

    if (!visible) {
      opacity.setValue(0);
      translateY.setValue(HIDDEN_TRANSLATE_Y);
      return;
    }

    opacity.setValue(0);
    translateY.setValue(HIDDEN_TRANSLATE_Y);

    const enterAnimation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: ENTRY_DURATION,
        easing: Easing.out(Easing.back(1.5)),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: ENTRY_DURATION,
        easing: Easing.out(Easing.back(1.5)),
        useNativeDriver: true,
      }),
    ]);

    activeAnimationRef.current = enterAnimation;

    enterAnimation.start(({ finished }) => {
      if (!finished) {
        return;
      }

      hideTimeoutRef.current = setTimeout(() => {
        const exitAnimation = Animated.parallel([
          Animated.timing(opacity, {
            toValue: 0,
            duration: EXIT_DURATION,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: HIDDEN_TRANSLATE_Y,
            duration: EXIT_DURATION,
            useNativeDriver: true,
          }),
        ]);

        activeAnimationRef.current = exitAnimation;

        exitAnimation.start(({ finished: exitFinished }) => {
          activeAnimationRef.current = null;
          hideTimeoutRef.current = null;

          if (exitFinished) {
            latestOnDismissRef.current();
          }
        });
      }, VISIBLE_DURATION);
    });
  }, [onDismiss, opacity, translateY, visible]);

  useEffect(() => {
    if (visible) AccessibilityInfo.announceForAccessibility?.(message);
  }, [message, visible]);

  if (!visible) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.toast, { backgroundColor: palette.bannerOnline, opacity, transform: [{ translateY }] }]}
      testID="mission-completion-toast"
    >
      <View style={styles.content}>
        <AppIcon name="checkCircle" size={sizes.iconSm} color={palette.bannerText} />
        <Text numberOfLines={1} style={[styles.text, { color: palette.bannerText }]}>
          {message}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    top: surface.notice.missionToastTop,
    alignSelf: 'center',
    zIndex: surface.layers.missionToast,
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing['2xl'],
    paddingVertical: spacing.md,
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
});
