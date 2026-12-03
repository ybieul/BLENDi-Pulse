// apps/mobile/src/components/home/DailyRecipeDetailSheet.tsx
// CP-D2 — Detalhe de uma receita do dia: ingredientes com quantidades na
// unidade da conta, passos e macros, antes do Blend (pedido do Jon: "expand
// and see ingredients first before i blend").
//
// Folha de baixo para cima (moldura das folhas "Como usar"), não expandir no
// lugar: o card fica dentro de um carrossel horizontal com páginas do mesmo
// tamanho; crescer um card no lugar mudaria a altura do carrossel inteiro e
// empurraria a Home a cada toque. A folha tem rolagem própria, bloqueia o
// tutorial enquanto aberta e fecha pelo botão, pelo fundo e pelo voltar.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { fontSizes, fonts, fontWeights, spacing, type PulseAiRecipe } from '@blendi/shared';

import { AuthButton } from '../ui/AuthButton';
import { HowToUseSheetFrame } from '../ui/HowToUseSheetFrame';
import { MacroChips } from '../ui/MacroChips';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const SECONDS_PER_MINUTE = 60;

export interface DailyRecipeDetailSheetProps {
  /** Receita aberta; null = folha fechada. */
  recipe: PulseAiRecipe | null;
  onClose: () => void;
  onStartBlend: (recipe: PulseAiRecipe) => void;
  onOpenPantry: () => void;
}

export function DailyRecipeDetailSheet({ recipe, onClose, onStartBlend, onOpenPantry }: DailyRecipeDetailSheetProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const styles = StyleSheet.create({
    meta: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      marginTop: spacing.md,
    },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 16,
      fontWeight: fontWeights.bold,
      marginTop: spacing['2xl'],
      marginBottom: spacing.md,
    },
    ingredientRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.overlay.plum[10],
    },
    ingredientName: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 14,
      lineHeight: 20,
    },
    ingredientAmount: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: 14,
      fontWeight: fontWeights.medium,
      lineHeight: 20,
      textAlign: 'right',
    },
    stepRow: {
      flexDirection: 'row',
      gap: spacing.md,
      marginBottom: spacing.md,
    },
    stepNumber: {
      width: 24,
      height: 24,
      borderRadius: 12,
      overflow: 'hidden',
      textAlign: 'center',
      lineHeight: 24,
      color: colors.brand.pulse,
      backgroundColor: colors.overlay.pulse[22],
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.bold,
    },
    stepText: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 14,
      lineHeight: 20,
    },
    note: {
      color: colors.text.tertiary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      marginTop: spacing.sm,
    },
    actions: {
      marginTop: spacing['2xl'],
      gap: spacing.md,
    },
    pantryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.overlay.plum[15],
    },
    pantryLabel: {
      flexShrink: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 14,
      fontWeight: fontWeights.medium,
      textAlign: 'center',
    },
  });

  return (
    <HowToUseSheetFrame
      visible={recipe !== null}
      onClose={onClose}
      title={recipe?.title ?? ''}
      closeLabel={t('common.actions.close')}
      testIDPrefix="daily-recipe-detail"
    >
      {recipe ? (
        <View>
          <MacroChips
            protein={recipe.macros.protein}
            carbs={recipe.macros.carbs}
            fat={recipe.macros.fat}
            calories={recipe.macros.calories}
          />
          <Text style={styles.meta}>
            {t('home.blendTime', { minutes: Math.round(recipe.prepTimeSeconds / SECONDS_PER_MINUTE) })}
          </Text>
          <Text style={styles.note}>{t('home.dailyRecipes.estimatesNote')}</Text>

          <Text style={styles.sectionTitle} accessibilityRole="header">
            {t('home.dailyRecipes.ingredientsTitle')}
          </Text>
          {recipe.ingredients.map((ingredient, index) => (
            <View
              key={`${ingredient.name}-${index}`}
              style={styles.ingredientRow}
              accessible
              accessibilityLabel={`${ingredient.amount} ${ingredient.name}`}
              testID="daily-recipe-detail-ingredient"
            >
              <Text style={styles.ingredientName}>{ingredient.name}</Text>
              <Text style={styles.ingredientAmount}>{ingredient.amount}</Text>
            </View>
          ))}

          <Text style={styles.sectionTitle} accessibilityRole="header">
            {t('home.dailyRecipes.stepsTitle')}
          </Text>
          {(recipe.steps ?? []).map((step, index) => (
            <View key={`step-${index}`} style={styles.stepRow} testID="daily-recipe-detail-step">
              <Text style={styles.stepNumber} accessibilityElementsHidden importantForAccessibility="no">
                {String(index + 1)}
              </Text>
              <Text style={styles.stepText}>{step.text}</Text>
            </View>
          ))}

          <View style={styles.actions}>
            <AuthButton
              onPress={() => onStartBlend(recipe)}
              accessibilityLabel={t('home.startBlend')}
              testID="daily-recipe-detail-start-blend"
            >
              {t('home.startBlend')}
            </AuthButton>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('home.dailyRecipes.noIngredients')}
              onPress={onOpenPantry}
              testID="daily-recipe-detail-open-pantry"
              style={styles.pantryButton}
            >
              <Ionicons name="camera-outline" size={18} color={colors.text.primary} />
              <Text style={styles.pantryLabel}>{t('home.dailyRecipes.noIngredients')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </HowToUseSheetFrame>
  );
}
