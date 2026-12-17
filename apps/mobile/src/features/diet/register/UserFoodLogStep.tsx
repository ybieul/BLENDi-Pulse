// apps/mobile/src/features/diet/register/UserFoodLogStep.tsx
// CP-N3.3 (Tarefa 6, T5) — "Meus alimentos" DENTRO da folha do "+" (sem
// navegar para o FoodPicker da TrackStack: nada de Modal + pilha ao mesmo
// tempo):
//
//   1. Busca — useUserFoodSearch (debounce DIET_SEARCH_DEBOUNCE_MS; só
//      ATIVOS, como no N3.2; termo que normaliza vazio não chama a API).
//      Termo vazio: dica + a lista toda. Sem nenhum alimento: texto + atalho
//      "Cadastrar em Meus alimentos" (fecha a folha e abre a tela do N3.2 —
//      criar continua lá, com a cota do grátis; aqui só se registra).
//   2. Quanto e em qual refeição — quantidade (teclado numérico com a barra
//      Próximo/Concluir), unidade (UnitPicker: só as que dão conta; padrão
//      pela conta), total AO VIVO (previewUserFoodTotals — a conta da API),
//      o MOTIVO quando não dá conta, e a refeição (MEAL_SLOT sugerida pela
//      hora local, trocável). Juntos numa tela só: um toque a menos.
//   3. Registrar → logUserFoodOrQueue (servidor calcula; sem internet vai
//      para a fila com os valores do aparelho). Cotas do grátis NÃO se
//      aplicam: registrar não cria alimento.
// "Voltar" do cabeçalho volta do passo 2 para a busca (onBackHandler).

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  DIET_ITEM_QUANTITY_MAX,
  computeItemNutrients,
  spacing,
  type DietUnitChoice,
  type LocalDate,
  type MealSlot,
  type UserFoodResponse,
} from '@blendi/shared';

import { keyboardAccessoryId, NumericKeyboardAccessory } from '../../../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import type { TranslationKey } from '../../../locales/i18n';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { UnitPicker, useDefaultUnitChoice } from '../components/UnitPicker';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { DietSearchField, ListStatus, UserFoodRow, useUserFoodSearch } from '../components/UserFoodListParts';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { DIET_QUANTITY_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { logUserFoodOrQueue } from '../marking/dietLogActions';
import { dietUnresolvedMessageKey } from '../model/dietDraftValidation';
import { readFormDecimal } from '../model/userFoodForm';
import { RegisterMealSlotPicker } from './RegisterMealSlotPicker';
import { useRegisterLogSubmit, type RegisterLogCallbacks } from './useRegisterLogSubmit';

const QUANTITY_ACCESSORY_ID = 'register-user-food-quantity';
const TEST_ID = 'register-user-food';

export interface UserFoodLogStepProps {
  localDate: LocalDate;
  /** Refeição sugerida (pela hora local, a da abertura da folha). */
  initialMealSlot: MealSlot;
  /** Registrado (ou na fila), erro tardio e "ocupada": quem decide é a folha (RegisterSheet). */
  callbacks: RegisterLogCallbacks;
  /** Sem alimentos: fecha a folha e abre Meus alimentos. */
  onOpenUserFoods: () => void;
  /** Liga o "Voltar" do cabeçalho: true = tratado aqui (voltou para a busca). */
  onBackHandler: (handler: (() => boolean) | null) => void;
}

export function UserFoodLogStep({ localDate, initialMealSlot, callbacks, onOpenUserFoods, onBackHandler }: UserFoodLogStepProps) {
  const [food, setFood] = useState<UserFoodResponse | null>(null);
  // Fica aqui (e não no passo 1): "Escolher outro alimento" volta com a busca como estava.
  const search = useUserFoodSearch();

  useEffect(() => {
    onBackHandler(
      food
        ? () => {
            setFood(null);
            return true;
          }
        : null,
    );
  }, [food, onBackHandler]);
  useEffect(() => () => onBackHandler(null), [onBackHandler]);

  return food ? (
    <AmountStep
      key={food.id}
      food={food}
      localDate={localDate}
      initialMealSlot={initialMealSlot}
      onChangeFood={() => setFood(null)}
      callbacks={callbacks}
    />
  ) : (
    <SearchStep search={search} onSelect={setFood} onOpenUserFoods={onOpenUserFoods} />
  );
}

// ─── Passo 1: busca ───────────────────────────────────────────────────────────

function SearchStep({
  search,
  onSelect,
  onOpenUserFoods,
}: {
  search: ReturnType<typeof useUserFoodSearch>;
  onSelect: (food: UserFoodResponse) => void;
  onOpenUserFoods: () => void;
}) {
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const { query } = search;
  const styles = StyleSheet.create({ body: { gap: spacing.md } });

  const noFoodsAtAll = !search.searching && !search.notSearchable && query.isSuccess && search.items.length === 0;
  let emptyText: string | null = null;
  if (search.notSearchable) emptyText = t('errors.validation.name_not_searchable');
  else if (search.searching) emptyText = t('register.userFood.noResults');
  else emptyText = t('register.userFood.empty');

  return (
    <View style={styles.body} testID={`${TEST_ID}-search-step`}>
      {noFoodsAtAll ? null : (
        <DietSearchField
          testID={`${TEST_ID}-search`}
          value={search.term}
          onChangeText={search.setTerm}
          placeholder={t('foodPicker.searchPlaceholder')}
        />
      )}
      {!noFoodsAtAll && search.term.trim().length === 0 ? (
        <Text style={form.note} testID={`${TEST_ID}-hint`}>
          {t('register.userFood.hint')}
        </Text>
      ) : null}
      {search.items.map(item => (
        <UserFoodRow
          key={item.id}
          food={item}
          testID={`${TEST_ID}-item-${item.id}`}
          accessibilityLabel={t('register.userFood.chooseA11y', { name: item.name })}
          onPress={() => onSelect(item)}
        />
      ))}
      {search.items.length === 0 ? (
        <ListStatus
          testID={`${TEST_ID}-list`}
          loading={!search.notSearchable && query.isPending}
          errorText={!search.notSearchable && query.isError ? t(query.error.translationKey) : null}
          onRetry={() => void query.refetch()}
          emptyText={emptyText}
          action={
            noFoodsAtAll ? (
              <Pressable testID={`${TEST_ID}-open-list`} accessibilityRole="button" onPress={onOpenUserFoods} style={form.button}>
                <Text style={form.linkText}>{t('register.userFood.openList')}</Text>
              </Pressable>
            ) : null
          }
        />
      ) : null}
      {query.hasNextPage ? (
        <Pressable
          testID={`${TEST_ID}-more`}
          accessibilityRole="button"
          accessibilityState={{ busy: query.isFetchingNextPage }}
          onPress={search.loadMore}
          style={form.button}
        >
          <Text style={form.linkText}>{t('register.diet.more')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ─── Passo 2: quanto + refeição ───────────────────────────────────────────────

function AmountStep({
  food,
  localDate,
  initialMealSlot,
  onChangeFood,
  callbacks,
}: {
  food: UserFoodResponse;
  localDate: LocalDate;
  initialMealSlot: MealSlot;
  onChangeFood: () => void;
  callbacks: RegisterLogCallbacks;
}) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const queryClient = useQueryClient();
  const { formatDecimal } = useFormatNumbers();
  const { unitLabel } = useDietFormat();
  const defaultChoice = useDefaultUnitChoice(food);
  const [picked, setPicked] = useState<DietUnitChoice | null>(null);
  const [quantityText, setQuantityText] = useState('');
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialMealSlot);
  const [showErrors, setShowErrors] = useState(false);
  const { isSaving, message, clearMessage, submit } = useRegisterLogSubmit(callbacks);
  const choice = picked ?? defaultChoice;

  const quantity = readFormDecimal(quantityText, DIET_QUANTITY_DECIMALS);
  const validQuantity = quantity !== undefined && Number.isFinite(quantity) && quantity > 0 && quantity <= DIET_ITEM_QUANTITY_MAX;
  const live = useMemo(() => {
    if (!choice || !validQuantity) return null;
    return computeItemNutrients(food, quantity, choice.unit, choice.servingId);
  }, [choice, food, quantity, validQuantity]);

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
  const canSave = choice !== null && !isSaving;

  const save = () => {
    setShowErrors(true);
    if (quantityError || !choice || quantity === undefined || reason) return;
    // O alimento fica no cache: a fila e o Diário o encontram sem internet.
    queryClient.setQueryData(dietQueryKeys.userFood(food.id), food);
    submit(
      () =>
        logUserFoodOrQueue(
          {
            food,
            quantity,
            unit: choice.unit,
            ...(choice.unit === 'serving' && choice.servingId !== undefined && { servingId: choice.servingId }),
            mealSlot,
            localDate,
          },
          { queryClient },
        ),
      reason ?? t('diet.unitPicker.noUnits'),
    );
  };

  const unitText = choice ? (choice.unit === 'serving' ? t('diet.common.servingGeneric') : unitLabel(choice.unit, validQuantity ? quantity : 1)) : '';
  const styles = StyleSheet.create({ body: { gap: spacing.xl } });

  return (
    <View style={styles.body} testID={`${TEST_ID}-amount-step`}>
      <View style={form.card}>
        <Text style={form.sectionTitle} testID={`${TEST_ID}-name`}>
          {food.name}
        </Text>
        {food.brand ? <Text style={form.note}>{food.brand}</Text> : null}
        <Pressable
          testID={`${TEST_ID}-change`}
          accessibilityRole="button"
          // Enviando: trocar desmontaria o passo e soltaria a trava (revisão M-1).
          accessibilityState={{ disabled: isSaving }}
          disabled={isSaving}
          onPress={onChangeFood}
        >
          <Text style={form.linkText}>{t('foodPicker.changeFood')}</Text>
        </Pressable>
      </View>

      <View>
        <Text style={form.label}>{t('diet.items.quantity')}</Text>
        <TextInput
          testID={`${TEST_ID}-quantity`}
          value={quantityText}
          onChangeText={text => {
            clearMessage();
            setQuantityText(text);
          }}
          keyboardType="decimal-pad"
          inputAccessoryViewID={keyboardAccessoryId(QUANTITY_ACCESSORY_ID)}
          placeholder={t('diet.items.quantityPlaceholder')}
          placeholderTextColor={colors.text.tertiary}
          accessibilityLabel={unitText ? t('diet.a11y.labelWithUnit', { label: t('diet.items.quantity'), unit: unitText }) : t('diet.items.quantity')}
          style={[form.input, showErrors && quantityError ? form.inputError : null]}
        />
        {showErrors && quantityError ? (
          <Text style={form.fieldError} testID={`${TEST_ID}-quantity-error`}>
            {quantityError}
          </Text>
        ) : null}
      </View>

      <View>
        <Text style={form.label}>{t('diet.items.unit')}</Text>
        <UnitPicker
          testID={`${TEST_ID}-unit`}
          food={food}
          value={choice}
          quantity={validQuantity ? quantity : 1}
          onChange={next => {
            clearMessage();
            setPicked(next);
          }}
        />
      </View>

      {live?.ok ? (
        <NutrientTotalsRow totals={live} label={t('foodPicker.previewA11y', { name: food.name })} testID={`${TEST_ID}-preview`} />
      ) : null}
      {reason ? (
        <Text style={form.warning} testID={`${TEST_ID}-reason`} accessibilityLiveRegion="polite">
          {reason}
        </Text>
      ) : null}

      <RegisterMealSlotPicker testID={`${TEST_ID}-meal`} value={mealSlot} onChange={setMealSlot} />

      {message ? (
        <Text style={form.error} testID={`${TEST_ID}-message`} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {message}
        </Text>
      ) : null}

      <Pressable
        testID={`${TEST_ID}-save`}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave, busy: isSaving }}
        disabled={!canSave}
        onPress={save}
        style={[form.button, form.primary, !canSave && form.disabled]}
      >
        <Text style={[form.buttonText, form.primaryText]}>{t('register.diet.save')}</Text>
      </Pressable>
      <NumericKeyboardAccessory nativeID={QUANTITY_ACCESSORY_ID} isLastField onNext={() => undefined} />
    </View>
  );
}
