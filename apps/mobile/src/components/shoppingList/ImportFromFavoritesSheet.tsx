// apps/mobile/src/components/shoppingList/ImportFromFavoritesSheet.tsx
// Importar dos favoritos para uma lista: escolhe a receita, depois os
// ingredientes (todos marcados de início) e adiciona.
//
// CP-R9 (decisão 1) — partes da folha do kit, as receitas num grupo do kit
// (ListRow com seta), os ingredientes na linha com check do Pantry (CheckRow,
// a quantidade apagada à direita), voltar de 44 pt com rótulo e o
// PrimaryButton. A animação é a de antes (valores em surface.motion); passos,
// seleção, mensagens e o tour iguais.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FavoriteItem } from '@blendi/shared';
import { fontSizes, fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { QUERY_KEYS } from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { showToast } from '../../utils/toast.utils';
import { appendIngredientsToShoppingList } from '../../utils/shoppingListAddItems.utils';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { CheckRow, IconButton, IconSquare, ListGroup, ListRow, PrimaryButton, SheetHandle, SheetTitle, sheetStyles } from '../surface';

const motion = surface.motion;

type ImportStep = 'selectRecipe' | 'selectIngredients';

export interface ImportFromFavoritesSheetProps {
  visible: boolean;
  listId: string;
  onClose: () => void;
}

function getIngredientKey(index: number): number {
  return index;
}

export function ImportFromFavoritesSheet({
  visible,
  listId,
  onClose,
}: ImportFromFavoritesSheetProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [isMounted, setIsMounted] = useState(visible);
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);
  const [step, setStep] = useState<ImportStep>('selectRecipe');
  const [selectedRecipe, setSelectedRecipe] = useState<FavoriteItem | null>(null);
  const [selectedIngredientIndexes, setSelectedIngredientIndexes] = useState<Set<number>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);

  const favoriteRecipes = queryClient.getQueryData<FavoriteItem[]>(QUERY_KEYS.favorites) ?? [];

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
        setStep('selectRecipe');
        setSelectedRecipe(null);
        setSelectedIngredientIndexes(new Set());
        setIsSubmitting(false);
      }
    });

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, translateY, visible]);

  const selectedIngredientsCount = selectedIngredientIndexes.size;

  const selectedRecipeIngredients = useMemo(
    () => selectedRecipe?.ingredients ?? [],
    [selectedRecipe],
  );

  if (!isMounted) {
    return null;
  }

  const handleSelectRecipe = (recipe: FavoriteItem) => {
    setSelectedRecipe(recipe);
    setStep('selectIngredients');
    setSelectedIngredientIndexes(
      new Set(recipe.ingredients.map((_, index) => getIngredientKey(index))),
    );
  };

  const handleGoBack = () => {
    setStep('selectRecipe');
    setSelectedRecipe(null);
    setSelectedIngredientIndexes(new Set());
  };

  const handleToggleIngredient = (index: number) => {
    setSelectedIngredientIndexes((current) => {
      const next = new Set(current);

      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }

      return next;
    });
  };

  const handleImport = async () => {
    if (!selectedRecipe || selectedIngredientIndexes.size === 0 || isSubmitting) {
      return;
    }

    const ingredients = selectedRecipe.ingredients
      .filter((_, index) => selectedIngredientIndexes.has(index))
      .map((ingredient) => ({
        name: ingredient.name,
        quantity: ingredient.amount,
      }));

    setIsSubmitting(true);

    try {
      await appendIngredientsToShoppingList(queryClient, listId, ingredients);
      onClose();
    } catch (error) {
      showToast({
        message:
          error instanceof Error && 'message' in error
            ? t('common.actionRequiresConnection')
            : t('common.states.error'),
        tone: 'error',
      });
      setIsSubmitting(false);
    }
  };

  return (
    <Modal animationType="none" statusBarTranslucent transparent visible={isMounted}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          disabled={isSubmitting}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID="import-favorites-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <Animated.View
          accessibilityViewIsModal
          testID="import-favorites-sheet"
          style={[
            sheetStyles.sheet,
            {
              backgroundColor: palette.sheet,
              borderColor: palette.sheetBorder,
              paddingBottom: insets.bottom + spacing['3xl'],
              maxHeight: height * surface.shoppingList.sheetMaxHeightRatio,
              transform: [{ translateY }],
            },
          ]}
        >
          <SheetHandle />

          {step === 'selectRecipe' ? (
            <View style={styles.headerBlock}>
              <View style={styles.titleRow}>
                <SheetTitle>{t('shoppingList.importFromFavorites')}</SheetTitle>
              </View>
              <Text style={[styles.subtitle, { color: colors.text.secondary }]}>{t('shoppingList.selectRecipe')}</Text>
            </View>
          ) : (
            <View style={styles.recipeHeader}>
              <IconButton icon="back" variant="ghost" accessibilityLabel={t('common.actions.back')} onPress={handleGoBack} testID="import-favorites-back" />
              <SheetTitle>{selectedRecipe?.recipeName ?? ''}</SheetTitle>
            </View>
          )}

          {step === 'selectRecipe' ? (
            favoriteRecipes.length === 0 ? (
              <View style={styles.emptyState} testID="import-favorites-empty">
                <IconSquare icon="heartOutline" tone="pink" size="hero" />
                <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text.primary }]}>
                  {t('shoppingList.noFavoriteRecipes')}
                </Text>
                <Text style={[styles.emptySubtitle, { color: colors.text.secondary }]}>{t('favorites.emptySubtitle')}</Text>
              </View>
            ) : (
              <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <ListGroup>
                  {favoriteRecipes.map((item, index) => (
                    <ListRow
                      key={item.id}
                      testID={`import-favorites-recipe-${item.id}`}
                      title={item.recipeName}
                      chevron
                      divider={index > 0}
                      onPress={() => handleSelectRecipe(item)}
                    />
                  ))}
                </ListGroup>
              </ScrollView>
            )
          ) : (
            <>
              <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <ListGroup>
                  {selectedRecipeIngredients.map((item, index) => (
                    <CheckRow
                      key={`${item.name}-${item.amount}-${index}`}
                      testID={`import-favorites-ingredient-${index}`}
                      title={item.name}
                      trailing={item.amount}
                      checked={selectedIngredientIndexes.has(index)}
                      divider={index > 0}
                      onToggle={() => handleToggleIngredient(index)}
                    />
                  ))}
                </ListGroup>
              </ScrollView>

              <PrimaryButton
                label={t('shoppingList.addSelectedIngredients')}
                disabled={selectedIngredientsCount === 0 || isSubmitting}
                loading={isSubmitting}
                onPress={() => {
                  void handleImport();
                }}
                style={styles.footerButton}
                testID="import-favorites-confirm"
              />
            </>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerBlock: { gap: spacing.xs, marginBottom: spacing.lg },
  // O título da folha cresce na linha (flex: 1), como no SheetFrame.
  titleRow: { flexDirection: 'row' },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  recipeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg, marginLeft: -spacing.lg },
  listContent: { paddingBottom: spacing.xl },
  footerButton: { marginTop: spacing.md },
  emptyState: { alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing['2xl'], paddingVertical: spacing['4xl'] },
  emptyTitle: { fontFamily: fonts.display, fontSize: surface.type.sectionTitle, fontWeight: fontWeights.bold, textAlign: 'center' },
  emptySubtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
});
