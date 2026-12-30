// apps/mobile/src/features/diet/screens/SavedMealsScreen.tsx
// CP-N3.2 (Tarefa 6) — Refeições salvas: lista com rolagem infinita, cota do
// grátis ("N de FREE_SAVED_MEALS"; ex-Pro acima do limite com texto
// próprio), criar (no limite → paywall 'quota_exhausted'), editar e apagar
// com Desfazer (o DELETE é definitivo na API: o Desfazer ADIA o DELETE —
// scheduleDietDeletion). Apagar precisa de internet; ler funciona offline.
// Usar a refeição salva no Painel é do N3.3.

import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fonts, fontWeights, sizes, spacing, textLines, type SavedMealResponse } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietQuotaLine } from '../components/DietQuotaLine';
import { AppIcon } from '../../../components/surface/icons';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { ListStatus } from '../components/UserFoodListParts';
import { dietDeletionKey, scheduleDietDeletion, useDietUndoLifecycle, useHiddenDietKeys } from '../hooks/dietUndo';
import { useSavedMealsQuotaGate } from '../hooks/useDietQuotaGate';
import { useRequireOnline } from '../hooks/useRequireOnline';
import { useSavedMealsInfinite } from '../hooks/useSavedMeals';

export function SavedMealsScreen({ navigation }: TrackStackScreenProps<'SavedMeals'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const query = useSavedMealsInfinite();
  const gate = useSavedMealsQuotaGate();
  const requireOnline = useRequireOnline();
  const hidden = useHiddenDietKeys();
  useDietUndoLifecycle();

  const items = query.items.filter(meal => !hidden.has(dietDeletionKey({ kind: 'savedMeal', id: meal.id })));

  const create = () => {
    if (gate.ensureCanCreate()) navigation.navigate('SavedMealEditor');
  };
  const remove = (meal: SavedMealResponse) => {
    if (!requireOnline()) return;
    scheduleDietDeletion({ kind: 'savedMeal', id: meal.id }, t('savedMeals.deleted'));
  };
  const loadMore = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    top: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
    list: { paddingHorizontal: spacing.xl, paddingBottom: spacing['4xl'] },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.md,
      borderBottomWidth: sizes.hairline,
      borderBottomColor: colors.surface.divider,
    },
    body: { flex: 1, gap: spacing.xs },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
  });

  return (
    <View style={styles.root} testID="saved-meals-screen">
      <DietScreenHeader
        title={t('savedMeals.title')}
        onBack={() => navigation.goBack()}
        testID="saved-meals-header"
        right={
          <Pressable
            testID="saved-meals-create"
            accessibilityRole="button"
            accessibilityLabel={gate.atLimit ? t('savedMeals.createLockedA11y') : t('savedMeals.create')}
            onPress={create}
            style={form.iconButton}
          >
            <AppIcon name="add" size={sizes.iconLg} color={colors.text.primary} />
          </Pressable>
        }
      />
      <View style={styles.top}>
        <DietQuotaLine gate={gate} kind="savedMeals" />
      </View>
      <FlatList
        data={items}
        keyExtractor={meal => meal.id}
        contentContainerStyle={styles.list}
        onEndReached={loadMore}
        renderItem={({ item }) => (
          <View style={styles.row} testID={`saved-meals-item-${item.id}`}>
            <Pressable
              testID={`saved-meals-item-${item.id}-open`}
              accessibilityRole="button"
              accessibilityLabel={t('savedMeals.editA11y', { name: item.name })}
              onPress={() => navigation.navigate('SavedMealEditor', { savedMealId: item.id })}
              style={styles.body}
            >
              <Text style={styles.name} numberOfLines={textLines.double}>
                {item.name}
              </Text>
              {item.mealSlot ? <Text style={form.note}>{t(`diary.meals.${item.mealSlot}`)}</Text> : null}
              <NutrientTotalsRow totals={item.totals} variant="compact" label={item.name} testID={`saved-meals-item-${item.id}-totals`} />
              {item.unresolvedCount > 0 ? (
                <Text style={form.warning}>{t('savedMeals.unresolved', { count: item.unresolvedCount })}</Text>
              ) : null}
              {item.hasArchivedFood ? <Text style={form.warning}>{t('diet.common.archivedFood')}</Text> : null}
            </Pressable>
            <Pressable
              testID={`saved-meals-item-${item.id}-delete`}
              accessibilityRole="button"
              accessibilityLabel={t('savedMeals.deleteA11y', { name: item.name })}
              onPress={() => remove(item)}
              style={form.iconButton}
            >
              <AppIcon name="trash" size={sizes.iconMd} color={colors.text.secondary} />
            </Pressable>
          </View>
        )}
        ListEmptyComponent={
          <ListStatus
            testID="saved-meals-list"
            loading={query.isPending}
            errorText={query.isError ? t(query.error.translationKey) : null}
            onRetry={() => void query.refetch()}
            emptyText={t('savedMeals.empty')}
            action={
              <Pressable testID="saved-meals-empty-create" accessibilityRole="button" onPress={create} style={form.button}>
                <Text style={form.linkText}>{t('savedMeals.create')}</Text>
              </Pressable>
            }
          />
        }
        ListFooterComponent={query.isFetchingNextPage ? <ListStatus testID="saved-meals-more" loading /> : null}
      />
    </View>
  );
}
