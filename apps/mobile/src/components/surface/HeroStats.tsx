// CP-R2 — Peças do hero do Perfil:
// • HeroStats: números em colunas iguais (dias seguidos, blends, XP total),
//   cada um num quadro escuro translúcido, com uma legenda pequena opcional
//   ("recorde 21") embaixo do rótulo;
// • AvatarRing: anel de progresso (nível) em volta da foto;
// • PlanBadge: selo PRO (degradê âmbar) ou do plano grátis.
// Só desenham: valores e textos chegam prontos.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fontWeights, fonts, sizes, spacing, surface, textLines } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { ProgressRing } from './Progress';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END_X = { x: 1, y: 0 };

export interface HeroStat {
  value: string;
  label: string;
  /** Linha pequena embaixo do rótulo (ex.: o recorde). */
  caption?: string;
  /** Texto falado do quadro inteiro (padrão: valor + rótulo + legenda). */
  accessibilityLabel?: string;
  testID?: string;
}

export function HeroStats({ items, testID }: { items: readonly HeroStat[]; testID?: string }) {
  const palette = useColors().surface;
  return (
    <View style={styles.row} testID={testID}>
      {items.map(item => (
        <View
          key={item.label}
          testID={item.testID}
          accessible
          accessibilityLabel={item.accessibilityLabel ?? [item.value, item.label, item.caption].filter(Boolean).join(' ')}
          style={[styles.cell, { backgroundColor: palette.heroStatBg }]}
        >
          <Text
            style={[styles.value, { color: palette.heroText }]}
            numberOfLines={textLines.single}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={surface.type.maxFontScale}
          >
            {item.value}
          </Text>
          <Text style={[styles.label, { color: palette.heroTextSecondary }]} numberOfLines={textLines.double} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {item.label}
          </Text>
          {item.caption ? (
            <Text style={[styles.caption, { color: palette.heroTextSecondary }]} numberOfLines={textLines.single} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {item.caption}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export interface AvatarRingProps {
  /** Progresso do nível (0..1). */
  fraction: number;
  children: ReactNode;
  testID?: string;
}

export function AvatarRing({ fraction, children, testID }: AvatarRingProps) {
  const palette = useColors().surface;
  return (
    <ProgressRing
      testID={testID}
      fraction={fraction}
      size={surface.profile.ring}
      stroke={surface.profile.ringStroke}
      track={palette.heroTrack}
      gradient={palette.levelRing}
    >
      {children}
    </ProgressRing>
  );
}

export function PlanBadge({ isPro, label, testID }: { isPro: boolean; label: string; testID?: string }) {
  const colors = useColors();
  const palette = colors.surface;
  const text = (color: string) => (
    <Text style={[styles.badgeText, { color }]} numberOfLines={textLines.single} maxFontSizeMultiplier={surface.type.maxFontScale}>
      {label}
    </Text>
  );
  return isPro ? (
    <LinearGradient testID={testID} colors={palette.proBadge.colors} start={GRADIENT_START} end={GRADIENT_END_X} style={styles.badge}>
      {text(palette.proBadgeText)}
    </LinearGradient>
  ) : (
    <View testID={testID} style={[styles.badge, { backgroundColor: palette.heroChip }]}>
      {text(palette.heroText)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  cell: {
    flex: 1,
    minWidth: 0,
    padding: surface.inner.padding,
    borderRadius: surface.inner.radius,
    gap: spacing.xs,
  },
  value: {
    fontFamily: fonts.display,
    fontSize: surface.type.stat,
    lineHeight: surface.type.statLineHeight,
    fontWeight: fontWeights.extrabold,
  },
  label: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  caption: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  badge: {
    alignSelf: 'flex-start',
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
