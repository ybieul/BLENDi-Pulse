// Folha do nível — abre pelo hero da Home e, no CP-R2, também pela linha do
// nível no hero do Perfil (a mesma folha).
//
// CP-R2: aparência do kit (folha, alça e cores de colors.surface; números
// pelos tokens). A animação de entrada e saída é a de antes, com os valores
// em surface.motion.
//
// Correção (CP-R2): a barra feita à mão animava de 0 a `progress` e a largura
// era interpolada até `${progress * 100}%`, então mostrava progress² (50% virava
// 25%). Agora a barra é o ProgressBar do kit, que recebe a fração pronta e anima
// de 0 até ela (levelDetailSheet.cpR2.test.tsx confere a largura final).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { calculateLevel, fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useGamificationStore } from '../../store/gamification.store';
import type { TranslationKey } from '../../locales/i18n';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { ProgressBar, SheetHandle, sheetStyles } from '../surface';

export interface LevelDetailSheetProps {
  visible: boolean;
  onClose: () => void;
}

const motion = surface.motion;

export function LevelDetailSheet({ visible, onClose }: LevelDetailSheetProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { height } = useWindowDimensions();
  const totalXP = useGamificationStore((state) => state.totalXP);

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  const [isMounted, setIsMounted] = useState(visible);
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);

  const levelInfo = useMemo(() => calculateLevel(totalXP), [totalXP]);
  const nextLevelInfo = useMemo(() => calculateLevel(levelInfo.xpForNextLevel), [levelInfo.xpForNextLevel]);

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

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

  if (!isMounted) {
    return null;
  }

  const levelDetailLabel = t('gamification.levelDetail', { level: levelInfo.level });
  const currentLevelName = t(levelInfo.levelNameKey as TranslationKey, { level: levelInfo.level });
  const nextLevelName = t(nextLevelInfo.levelNameKey as TranslationKey, { level: nextLevelInfo.level });
  const toNext = t('gamification.xpToNextLevel', { xp: formatCount(levelInfo.xpToNextLevel), levelName: nextLevelName });

  return (
    <Modal transparent visible={isMounted} animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID="level-detail-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <Animated.View
          accessibilityViewIsModal
          testID="level-detail-sheet"
          style={[
            sheetStyles.sheet,
            { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, paddingBottom: spacing['4xl'] },
            { transform: [{ translateY }] },
          ]}
        >
          <SheetHandle />

          <View style={styles.content} accessible accessibilityLabel={`${levelDetailLabel}. ${currentLevelName}. ${toNext}`}>
            <Text style={[styles.levelNumber, { color: palette.accentText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {levelInfo.level}
            </Text>
            <Text style={[styles.levelName, { color: colors.text.primary }]}>{levelDetailLabel}</Text>
            <Text style={[styles.body, { color: colors.text.secondary }]}>{t('gamification.currentXp', { xp: formatCount(totalXP) })}</Text>
            <Text style={[styles.caption, { color: palette.textMuted }]}>{currentLevelName}</Text>

            <View style={styles.progressSection}>
              <ProgressBar
                fraction={levelInfo.progress}
                color={palette.accentText}
                track={palette.track}
                height={surface.levelSheet.barHeight}
                animationMs={motion.levelSheetBarMs}
                testID="level-detail-progress"
              />
              <View style={styles.xpRangeRow}>
                <Text style={[styles.caption, { color: palette.textMuted }]}>{formatCount(levelInfo.xpForCurrentLevel)}</Text>
                <Text style={[styles.caption, { color: palette.textMuted }]}>{formatCount(levelInfo.xpForNextLevel)}</Text>
              </View>
            </View>

            <Text style={[styles.body, { color: colors.text.secondary }]}>{toNext}</Text>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.lg },
  levelNumber: {
    fontFamily: fonts.display,
    fontSize: surface.levelSheet.number,
    lineHeight: surface.levelSheet.numberLineHeight,
    letterSpacing: surface.levelSheet.numberLetterSpacing,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  levelName: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  body: {
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontWeight: fontWeights.medium,
    textAlign: 'center',
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
    fontWeight: fontWeights.regular,
    textAlign: 'center',
  },
  progressSection: { alignSelf: 'stretch', gap: spacing.sm, marginVertical: spacing.sm },
  xpRangeRow: { flexDirection: 'row', justifyContent: 'space-between' },
});
