// CP-R2 — Medalha de conquista (Perfil): quadrado arredondado no degradê da
// faixa conquistada (bronze, prata, ouro) com brilho, ou tracejado e apagado
// quando bloqueada; o nome embaixo. Toque abre o detalhe (quem usa decide).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fonts, lineHeights, opacities, sizes, surface, surfaceShadows, spacing, textLines, type SurfaceMedalTier } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface BadgeMedalProps {
  label: string;
  /** Faixa mais alta conquistada; 'locked' = ainda não. */
  tier: SurfaceMedalTier | 'locked';
  icon: AppIconName;
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export function BadgeMedal({ label, tier, icon, onPress, accessibilityLabel, testID }: BadgeMedalProps) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={HIT_SLOP}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <MedalArt tier={tier} icon={icon} testID={testID ? `${testID}-art` : undefined} lockedTestID={testID ? `${testID}-locked` : undefined} />
      <Text style={[styles.label, { color: colors.text.secondary }]} numberOfLines={textLines.double} maxFontSizeMultiplier={surface.type.maxFontScale}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface MedalArtProps {
  tier: SurfaceMedalTier | 'locked';
  icon: AppIconName;
  /** Lado do quadrado; padrão surface.medal.size (folha do detalhe usa um maior). */
  size?: number;
  testID?: string;
  lockedTestID?: string;
}

/** Só o desenho da medalha (sem toque nem nome): a lista e a folha do detalhe. */
export function MedalArt({ tier, icon, size = surface.medal.size, testID, lockedTestID }: MedalArtProps) {
  const palette = useColors().surface;
  const box = { width: size, height: size };
  const iconSize = size > surface.medal.size ? sizes.iconXl : sizes.iconLg;
  if (tier === 'locked') {
    return (
      <View testID={lockedTestID} style={[styles.medal, styles.locked, box, { borderColor: palette.radioOff }]}>
        <AppIcon name={icon} size={iconSize} color={palette.textMuted} />
      </View>
    );
  }
  return (
    <View testID={testID} style={[styles.glow, surfaceShadows.medal, { shadowColor: palette.medalGlow[tier] }]}>
      <LinearGradient colors={palette.medal[tier].colors} start={GRADIENT_START} end={GRADIENT_END} style={[styles.medal, box]}>
        <AppIcon name={icon} size={iconSize} color={palette.medalIcon} />
      </LinearGradient>
    </View>
  );
}

const HIT_SLOP = { top: spacing.sm, bottom: spacing.sm };

const styles = StyleSheet.create({
  item: { width: surface.medal.width, alignItems: 'center', gap: spacing.sm },
  pressed: { opacity: opacities.pressed },
  glow: { borderRadius: surface.medal.radius },
  medal: {
    width: surface.medal.size,
    height: surface.medal.size,
    borderRadius: surface.medal.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locked: { borderWidth: surface.stroke.dashed, borderStyle: 'dashed' },
  label: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: fontSizes.xs * lineHeights.tight, textAlign: 'center' },
});
