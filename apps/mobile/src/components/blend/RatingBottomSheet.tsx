// CP-R2 — Avaliação do blend com a aparência do kit (alça, título, cores do
// tema). Mesma animação e o mesmo fluxo: tocar numa estrela avalia e fecha;
// "Pular" fecha sem nota. As estrelas ganharam rótulo falado ("4 estrelas").
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors as tokenColors, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { AppIcon, SheetHandle, sheetStyles } from '../surface';

const MOTION = surface.motion;
const STAR_SELECTED_COLOR = tokenColors.rating.starFilled;

export interface RatingBottomSheetProps {
  visible: boolean;
  recipeName?: string;
  onRate: (rating: number) => void;
  onSkip: () => void;
}

export function RatingBottomSheet({
  visible,
  recipeName,
  onRate,
  onSkip,
}: RatingBottomSheetProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const starScales = useRef(Array.from({ length: surface.blend.stars }, () => new Animated.Value(1))).current;

  const [isMounted, setIsMounted] = useState(visible);
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);
  const [selectedRating, setSelectedRating] = useState(0);

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

  useEffect(() => {
    if (visible) {
      setIsMounted(true);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: MOTION.sheetInMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          ...MOTION.sheetSpring,
          useNativeDriver: true,
        }),
      ]).start();

      return undefined;
    }

    const animation = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: MOTION.sheetOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: height,
        duration: MOTION.sheetSlideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        setIsMounted(false);
        setSelectedRating(0);
      }
    });

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, translateY, visible]);

  const closeSheet = (callback: () => void) => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: MOTION.sheetOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: height,
        duration: MOTION.sheetSlideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (!finished) {
        return;
      }

      setIsMounted(false);
      setSelectedRating(0);
      callback();
    });
  };

  const handleRate = (rating: number) => {
    setSelectedRating(rating);

    const scale = starScales[rating - 1];

    Animated.sequence([
      Animated.spring(scale, {
        toValue: MOTION.starScale,
        ...MOTION.starSpringUp,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        ...MOTION.starSpringDown,
        useNativeDriver: true,
      }),
    ]).start();

    closeSheet(() => {
      onRate(rating);
    });
  };

  const handleSkip = () => {
    closeSheet(onSkip);
  };

  if (!isMounted) {
    return null;
  }

  const title = recipeName
    ? t('blend.rateYourBlendWithName', { recipeName })
    : t('blend.rateYourBlend');

  return (
    <Modal transparent visible={isMounted} animationType="none" statusBarTranslucent>
      <View style={sheetStyles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        <Animated.View
          accessibilityViewIsModal
          testID="blend-rating-sheet"
          style={[
            sheetStyles.sheet,
            styles.sheet,
            { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, transform: [{ translateY }] },
          ]}
        >
          <SheetHandle />
          {/* Mesmo estilo do título das folhas, centralizado como o resto. */}
          <Text style={[sheetStyles.title, styles.title, { color: colors.text.primary }]} accessibilityRole="header">
            {title}
          </Text>
          <Text style={[styles.subtitle, { color: colors.text.secondary }]}>{t('blend.howWasIt')}</Text>

          <View style={styles.starsRow}>
            {starScales.map((scale, index) => {
              const ratingValue = index + 1;
              const isSelected = ratingValue <= selectedRating;

              return (
                <Pressable
                  key={ratingValue}
                  accessibilityRole="button"
                  accessibilityLabel={t('blend.rateStar', { count: ratingValue })}
                  onPress={() => {
                    handleRate(ratingValue);
                  }}
                  style={styles.star}
                  testID={`blend-rate-${ratingValue}`}
                >
                  <Animated.View style={{ transform: [{ scale }] }}>
                    <AppIcon name="star" size={surface.blend.star} color={isSelected ? STAR_SELECTED_COLOR : palette.radioOff} />
                  </Animated.View>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={handleSkip}
            style={({ pressed }) => [styles.skipButton, pressed && { opacity: opacities.pressed }]}
            testID="blend-rate-skip"
          >
            <Text style={[styles.skipLabel, { color: colors.text.secondary }]}>{t('blend.skip')}</Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { alignItems: 'center', paddingBottom: spacing['4xl'] },
  title: { flex: 0, alignSelf: 'stretch', textAlign: 'center' },
  subtitle: { marginTop: spacing.sm, textAlign: 'center', fontFamily: fonts.body, fontSize: surface.type.body },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: surface.blend.starGap,
    marginTop: spacing['3xl'],
  },
  star: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  skipButton: {
    minHeight: sizes.touchTarget,
    justifyContent: 'center',
    marginTop: spacing['2xl'],
    paddingHorizontal: spacing.lg,
  },
  skipLabel: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
});
