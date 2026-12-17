// apps/mobile/src/features/diet/screens/FoodPickerScreen.tsx
// CP-N3.2 (Tarefa 4) — Escolher um alimento de Meus alimentos, com quantidade
// e unidade. Usado pelo editor de refeição da dieta e pelo de refeição salva.
//
// • Busca: useUserFoodSearch (debounce DIET_SEARCH_DEBOUNCE_MS; só ATIVOS — a
//   API filtra; termo que normaliza vazio não chama a API e mostra
//   errors.validation.name_not_searchable). Rolagem infinita.
// • "Criar novo alimento": abre o UserFoodForm com returnTo 'FoodPicker'
//   (cota do grátis antes: no limite abre o paywall 'quota_exhausted'). O
//   formulário volta com popTo + createdUserFoodId (merge) e o alimento novo
//   já fica escolhido.
// • Passo 2 (na própria tela — sem Modal, nada de Modal sobre Modal no iOS):
//   quantidade (> 0, mensagem própria) + unidade (UnitPicker: SÓ as que dão
//   conta — decisão 4; padrão pela conta: métrico g, imperial oz) e o total
//   ao vivo (computeItemNutrients, a mesma conta da API).
// • Entrega pelo canal de requestId (deliverFoodPickerResult) e volta.

import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  DIET_ITEM_QUANTITY_MAX,
  computeItemNutrients,
  spacing,
  type DietUnitChoice,
  type UserFoodResponse,
} from '@blendi/shared';

import { keyboardAccessoryId, NumericKeyboardAccessory } from '../../../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import type { TranslationKey } from '../../../locales/i18n';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { ProLockBadge } from '../components/ProLockBadge';
import { UnitPicker, useDefaultUnitChoice } from '../components/UnitPicker';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { DietSearchField, ListStatus, UserFoodRow, useUserFoodSearch } from '../components/UserFoodListParts';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { DIET_QUANTITY_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useUserFoodsQuotaGate } from '../hooks/useDietQuotaGate';
import { useUserFood } from '../hooks/useUserFoods';
import { dietUnresolvedMessageKey } from '../model/dietDraftValidation';
import { deliverFoodPickerResult } from '../model/foodPickerResult';
import { readFormDecimal } from '../model/userFoodForm';

const QUANTITY_ACCESSORY_ID = 'food-picker-quantity';

interface Selection {
  id: string;
  /** O alimento da lista (sem ele, lê do cache/servidor: alimento recém-criado). */
  food?: UserFoodResponse;
}

export function FoodPickerScreen({ navigation, route }: TrackStackScreenProps<'FoodPicker'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const { target, createdUserFoodId } = route.params;
  const [selection, setSelection] = useState<Selection | null>(null);
  // Fica aqui (e não no passo 1): "Trocar alimento" volta com a busca como estava.
  const search = useUserFoodSearch();
  // B2: toque duplo em "Adicionar" (antes da transição de volta) entregaria
  // duas vezes — o editor criaria dois itens. Uma entrega por abertura.
  const deliveredRef = useRef(false);

  // Voltou do "Criar novo alimento" com o id do alimento criado: já escolhe.
  useEffect(() => {
    if (!createdUserFoodId) return;
    setSelection({ id: createdUserFoodId });
    navigation.setParams({ createdUserFoodId: undefined });
  }, [createdUserFoodId, navigation]);

  const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.background.primary } });

  return (
    <View style={styles.root} testID="food-picker-screen">
      <DietScreenHeader
        title={selection ? t('foodPicker.amountTitle') : t('foodPicker.title')}
        onBack={() => (selection ? setSelection(null) : navigation.goBack())}
        testID="food-picker-header"
      />
      {selection ? (
        <AmountStep
          selection={selection}
          onChangeFood={() => setSelection(null)}
          onConfirm={result => {
            if (deliveredRef.current) return;
            deliveredRef.current = true;
            deliverFoodPickerResult(target.requestId, result);
            navigation.goBack();
          }}
        />
      ) : (
        <SearchStep
          search={search}
          onSelect={food => setSelection({ id: food.id, food })}
          onCreate={() => navigation.navigate('UserFoodForm', { returnTo: 'FoodPicker' })}
        />
      )}
    </View>
  );
}

// ─── Passo 1: busca ───────────────────────────────────────────────────────────

function SearchStep({
  search,
  onSelect,
  onCreate,
}: {
  search: ReturnType<typeof useUserFoodSearch>;
  onSelect: (food: UserFoodResponse) => void;
  onCreate: () => void;
}) {
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const gate = useUserFoodsQuotaGate();
  const { query } = search;

  const styles = StyleSheet.create({
    top: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.md },
    list: { paddingHorizontal: spacing.xl, paddingBottom: spacing['4xl'] },
    createRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });

  const create = () => {
    if (gate.ensureCanCreate()) onCreate();
  };

  const createButton = (
    <View style={styles.createRow}>
      <Pressable
        testID="food-picker-create"
        accessibilityRole="button"
        accessibilityLabel={gate.atLimit ? t('foodPicker.createNewLockedA11y') : t('foodPicker.createNew')}
        onPress={create}
        style={[form.button, form.grow]}
      >
        <Text style={form.linkText}>{t('foodPicker.createNew')}</Text>
      </Pressable>
      {gate.atLimit ? <ProLockBadge iconOnly testID="food-picker-create-lock" /> : null}
    </View>
  );

  let emptyText: string | null = null;
  if (search.notSearchable) emptyText = t('errors.validation.name_not_searchable');
  else if (search.searching) emptyText = t('foodPicker.noResults');
  else emptyText = t('foodPicker.empty');

  return (
    <>
      <View style={styles.top}>
        <DietSearchField
          testID="food-picker-search"
          value={search.term}
          onChangeText={search.setTerm}
          placeholder={t('foodPicker.searchPlaceholder')}
        />
        {createButton}
      </View>
      <FlatList
        data={search.items}
        keyExtractor={food => food.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        onEndReached={search.loadMore}
        renderItem={({ item }) => (
          <UserFoodRow
            food={item}
            testID={`food-picker-item-${item.id}`}
            accessibilityLabel={t('foodPicker.chooseA11y', { name: item.name })}
            onPress={() => onSelect(item)}
          />
        )}
        ListEmptyComponent={
          <ListStatus
            testID="food-picker-list"
            loading={!search.notSearchable && query.isPending}
            errorText={!search.notSearchable && query.isError ? t(query.error.translationKey) : null}
            onRetry={() => void query.refetch()}
            emptyText={emptyText}
          />
        }
        ListFooterComponent={
          query.isFetchingNextPage ? <ListStatus testID="food-picker-more" loading /> : null
        }
      />
    </>
  );
}

// ─── Passo 2: quantidade + unidade ────────────────────────────────────────────

interface AmountResult {
  food: UserFoodResponse;
  quantity: number;
  unit: DietUnitChoice['unit'];
  servingId?: string;
}

function AmountStep({
  selection,
  onChangeFood,
  onConfirm,
}: {
  selection: Selection;
  onChangeFood: () => void;
  onConfirm: (result: AmountResult) => void;
}) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const queryClient = useQueryClient();
  const { formatDecimal } = useFormatNumbers();
  const { unitLabel } = useDietFormat();
  const fetched = useUserFood(selection.food ? null : selection.id);
  const food = selection.food ?? fetched.data;
  const defaultChoice = useDefaultUnitChoice(food);
  const [picked, setPicked] = useState<DietUnitChoice | null>(null);
  const [quantityText, setQuantityText] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const choice = picked ?? defaultChoice;

  const quantity = readFormDecimal(quantityText, DIET_QUANTITY_DECIMALS);
  const live = useMemo(() => {
    if (!food || !choice || quantity === undefined || !Number.isFinite(quantity) || quantity <= 0) return null;
    return computeItemNutrients(food, quantity, choice.unit, choice.servingId);
  }, [choice, food, quantity]);

  let quantityError: string | null = null;
  if (quantity === undefined || Number.isNaN(quantity) || quantity <= 0) {
    quantityError = t('diet.errors.quantityPositive');
  } else if (quantity > DIET_ITEM_QUANTITY_MAX) {
    quantityError = t('errors.validation.number_range', {
      min: formatDecimal(0, DIET_QUANTITY_DECIMALS),
      max: formatDecimal(DIET_ITEM_QUANTITY_MAX, DIET_QUANTITY_DECIMALS),
    });
  }
  const reason = live && !live.ok ? t(dietUnresolvedMessageKey(live.error) as TranslationKey) : null;

  const styles = StyleSheet.create({ content: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing['4xl'] } });

  if (!food) {
    return (
      <ListStatus
        testID="food-picker-food"
        loading={!fetched.isError}
        errorText={fetched.isError ? t(fetched.error.translationKey) : null}
        onRetry={() => void fetched.refetch()}
      />
    );
  }

  const confirm = () => {
    setShowErrors(true);
    if (quantityError || !choice || quantity === undefined || reason) return;
    queryClient.setQueryData(dietQueryKeys.userFood(food.id), food);
    onConfirm({
      food,
      quantity,
      unit: choice.unit,
      ...(choice.unit === 'serving' && choice.servingId !== undefined && { servingId: choice.servingId }),
    });
  };

  const unitText = choice ? (choice.unit === 'serving' ? t('diet.common.servingGeneric') : unitLabel(choice.unit, quantity ?? 1)) : '';

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="food-picker-amount">
      <View style={form.card}>
        <Text style={form.sectionTitle} testID="food-picker-amount-name">
          {food.name}
        </Text>
        {food.brand ? <Text style={form.note}>{food.brand}</Text> : null}
        <Pressable testID="food-picker-change-food" accessibilityRole="button" onPress={onChangeFood}>
          <Text style={form.linkText}>{t('foodPicker.changeFood')}</Text>
        </Pressable>
      </View>

      <View>
        <Text style={form.label}>{t('diet.items.quantity')}</Text>
        <TextInput
          testID="food-picker-quantity"
          value={quantityText}
          onChangeText={setQuantityText}
          keyboardType="decimal-pad"
          inputAccessoryViewID={keyboardAccessoryId(QUANTITY_ACCESSORY_ID)}
          placeholder={t('diet.items.quantityPlaceholder')}
          placeholderTextColor={colors.text.tertiary}
          accessibilityLabel={unitText ? t('diet.a11y.labelWithUnit', { label: t('diet.items.quantity'), unit: unitText }) : t('diet.items.quantity')}
          style={[form.input, showErrors && quantityError ? form.inputError : null]}
        />
        {showErrors && quantityError ? (
          <Text style={form.fieldError} testID="food-picker-quantity-error">
            {quantityError}
          </Text>
        ) : null}
      </View>

      <View>
        <Text style={form.label}>{t('diet.items.unit')}</Text>
        <UnitPicker
          testID="food-picker-unit"
          food={food}
          value={choice}
          quantity={quantity !== undefined && Number.isFinite(quantity) ? quantity : 1}
          onChange={setPicked}
        />
      </View>

      {live?.ok ? (
        <NutrientTotalsRow totals={live} label={t('foodPicker.previewA11y', { name: food.name })} testID="food-picker-preview" />
      ) : null}
      {reason ? (
        <Text style={form.warning} testID="food-picker-reason">
          {reason}
        </Text>
      ) : null}

      <Pressable
        testID="food-picker-confirm"
        accessibilityRole="button"
        accessibilityState={{ disabled: !choice }}
        disabled={!choice}
        onPress={confirm}
        style={[form.button, form.primary, !choice && form.disabled]}
      >
        <Text style={[form.buttonText, form.primaryText]}>{t('foodPicker.add')}</Text>
      </Pressable>
      <NumericKeyboardAccessory nativeID={QUANTITY_ACCESSORY_ID} isLastField onNext={() => undefined} />
    </ScrollView>
  );
}
