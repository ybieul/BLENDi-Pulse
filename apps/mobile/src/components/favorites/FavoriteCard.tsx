// CP-R2 (decisão 5) — card do favorito no kit: copo do RecipeArt no topo,
// macros, prévia dos ingredientes e os mesmos botões (Fazer agora, lista de
// compras, compartilhar e desfavoritar), agora com rótulo falado em todos.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FavoriteItem, PulseAiRecipe } from '@blendi/shared';

import { fonts, fontWeights, sizes, surface } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { MacroChips } from '../ui/MacroChips';
import { useAuthStore } from '../../store/auth.store';
import { generateAndShare } from '../../utils/shareCard.utils';
import {
  RecipeShareCard,
  type RecipeShareCardHandle,
  type ShareCardFormat,
} from '../shareCards/RecipeShareCard';
import { ShareFormatSheet } from '../shareCards/ShareFormatSheet';
import { AddToListSheet } from '../shoppingList/AddToListSheet';
import { IconButton, PrimaryButton, RecipeArt } from '../surface';

const PREVIEW_INGREDIENTS = 3;
const INGREDIENT_LINES = 2;

export interface FavoriteCardProps {
  item: FavoriteItem;
  onStartBlend: () => void;
  onRemove: () => void;
}

function favoriteItemToRecipe(item: FavoriteItem): PulseAiRecipe {
  return {
    title: item.recipeName,
    ingredients: item.ingredients,
    macros: {
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      calories: item.calories,
    },
    prepTimeSeconds: item.prepTimeSeconds,
    blendInstruction: item.blendInstruction,
    tip: item.tip,
    hasSubstitutes: item.hasSubstitutes,
  };
}

export function FavoriteCard({ item, onStartBlend, onRemove }: FavoriteCardProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const authUser = useAuthStore((state) => state.user);
  const shareCardRef = useRef<RecipeShareCardHandle | null>(null);
  const [isAddToListVisible, setIsAddToListVisible] = useState(false);
  const [isShareFormatVisible, setIsShareFormatVisible] = useState(false);
  const [pendingShareFormat, setPendingShareFormat] = useState<ShareCardFormat | null>(null);
  const visibleIngredients = item.ingredients.slice(0, PREVIEW_INGREDIENTS).map((ingredient) => ingredient.name);
  const remainingIngredientsCount = Math.max(item.ingredients.length - visibleIngredients.length, 0);
  const ingredientsPreview = visibleIngredients.join(' · ');
  const moreIngredientsSuffix = remainingIngredientsCount > 0
    ? ` · ${t('favorites.moreIngredients', { count: remainingIngredientsCount })}`
    : '';
  const shoppingListIngredients = useMemo(
    () => item.ingredients.map((ingredient) => ({
      name: ingredient.name,
      quantity: ingredient.amount,
    })),
    [item.ingredients],
  );
  const shareRecipe = useMemo(() => favoriteItemToRecipe(item), [item]);

  useEffect(() => {
    if (!pendingShareFormat) {
      return;
    }

    const timeoutId = setTimeout(() => {
      void (async () => {
        await generateAndShare(shareCardRef);
        setPendingShareFormat(null);
      })();
    }, surface.motion.recipeShareDelayMs);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [pendingShareFormat]);

  return (
    <View>
      <View style={[styles.card, { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder }]} testID={`favorite-card-${item.id}`}>
        <RecipeArt size="sm" />
        <View style={styles.body}>
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
            {item.recipeName}
          </Text>

          <MacroChips protein={item.protein} carbs={item.carbs} fat={item.fat} calories={item.calories} />

          <Text numberOfLines={INGREDIENT_LINES} style={[styles.ingredientsPreview, { color: colors.text.secondary }]}>
            {`${ingredientsPreview}${moreIngredientsSuffix}`}
          </Text>

          <View style={styles.footerRow}>
            <PrimaryButton label={t('home.startBlend')} onPress={onStartBlend} style={styles.flex} testID={`favorite-start-blend-${item.id}`} />
            <IconButton
              icon="cart"
              accessibilityLabel={t('shoppingList.addToShoppingList')}
              onPress={() => setIsAddToListVisible(true)}
              testID={`favorite-add-to-list-${item.id}`}
            />
            <IconButton
              icon="share"
              accessibilityLabel={t('share.shareRecipe')}
              onPress={() => setIsShareFormatVisible(true)}
              testID={`favorite-share-${item.id}`}
            />
            <IconButton
              icon="heart"
              selected
              iconColor={palette.tones.red.fg}
              accessibilityLabel={t('favorites.removeA11y', { name: item.recipeName })}
              onPress={onRemove}
              testID={`favorite-remove-${item.id}`}
            />
          </View>
        </View>
      </View>

      <AddToListSheet
        ingredients={shoppingListIngredients}
        onClose={() => setIsAddToListVisible(false)}
        visible={isAddToListVisible}
      />

      <ShareFormatSheet
        onClose={() => setIsShareFormatVisible(false)}
        onSelect={setPendingShareFormat}
        visible={isShareFormatVisible}
      />

      {pendingShareFormat ? (
        <RecipeShareCard
          ref={shareCardRef}
          format={pendingShareFormat}
          recipe={shareRecipe}
          user={{
            userId: authUser?.id,
            name: authUser?.name ?? '',
            hasProfilePhoto: authUser?.hasProfilePhoto ?? false,
            profilePhotoUpdatedAt: authUser?.profilePhotoUpdatedAt ?? null,
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: sizes.hairline, borderRadius: surface.card.radius, overflow: 'hidden' },
  body: { padding: surface.card.padding, gap: surface.card.gap },
  title: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
  },
  ingredientsPreview: {
    fontFamily: fonts.body,
    fontSize: surface.type.caption,
    lineHeight: surface.type.captionLineHeight,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: surface.chat.gap },
  flex: { flex: 1, minWidth: 0 },
});
