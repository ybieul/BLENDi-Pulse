// apps/mobile/src/features/diet/screens/UserFoodsScreen.tsx
// CP-N3.2 (Tarefa 5) — Meus alimentos: lista com busca (debounce) e rolagem
// infinita, cota do grátis, criar, editar e arquivar com Desfazer.
//
// • Cota: grátis vê "N de FREE_USER_FOODS"; ex-Pro acima do limite vê um
//   texto próprio (pode editar e arquivar; só CRIAR abre o paywall
//   'quota_exhausted' — useUserFoodsQuotaGate). Pro não vê cota.
// • Arquivar: precisa de internet; se o alimento está na dieta ativa (cache
//   da dieta — isUserFoodUsedInDiet), pergunta antes ("continua na dieta,
//   mas some daqui"). O Desfazer ADIA o DELETE (scheduleDietDeletion — não
//   há rota para desarquivar); o item some da lista na hora.
// • Ler funciona offline (cache); só as escritas pedem internet.

import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { sizes, spacing, type UserFoodResponse } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietQuotaLine } from '../components/DietQuotaLine';
import { AppIcon } from '../../../components/surface/icons';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { DietSearchField, ListStatus, UserFoodRow, useUserFoodSearch } from '../components/UserFoodListParts';
import { dietDeletionKey, scheduleDietDeletion, useDietUndoLifecycle, useHiddenDietKeys } from '../hooks/dietUndo';
import { useUserFoodsQuotaGate } from '../hooks/useDietQuotaGate';
import { useDietPlan } from '../hooks/useDietPlan';
import { useRequireOnline } from '../hooks/useRequireOnline';
import { isUserFoodUsedInDiet } from '../model/dietUsage';

export function UserFoodsScreen({ navigation }: TrackStackScreenProps<'UserFoods'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const search = useUserFoodSearch();
  const gate = useUserFoodsQuotaGate();
  const dietPlan = useDietPlan();
  const requireOnline = useRequireOnline();
  const hidden = useHiddenDietKeys();
  useDietUndoLifecycle();
  const { query } = search;

  const items = search.items.filter(food => !hidden.has(dietDeletionKey({ kind: 'userFood', id: food.id })));

  const create = () => {
    if (gate.ensureCanCreate()) navigation.navigate('UserFoodForm');
  };

  const archive = (food: UserFoodResponse) => {
    if (!requireOnline()) return;
    const run = () => scheduleDietDeletion({ kind: 'userFood', id: food.id }, t('userFoods.archived'));
    if (!isUserFoodUsedInDiet(dietPlan.data, food.id)) {
      run();
      return;
    }
    Alert.alert(t('userFoods.archiveInDietTitle'), t('userFoods.archiveInDietMessage'), [
      { text: t('userFoods.cancel'), style: 'cancel' },
      { text: t('userFoods.archive'), style: 'destructive', onPress: run },
    ]);
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    top: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.md },
    list: { paddingHorizontal: spacing.xl, paddingBottom: spacing['4xl'] },
  });

  let emptyText: string;
  if (search.notSearchable) emptyText = t('errors.validation.name_not_searchable');
  else if (search.searching) emptyText = t('userFoods.noResults');
  else emptyText = t('userFoods.empty');

  return (
    <View style={styles.root} testID="user-foods-screen">
      <DietScreenHeader
        title={t('userFoods.title')}
        onBack={() => navigation.goBack()}
        testID="user-foods-header"
        right={
          <Pressable
            testID="user-foods-create"
            accessibilityRole="button"
            accessibilityLabel={gate.atLimit ? t('userFoods.createLockedA11y') : t('userFoods.create')}
            onPress={create}
            style={form.iconButton}
          >
            <AppIcon name="add" size={sizes.iconLg} color={colors.text.primary} />
          </Pressable>
        }
      />
      <View style={styles.top}>
        <DietQuotaLine gate={gate} kind="userFoods" />
        <DietSearchField
          testID="user-foods-search"
          value={search.term}
          onChangeText={search.setTerm}
          placeholder={t('userFoods.searchPlaceholder')}
        />
      </View>
      <FlatList
        data={items}
        keyExtractor={food => food.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        onEndReached={search.loadMore}
        renderItem={({ item }) => (
          <UserFoodRow
            food={item}
            testID={`user-foods-item-${item.id}`}
            accessibilityLabel={t('userFoods.editA11y', { name: item.name })}
            onPress={() => navigation.navigate('UserFoodForm', { userFoodId: item.id })}
            right={
              <Pressable
                testID={`user-foods-item-${item.id}-archive`}
                accessibilityRole="button"
                accessibilityLabel={t('userFoods.archiveA11y', { name: item.name })}
                onPress={() => archive(item)}
                style={form.iconButton}
              >
                <AppIcon name="archive" size={sizes.iconMd} color={colors.text.secondary} />
              </Pressable>
            }
          />
        )}
        ListEmptyComponent={
          <ListStatus
            testID="user-foods-list"
            loading={!search.notSearchable && query.isPending}
            errorText={!search.notSearchable && query.isError ? t(query.error.translationKey) : null}
            onRetry={() => void query.refetch()}
            emptyText={emptyText}
            action={
              !search.searching ? (
                <Pressable testID="user-foods-empty-create" accessibilityRole="button" onPress={create} style={form.button}>
                  <Text style={form.linkText}>{t('userFoods.create')}</Text>
                </Pressable>
              ) : null
            }
          />
        }
        ListFooterComponent={query.isFetchingNextPage ? <ListStatus testID="user-foods-more" loading /> : null}
      />
    </View>
  );
}
