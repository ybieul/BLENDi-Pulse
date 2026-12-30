// CP-R2 (decisão 5) — Ilustração do copo, sem foto e sem API: faixa em
// degradê quente com o copo e a bebida desenhados. Saiu da receita do dia da
// Home (DailyRecipeCard) e serve o card da receita do Pulse AI, os Favoritos
// e o cabeçalho do Blend. Decorativa: fica fora do leitor de tela; quem usa
// pode pôr etiquetas por cima (children).
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export type RecipeArtSize = keyof typeof surface.recipeArt;

export interface RecipeArtProps {
  /** lg: Home (150 pt); md: card do chat (110 pt); sm: miniatura (72 pt). */
  size?: RecipeArtSize;
  /** Etiquetas por cima da faixa (ex.: "Blend de hoje"). */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function RecipeArt({ size = 'md', children, style, testID }: RecipeArtProps) {
  const palette = useColors().surface;
  const measure = surface.recipeArt[size];
  return (
    <LinearGradient
      testID={testID}
      colors={palette.recipeBand.colors}
      locations={palette.recipeBand.locations}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[styles.band, { height: measure.band }, style]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.piece,
          {
            top: measure.glassTop,
            width: measure.glassWidth,
            height: measure.glassHeight,
            borderTopLeftRadius: measure.glassRadius,
            borderTopRightRadius: measure.glassRadius,
            borderBottomLeftRadius: measure.bottomRadius,
            borderBottomRightRadius: measure.bottomRadius,
            borderWidth: surface.stroke.radio,
            borderColor: palette.recipeGlassBorder,
            backgroundColor: palette.recipeGlass,
          },
        ]}
      />
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.piece,
          {
            top: measure.drinkTop,
            width: measure.glassWidth,
            height: measure.glassHeight - (measure.drinkTop - measure.glassTop),
            borderTopLeftRadius: measure.drinkRadius,
            borderTopRightRadius: measure.drinkRadius,
            borderBottomLeftRadius: measure.bottomRadius,
            borderBottomRightRadius: measure.bottomRadius,
            backgroundColor: palette.recipeDrink,
          },
        ]}
      />
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  band: { overflow: 'hidden' },
  piece: { position: 'absolute', alignSelf: 'center' },
});
