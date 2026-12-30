// apps/mobile/src/features/diet/components/UserFoodListParts.tsx
// CP-N3.2 (Tarefas 4 e 5) — Peças comuns do FoodPicker e de Meus alimentos:
//   • useUserFoodSearch(): termo digitado → debounce (DIET_SEARCH_DEBOUNCE_MS,
//     via useDebouncedValue) → useUserFoodsInfinite. Termo que normaliza
//     vazio (só emoji/símbolos: "😀", "!!!") NÃO chama a API (o hook devolve notSearchable) e a
//     tela mostra errors.validation.name_not_searchable. Paginação: loadMore
//     no fim da lista (sem página repetida — flattenUniqueById).
//   • DietSearchField: campo de busca com limpar (maxLength do shared).
//   • UserFoodRow: nome, marca e "130 kcal por 100 g".
//   • ListStatus: carregando / erro com "Tentar de novo" / vazio.

import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppIcon } from '../../../components/surface/icons';
import { USER_FOOD_SEARCH_MAX_LENGTH, fontSizes, fonts, fontWeights, sizes, spacing, textLines, type UserFoodResponse } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDietFormat } from '../hooks/useDietFormat';
import { useUserFoodsInfinite } from '../hooks/useUserFoods';
import { useDietFormStyles } from './useDietFormStyles';

export function useUserFoodSearch() {
  const [term, setTerm] = useState('');
  const debounced = useDebouncedValue(term);
  const query = useUserFoodsInfinite(debounced);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);
  /** Há termo (já com o atraso) que filtra a lista. */
  const searching = debounced.trim().length > 0;
  return { term, setTerm, debounced, searching, query, items: query.items, notSearchable: query.notSearchable, loadMore };
}

export function DietSearchField({
  value,
  onChangeText,
  placeholder,
  testID,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  testID: string;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    icon: { position: 'absolute', left: spacing.lg },
    input: { flex: 1, paddingLeft: spacing.lg + sizes.iconMd + spacing.sm },
  });
  return (
    <View style={styles.row}>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        maxLength={USER_FOOD_SEARCH_MAX_LENGTH}
        style={[form.input, styles.input]}
      />
      <View style={styles.icon} pointerEvents="none">
        <AppIcon name="search" size={sizes.iconMd} color={colors.text.tertiary} />
      </View>
      {value.length > 0 ? (
        <Pressable
          testID={`${testID}-clear`}
          accessibilityRole="button"
          accessibilityLabel={t('foodPicker.clearSearch')}
          onPress={() => onChangeText('')}
          style={form.iconButton}
        >
          <AppIcon name="clear" size={sizes.iconMd} color={colors.text.secondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function UserFoodRow({
  food,
  onPress,
  accessibilityLabel,
  right,
  testID,
}: {
  food: UserFoodResponse;
  onPress: () => void;
  accessibilityLabel?: string;
  right?: ReactNode;
  testID: string;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatKcal } = useDietFormat();
  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: sizes.control,
      paddingVertical: spacing.md,
      borderBottomWidth: sizes.hairline,
      borderBottomColor: colors.surface.divider,
    },
    body: { flex: 1, gap: spacing.xs },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    meta: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });
  const perBase = t('userFoods.perBase', { kcal: formatKcal(food.calories), base: t(`diet.bases.${food.base}`) });
  const meta = food.brand ? t('userFoods.rowMeta', { brand: food.brand, perBase }) : perBase;
  return (
    <View style={styles.row} testID={testID}>
      <Pressable
        testID={`${testID}-open`}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? t('diet.a11y.twoSentences', { first: food.name, second: meta })}
        onPress={onPress}
        style={styles.body}
      >
        <Text style={styles.name} numberOfLines={textLines.double}>
          {food.name}
        </Text>
        <Text style={styles.meta} numberOfLines={textLines.single}>
          {meta}
        </Text>
      </Pressable>
      {right}
    </View>
  );
}

/** Carregando / erro com "Tentar de novo" / texto de vazio, centralizado. */
export function ListStatus({
  loading,
  errorText,
  onRetry,
  emptyText,
  action,
  testID,
}: {
  loading?: boolean;
  errorText?: string | null;
  onRetry?: () => void;
  emptyText?: string | null;
  action?: ReactNode;
  testID: string;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const styles = StyleSheet.create({ box: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing['3xl'] } });
  if (loading) {
    return (
      <View style={styles.box} testID={`${testID}-loading`} accessibilityLabel={t('diet.common.loading')}>
        <ActivityIndicator color={colors.surface.accentText} />
      </View>
    );
  }
  if (errorText) {
    return (
      <View style={styles.box} testID={`${testID}-error`}>
        <Text style={form.error}>{errorText}</Text>
        {onRetry ? (
          <Pressable testID={`${testID}-retry`} accessibilityRole="button" onPress={onRetry} style={form.button}>
            <Text style={form.linkText}>{t('userFoods.retry')}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  if (!emptyText) return null;
  return (
    <View style={styles.box} testID={`${testID}-empty`}>
      <Text style={form.note}>{emptyText}</Text>
      {action}
    </View>
  );
}
