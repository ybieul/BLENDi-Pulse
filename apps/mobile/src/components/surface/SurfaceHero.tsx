// CP-R1 — Card principal (hero) do redesign: degradê plum nos DOIS temas,
// brilho no canto de cima à direita e texto claro. Diferente do HeroCard do
// Progresso (bloco 4), que segue o tema; aquele continua lá sem mudança.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontWeights, fonts, sizes, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { RadialGlow } from '../dataviz/RadialGlow';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export type SurfaceHeroSize = 'lg' | 'md' | 'sm';

export interface SurfaceHeroProps {
  children: ReactNode;
  /** lg: raio 28 (Home); md: raio 26 (Minha dieta); sm: raio 24 (Diário, Editor). */
  size?: SurfaceHeroSize;
  /** Sem o brilho do canto (o total da opção no Editor). */
  glow?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const RADIUS: Record<SurfaceHeroSize, number> = {
  lg: surface.hero.radius,
  md: surface.hero.radiusMd,
  sm: surface.hero.radiusSm,
};

export function SurfaceHero({ children, size = 'sm', glow = true, style, testID }: SurfaceHeroProps) {
  const { surface: palette } = useColors();
  return (
    <LinearGradient
      testID={testID}
      colors={palette.hero.colors}
      locations={palette.hero.locations}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[
        styles.card,
        size === 'lg' ? styles.large : styles.regular,
        { borderRadius: RADIUS[size], borderColor: palette.heroBorder },
        style,
      ]}
    >
      {glow ? (
        <RadialGlow
          glow={palette.heroGlow}
          originX={surface.glow.originX}
          originY={surface.glow.originY}
          radius={surface.glow.radius}
        />
      ) : null}
      {children}
    </LinearGradient>
  );
}

/** Rótulo pequeno em caixa alta. Por padrão na cor secundária do hero. */
export function Overline({ children, color, testID }: { children: string; color?: string; testID?: string }) {
  const { surface: palette } = useColors();
  return (
    <Text
      testID={testID}
      accessibilityRole="header"
      style={[styles.overline, { color: color ?? palette.heroTextSecondary }]}
      maxFontSizeMultiplier={surface.type.maxFontScale}
      numberOfLines={1}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: sizes.hairline, overflow: 'hidden', gap: surface.hero.gap },
  large: { paddingHorizontal: surface.hero.paddingX, paddingVertical: surface.hero.paddingY },
  regular: { padding: surface.hero.padding },
  overline: {
    flexShrink: 1,
    fontFamily: fonts.body,
    fontSize: surface.type.overline,
    fontWeight: fontWeights.bold,
    letterSpacing: surface.type.overlineLetterSpacing,
    textTransform: 'uppercase',
  },
});

/** Linha de cabeçalho do hero: rótulo à esquerda, acessório (ⓘ, pílula) à direita. */
export function HeroHeader({ children, accessory }: { children: ReactNode; accessory?: ReactNode }) {
  return (
    <View style={headerStyles.row}>
      <View style={headerStyles.label}>{children}</View>
      {accessory}
    </View>
  );
}

const headerStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: sizes.iconMd },
  label: { flexShrink: 1 },
});
