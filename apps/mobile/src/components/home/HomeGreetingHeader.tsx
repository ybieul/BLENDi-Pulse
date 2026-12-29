// apps/mobile/src/components/home/HomeGreetingHeader.tsx
// Cabeçalho da Home (CP-R1, redesign): saudação curta em cima ("Boa tarde,"),
// o PRIMEIRO nome grande (Syne 800), nível com barra e XP total; à direita o
// avatar com as iniciais e o selo do plano.
//
// Layout (teste no build EAS 25-26/11): é uma linha — o bloco de texto ocupa
// o que sobra (flex 1, minWidth 0) e o nome corta com reticências numa linha
// só; avatar e selo têm a largura deles e nunca encolhem nem ficam por cima.
// O leitor de tela ouve a saudação inteira (home.greeting_*), num elemento só.

import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { fontSizes, fonts, fontWeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const GRADIENT_END_X = { x: 1, y: 0 };
/** Largura da barra do nível (o HomeScreen anima a parte cheia de 0 até ela). */
export const LEVEL_PROGRESS_BAR_WIDTH = surface.bar.levelWidth;

export interface HomeGreetingHeaderProps {
  /** Linha curta de cima, já traduzida ("Boa tarde,"). */
  greetingLine: string;
  /** Primeiro nome. */
  name: string;
  /** Saudação inteira para o leitor de tela ("Boa tarde, Gabriel."). */
  greetingA11y: string;
  level: number;
  /** XP total já formatado ("1.240 XP"). */
  xpLabel: string;
  /** Largura animada da parte cheia da barra (0..LEVEL_PROGRESS_BAR_WIDTH). */
  levelProgressWidth: Animated.Value;
  initials: string;
  isPro: boolean;
  onLevelPress: () => void;
}

export function HomeGreetingHeader({
  greetingLine,
  name,
  greetingA11y,
  level,
  xpLabel,
  levelProgressWidth,
  initials,
  isPro,
  onLevelPress,
}: HomeGreetingHeaderProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const levelLabel = `${t('gamification.levelPrefix')} ${level}`;

  return (
    <View style={styles.container} testID="home-greeting-header">
      <View style={styles.textBlock} testID="home-greeting-text-block">
        <View accessible accessibilityRole="header" accessibilityLabel={greetingA11y}>
          <Text style={[styles.greetingLine, { color: colors.text.secondary }]} numberOfLines={1}>
            {greetingLine}
          </Text>
          <Text
            ellipsizeMode="tail"
            numberOfLines={1}
            style={[styles.name, { color: colors.text.primary }]}
            testID="home-greeting"
          >
            {name}
          </Text>
        </View>

        <Pressable
          accessibilityLabel={t('home.levelA11y', { level: levelLabel, xp: xpLabel })}
          accessibilityRole="button"
          hitSlop={LEVEL_HIT_SLOP}
          onPress={onLevelPress}
          style={({ pressed }) => [styles.levelRow, pressed && styles.pressed]}
          testID="home-level"
        >
          <Text style={[styles.levelText, { color: colors.text.primary }]} numberOfLines={1}>
            {levelLabel}
          </Text>
          <View style={[styles.levelTrack, { backgroundColor: palette.track }]}>
            <Animated.View style={[styles.levelFill, { width: levelProgressWidth }]}>
              <LinearGradient
                colors={palette.levelBar.colors}
                start={GRADIENT_START}
                end={GRADIENT_END_X}
                style={styles.levelGradient}
              />
            </Animated.View>
          </View>
          <Text style={[styles.xpText, { color: colors.text.secondary }]} numberOfLines={1}>
            {xpLabel}
          </Text>
        </Pressable>
      </View>

      <View style={styles.actions} testID="home-greeting-actions">
        <View
          style={[styles.avatarRing, { borderColor: palette.avatarRing, backgroundColor: palette.tabCenterRing }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <LinearGradient colors={palette.avatar.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.avatar}>
            <Text style={[styles.initials, { color: palette.primaryText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {initials}
            </Text>
          </LinearGradient>
        </View>
        {isPro ? (
          <LinearGradient colors={palette.proBadge.colors} start={GRADIENT_START} end={GRADIENT_END_X} style={styles.badge}>
            <Text style={[styles.badgeText, { color: palette.proBadgeText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {t('home.proPlan')}
            </Text>
          </LinearGradient>
        ) : (
          <View style={[styles.badge, { backgroundColor: palette.segmentTrack }]}>
            <Text style={[styles.badgeText, { color: colors.text.secondary }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {t('home.freePlan')}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const LEVEL_HIT_SLOP = { top: spacing.md, bottom: spacing.md };

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
  },
  greetingLine: { fontFamily: fonts.body, fontSize: surface.type.body },
  name: {
    fontFamily: fonts.display,
    fontSize: surface.type.greetingName,
    lineHeight: surface.type.greetingNameLineHeight,
    fontWeight: fontWeights.extrabold,
    letterSpacing: surface.type.greetingNameLetterSpacing,
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  pressed: { opacity: opacities.pressed },
  levelText: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
  levelTrack: {
    width: LEVEL_PROGRESS_BAR_WIDTH,
    height: surface.bar.level,
    borderRadius: surface.bar.level,
    overflow: 'hidden',
  },
  levelFill: { height: surface.bar.level, overflow: 'hidden', borderRadius: surface.bar.level },
  levelGradient: { width: LEVEL_PROGRESS_BAR_WIDTH, height: surface.bar.level },
  xpText: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  actions: {
    alignItems: 'center',
    flexShrink: 0,
    gap: spacing.sm,
  },
  avatarRing: {
    padding: surface.avatar.ring,
    borderRadius: surface.avatar.size,
    borderWidth: surface.avatar.ringOuter - surface.avatar.ring,
  },
  avatar: {
    width: surface.avatar.size,
    height: surface.avatar.size,
    borderRadius: surface.avatar.size / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.extrabold },
  badge: {
    minHeight: sizes.iconMd,
    paddingHorizontal: spacing.md,
    borderRadius: sizes.iconMd,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: surface.type.badgeLetterSpacing,
    textTransform: 'uppercase',
  },
});
