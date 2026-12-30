// CP-R2 (decisão 5) — Receita ativa no Blend: copo do kit (RecipeArt sm) com
// o botão de tirar a receita, macros, ingredientes em quadrinhos e o "como
// bater". O título fica no cabeçalho da tela (mockup). Mesma entrada subindo
// e o mesmo fechar de antes.
import { useEffect, useRef } from 'react';
import { Animated, FlatList, StyleSheet, Text, View } from 'react-native';
import type { PulseAiRecipe } from '@blendi/shared';
import { borderRadius, fontWeights, fonts, sizes, spacing, surface, textLines } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useBlendStore } from '../../store/blend.store';
import { MacroChips } from '../ui/MacroChips';
import { IconButton, RecipeArt } from '../surface';

interface ActiveRecipeHeaderProps {
  recipe: PulseAiRecipe;
  /**
   * CP-N2.2a: tirar a receita. Ausente = tira direto (resetToFree); a tela do
   * Blend passa o seu, que pergunta antes quando há um blend em andamento.
   */
  onClose?: () => void;
}

export function ActiveRecipeHeader({ recipe, onClose }: ActiveRecipeHeaderProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const resetToFree = useBlendStore((state) => state.resetToFree);

  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(surface.motion.recipeHeaderEntryDistance)).current;

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: surface.motion.recipeHeaderEntryMs,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: surface.motion.recipeHeaderEntryMs,
        useNativeDriver: true,
      }),
    ]);

    animation.start();

    return () => {
      animation.stop();
      opacity.stopAnimation();
      translateY.stopAnimation();
    };
  }, [opacity, translateY]);

  return (
    <Animated.View
      style={[
        styles.card,
        { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder, opacity, transform: [{ translateY }] },
      ]}
      testID="blend-active-recipe"
    >
      <RecipeArt size="sm">
        {/* Fundo escuro da etiqueta da foto: o ✕ branco lê sobre qualquer ponto da faixa. */}
        <View style={[styles.close, { backgroundColor: palette.photoLabel }]}>
          <IconButton
            icon="close"
            variant="ghost"
            iconColor={palette.photoChipText}
            accessibilityLabel={t('blend.removeRecipe', { name: recipe.title })}
            onPress={onClose ?? resetToFree}
            testID="blend-remove-recipe"
          />
        </View>
      </RecipeArt>

      <View style={styles.body}>
        <MacroChips
          protein={recipe.macros.protein}
          carbs={recipe.macros.carbs}
          fat={recipe.macros.fat}
          calories={recipe.macros.calories}
          alcoholGrams={recipe.alcoholGrams}
        />

        <FlatList
          contentContainerStyle={styles.ingredientsContent}
          data={recipe.ingredients}
          horizontal
          keyExtractor={(item, index) => `${item.name}-${index}`}
          renderItem={({ item }) => (
            <View style={[styles.ingredientCard, { backgroundColor: palette.inner }]}>
              <Text numberOfLines={textLines.double} style={[styles.ingredientName, { color: colors.text.primary }]}>
                {item.name}
              </Text>
              <Text numberOfLines={textLines.single} style={[styles.ingredientAmount, { color: colors.text.secondary }]}>
                {item.amount}
              </Text>
            </View>
          )}
          showsHorizontalScrollIndicator={false}
        />

        <Text style={[styles.blendInstruction, { color: palette.accentText }]}>{recipe.blendInstruction}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', borderRadius: surface.card.radiusSm, borderWidth: sizes.hairline },
  close: { position: 'absolute', top: spacing.sm, right: spacing.sm, borderRadius: borderRadius.full },
  body: { padding: surface.card.paddingSm, gap: spacing.lg },
  ingredientsContent: { gap: spacing.md },
  ingredientCard: {
    width: surface.blend.ingredientCard,
    minHeight: surface.blend.ingredientCard,
    justifyContent: 'space-between',
    borderRadius: surface.blend.ingredientRadius,
    padding: spacing.md,
  },
  ingredientName: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
    fontWeight: fontWeights.medium,
  },
  ingredientAmount: { marginTop: spacing.sm, fontFamily: fonts.body, fontSize: surface.type.caption },
  blendInstruction: {
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontStyle: 'italic',
  },
});
