// apps/mobile/src/components/home/PantryFridgeCard.tsx
// CP-D2 — "O que tem na sua geladeira?" na Home, logo depois das receitas.
// CP-R1 (redesign) — card com degradê suave, textos à esquerda e o botão da
// câmera (degradê, com sombra) à direita. O que já existia continua:
// • grátis com scans no ciclo: "N scans restantes";
// • grátis sem scans: o convite ao Pro e o link "Ver planos" (onUpgrade);
// • Pro (ou contador desconhecido): sem contador.
// O botão da câmera se anuncia com o texto do CTA de antes (home.pantryCard.cta).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { fontSizes, fontWeights, fonts, lineHeights, opacities, sizes, spacing, surface, surfaceShadows } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AppIcon } from '../surface/icons';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface PantryFridgeCardProps {
  isPro: boolean;
  /** Scans restantes no ciclo (grátis); null = desconhecido ou Pro. */
  scansRemaining: number | null;
  onOpenPantry: () => void;
  onUpgrade: () => void;
}

export function PantryFridgeCard({ isPro, scansRemaining, onOpenPantry, onUpgrade }: PantryFridgeCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();

  const showCounter = !isPro && scansRemaining !== null;
  const isOutOfScans = showCounter && scansRemaining === 0;

  return (
    <LinearGradient
      colors={palette.fridge.colors}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[styles.card, { borderColor: colors.dataviz.cardBorder }]}
      testID="home-pantry-card"
    >
      <View style={styles.texts}>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
          {t('home.pantryCard.title')}
        </Text>
        <Text style={[styles.body, { color: colors.text.secondary }]}>{t('home.pantryCard.body')}</Text>

        {showCounter && !isOutOfScans ? (
          <Text style={[styles.counter, { color: palette.accentText }]} testID="home-pantry-card-counter">
            {t('home.pantryCard.scansLeft', { count: scansRemaining })}
          </Text>
        ) : null}

        {isOutOfScans ? (
          <>
            <Text style={[styles.body, { color: colors.text.secondary }]} testID="home-pantry-card-pro-invite">
              {t('home.pantryCard.noScansLeft')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onUpgrade}
              style={({ pressed }) => [styles.upgradeLink, pressed && styles.pressed]}
              hitSlop={UPGRADE_HIT_SLOP}
            >
              <Text style={[styles.upgradeLabel, { color: palette.accentText }]}>{t('home.pantryCard.upgrade')}</Text>
            </Pressable>
          </>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('home.pantryCard.cta')}
        onPress={onOpenPantry}
        style={({ pressed }) => [styles.cameraShell, surfaceShadows.glowButton, pressed && styles.pressed]}
        testID="home-pantry-card-open"
      >
        <LinearGradient colors={palette.primary.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.camera}>
          <AppIcon name="camera" size={surface.square.fab.icon} color={palette.primaryText} />
        </LinearGradient>
      </Pressable>
    </LinearGradient>
  );
}

const UPGRADE_HIT_SLOP = { top: spacing.sm, bottom: spacing.sm };

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
    padding: surface.card.padding,
    borderRadius: surface.card.radius,
    borderWidth: sizes.hairline,
    overflow: 'hidden',
  },
  texts: { flex: 1, minWidth: 0, gap: spacing.sm },
  title: {
    fontFamily: fonts.display,
    fontSize: fontSizes.lg,
    lineHeight: fontSizes.lg * lineHeights.tight,
    fontWeight: fontWeights.bold,
  },
  body: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
  counter: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  upgradeLink: { minHeight: sizes.touchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  upgradeLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  pressed: { opacity: opacities.pressed },
  cameraShell: { borderRadius: surface.square.fab.radius },
  camera: {
    width: surface.square.fab.size,
    height: surface.square.fab.size,
    borderRadius: surface.square.fab.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
