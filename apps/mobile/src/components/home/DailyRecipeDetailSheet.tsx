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
// CP-R9 — moldura de folha do kit (SheetFrame), ingredientes num grupo do
// kit, passos numerados nas cores da paleta e os botões do kit. Mesmos
// textos, testIDs, rótulos falados e ações; o tour pausa com a folha aberta.
import { StyleSheet, Text, View } from 'react-native';

import { fontSizes, fontWeights, fonts, lineHeights, spacing, surface, type PulseAiRecipe } from '@blendi/shared';

import { MacroChips } from '../ui/MacroChips';
import { ListGroup, ListRow, PrimaryButton, SecondaryButton, SectionHeader, SheetFrame } from '../surface';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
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
  const palette = colors.surface;
  const { t } = useAppTranslation();
  // CP-C2: com esta folha aberta, o tutorial guiado espera (antes vinha da moldura).
  useTutorialBlockingSurface(recipe !== null);

  return (
    <SheetFrame
      visible={recipe !== null}
      onClose={onClose}
      title={recipe?.title ?? ''}
      closeLabel={t('common.actions.close')}
      testIDPrefix="daily-recipe-detail"
    >
      {recipe ? (
        <View style={styles.body}>
          <View style={styles.summary}>
            <MacroChips
              protein={recipe.macros.protein}
              carbs={recipe.macros.carbs}
              fat={recipe.macros.fat}
              calories={recipe.macros.calories}
            />
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              {t('home.blendTime', { minutes: Math.round(recipe.prepTimeSeconds / SECONDS_PER_MINUTE) })}
            </Text>
            <Text style={[styles.note, { color: palette.textMuted }]}>{t('home.dailyRecipes.estimatesNote')}</Text>
          </View>

          <SectionHeader title={t('home.dailyRecipes.ingredientsTitle')} />
          <ListGroup>
            {recipe.ingredients.map((ingredient, index) => (
              <ListRow
                key={`${ingredient.name}-${index}`}
                title={ingredient.name}
                trailing={ingredient.amount}
                divider={index > 0}
                accessibilityLabel={`${ingredient.amount} ${ingredient.name}`}
                testID="daily-recipe-detail-ingredient"
              />
            ))}
          </ListGroup>

          <SectionHeader title={t('home.dailyRecipes.stepsTitle')} />
          <View style={styles.steps}>
            {(recipe.steps ?? []).map((step, index) => (
              <View key={`step-${index}`} style={styles.stepRow} testID="daily-recipe-detail-step">
                <View style={[styles.stepNumber, { backgroundColor: palette.accentBg }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Text style={[styles.stepNumberText, { color: palette.accentText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
                    {String(index + 1)}
                  </Text>
                </View>
                <Text style={[styles.stepText, { color: colors.text.primary }]}>{step.text}</Text>
              </View>
            ))}
          </View>

          <View style={styles.actions}>
            <PrimaryButton
              label={t('home.startBlend')}
              onPress={() => onStartBlend(recipe)}
              accessibilityLabel={t('home.startBlend')}
              testID="daily-recipe-detail-start-blend"
            />
            <SecondaryButton
              label={t('home.dailyRecipes.noIngredients')}
              icon="camera"
              onPress={onOpenPantry}
              accessibilityLabel={t('home.dailyRecipes.noIngredients')}
              testID="daily-recipe-detail-open-pantry"
            />
          </View>
        </View>
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  summary: { gap: spacing.sm },
  meta: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  note: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  steps: { gap: spacing.md },
  stepRow: { flexDirection: 'row', gap: spacing.md },
  stepNumber: {
    width: surface.recipeDetail.stepNumber,
    height: surface.recipeDetail.stepNumber,
    borderRadius: surface.recipeDetail.stepNumber / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  stepText: { flex: 1, fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.body * lineHeights.normal },
  actions: { marginTop: spacing.md, gap: spacing.md },
});
