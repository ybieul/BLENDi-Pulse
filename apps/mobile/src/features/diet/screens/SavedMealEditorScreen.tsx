// apps/mobile/src/features/diet/screens/SavedMealEditorScreen.tsx
// CP-N3.2 (Tarefa 6) — Criar/editar uma refeição salva.
//
// • Campos: nome (SAVED_MEAL_NAME_MAX_LENGTH), refeição sugerida (os
//   MEAL_SLOTS do app, ou nenhuma) e os itens com o MESMO editor da opção da
//   dieta (DietItemsEditor): alimentos com quantidade/unidade (FoodPicker pelo
//   canal de requestId) ou o total da refeição.
// • Itens sem id no servidor: ids locais (model/savedMealForm.ts) que saem
//   antes do POST/PATCH. Total ao vivo pela conta do shared; item que não
//   dá conta (ou sem o alimento carregado) bloqueia salvar.
// • POST com clientRequestId estável (reenvio reusa; 200 de reenvio com
//   conteúdo diferente → PATCH em seguida). PATCH só com o que mudou.
// • 403 plan/pro-required (data.limit 'saved_meals') → paywall
//   'quota_exhausted' mantendo o rascunho. Escrever precisa de internet.
// • Apagar (com Desfazer) volta para a lista, que mostra o toast.
// Usar a refeição salva no Painel é do N3.3.

import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MEAL_SLOTS,
  SAVED_MEAL_ITEMS_MAX,
  SAVED_MEAL_NAME_MAX_LENGTH,
  sizes,
  spacing,
  type SavedMealResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { toDietServiceError } from '../api/dietServiceError';
import { DietItemsEditor } from '../components/DietItemsEditor';
import { AppIcon } from '../../../components/surface/icons';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { ListStatus } from '../components/UserFoodListParts';
import { scheduleDietDeletion } from '../hooks/dietUndo';
import { useDiscardChangesGuard } from '../hooks/useDiscardChangesGuard';
import { DIET_QUANTITY_DECIMALS } from '../hooks/useDietFormat';
import { useCreateSavedMeal, useUpdateSavedMeal } from '../hooks/useDietMutations';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useRestoreArchivedFood } from '../hooks/useRestoreArchivedFood';
import { useIsOnline, useRequireOnline } from '../hooks/useRequireOnline';
import { useSavedMeal } from '../hooks/useSavedMeals';
import { useScrollToFocusedField } from '../hooks/useScrollToFocusedField';
import { useStableClientRequestId } from '../hooks/useStableClientRequestId';
import { useUserFoodsByIds } from '../hooks/useUserFoods';
import type { DietDraftItem, DietDraftTotals, DietItemPatch } from '../model/dietDraft';
import { createFoodPickerRequestId, useFoodPickerResult } from '../model/foodPickerResult';
import {
  buildSavedMealPatch,
  computeSavedMealLiveTotals,
  emptySavedMealDraft,
  savedMealDraftFromResponse,
  savedMealDraftSignature,
  savedMealDraftToInput,
  savedMealErrorsFromServer,
  validateSavedMealDraft,
  type SavedMealDraft,
  type SavedMealDraftFromServer,
} from '../model/savedMealForm';
import { translateValidationMessage } from '../model/validationMessages';

const ITEMS_ACCESSORY_ID = 'saved-meal-editor-items';

export function SavedMealEditorScreen({ navigation, route }: TrackStackScreenProps<'SavedMealEditor'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const savedMealId = route.params?.savedMealId;
  const existing = useSavedMeal(savedMealId);
  const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.background.primary } });

  if (savedMealId && !existing.data) {
    return (
      <View style={styles.root} testID="saved-meal-editor-screen">
        <DietScreenHeader title={t('savedMeals.editor.titleEdit')} onBack={() => navigation.goBack()} testID="saved-meal-editor-header" />
        <ListStatus
          testID="saved-meal-editor"
          loading={!existing.isError}
          errorText={existing.isError ? t('savedMeals.editor.loadError') : null}
          onRetry={() => void existing.refetch()}
        />
      </View>
    );
  }
  return <SavedMealEditorBody navigation={navigation} route={route} original={existing.data ?? null} />;
}

function withItemPatch(item: DietDraftItem, patch: DietItemPatch): DietDraftItem {
  const next = { ...item, ...patch };
  // Saiu de 'serving': a porção não vale mais (o schema recusa servingId com outra unidade).
  if (next.kind === 'food' && next.unit !== 'serving' && next.servingId !== undefined) {
    const rest = { ...next };
    delete rest.servingId;
    return rest;
  }
  return next;
}

function SavedMealEditorBody({
  navigation,
  original,
}: TrackStackScreenProps<'SavedMealEditor'> & { original: SavedMealResponse | null }) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const insets = useSafeAreaInsets();
  const { formatDecimal } = useFormatNumbers();

  const [initial] = useState<SavedMealDraftFromServer>(() =>
    original ? savedMealDraftFromResponse(original) : { draft: emptySavedMealDraft(), serverItems: new Map() },
  );
  const serverItems = initial.serverItems;
  const [draft, setDraft] = useState<SavedMealDraft>(initial.draft);
  const initialSignature = useRef(savedMealDraftSignature(initial.draft));
  const [pickedFoods, setPickedFoods] = useState<ReadonlyMap<string, UserFoodResponse>>(new Map());
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<ReturnType<typeof savedMealErrorsFromServer> | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const itemsBlockY = useRef(0);

  const create = useCreateSavedMeal();
  const update = useUpdateSavedMeal();
  const saving = create.isPending || update.isPending;
  // B2: trava síncrona contra toque duplo (o isPending só muda no próximo render).
  const submittingRef = useRef(false);
  const { clientRequestId, renew } = useStableClientRequestId();
  const { handleProRequiredError } = useDietPaywall();
  const restoreFood = useRestoreArchivedFood();
  const requireOnline = useRequireOnline();
  const isOnline = useIsOnline();
  const { scrollRef, registerField, onFieldFocus, onNestedFieldFocus, onFieldBlur, scrollToField } = useScrollToFocusedField();
  const { allowLeave } = useDiscardChangesGuard(navigation, () => savedMealDraftSignature(draft) !== initialSignature.current);

  // Alimentos dos itens (rótulo da porção, unidades e total ao vivo) + os escolhidos agora.
  const userFoodIds = useMemo(
    () => draft.items.flatMap(item => (item.kind === 'food' ? [item.userFoodId] : [])),
    [draft.items],
  );
  const loaded = useUserFoodsByIds(userFoodIds);
  const foods = useMemo(() => {
    const merged = new Map(loaded.foods);
    for (const [id, food] of pickedFoods) if (!merged.has(id)) merged.set(id, food);
    return merged;
  }, [loaded.foods, pickedFoods]);
  const live = useMemo(() => computeSavedMealLiveTotals(draft.items, foods, serverItems), [draft.items, foods, serverItems]);

  const [requestId] = useState(createFoodPickerRequestId);
  useFoodPickerResult(requestId, result => {
    setPickedFoods(previous => new Map(previous).set(result.food.id, result.food));
    setDraft(previous => ({
      ...previous,
      items: [
        ...previous.items,
        {
          kind: 'food',
          id: generateClientRequestId(),
          userFoodId: result.food.id,
          quantity: result.quantity,
          unit: result.unit,
          ...(result.servingId !== undefined && { servingId: result.servingId }),
        },
      ],
    }));
  });

  const change = (updater: (previous: SavedMealDraft) => SavedMealDraft) => {
    setDraft(updater);
    if (serverErrors) setServerErrors(null);
  };

  const validation = useMemo(() => validateSavedMealDraft(draft), [draft]);
  const message = (raw: string | undefined) =>
    raw ? translateValidationMessage(raw, t, value => formatDecimal(value, DIET_QUANTITY_DECIMALS)) : null;
  const fieldError = (key: string) => message(serverErrors?.fieldErrors[key] ?? (attempted ? validation.fieldErrors[key] : undefined));
  const itemErrors: Record<string, string> = { ...(attempted ? validation.itemErrors : {}), ...(serverErrors?.itemErrors ?? {}) };
  const totalsErrors: Partial<Record<keyof DietDraftTotals, string>> = {};
  for (const field of ['calories', 'protein', 'carbs', 'fat'] as const) {
    const raw = serverErrors?.fieldErrors[`totals.${field}`] ?? (attempted ? validation.fieldErrors[`totals.${field}`] : undefined);
    if (raw) totalsErrors[field] = raw;
  }

  const leave = () => {
    allowLeave();
    navigation.goBack();
  };

  const save = async () => {
    if (saving || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submit();
    } finally {
      submittingRef.current = false;
    }
  };

  const submit = async () => {
    setAttempted(true);
    setFormError(null);
    const blocked = draft.mode === 'foods' && live.blockingItemIds.size > 0;
    if (!validation.ok || blocked) {
      const nameOrSlot = validation.fieldErrors.name ?? validation.fieldErrors.mealSlot;
      scrollToField(nameOrSlot ? 'name' : 'items');
      setFormError(t(blocked ? 'savedMeals.editor.fixItems' : 'userFoods.form.fixErrors'));
      return;
    }
    if (!requireOnline()) return;
    const input = savedMealDraftToInput(draft);
    try {
      if (original) {
        const patch = buildSavedMealPatch(original, input);
        if (patch) await update.mutateAsync({ id: original.id, patch });
      } else {
        const result = await create.mutateAsync({ ...input, clientRequestId });
        if (!result.created) {
          // Reenvio (200) devolveu a JÁ gravada: se o rascunho mudou desde então, PATCH (E3).
          const patch = buildSavedMealPatch(result.savedMeal, input);
          if (patch) await update.mutateAsync({ id: result.savedMeal.id, patch });
        }
        renew();
      }
      leave();
    } catch (error) {
      const typed = toDietServiceError(error);
      if (handleProRequiredError(typed)) return;
      if (typed.errors.length > 0) setServerErrors(savedMealErrorsFromServer(draft, typed.errors));
      setFormError(t(typed.translationKey));
    }
  };

  const remove = () => {
    if (!original || !requireOnline()) return;
    allowLeave();
    scheduleDietDeletion({ kind: 'savedMeal', id: original.id }, t('savedMeals.deleted'));
    navigation.goBack();
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { padding: spacing.xl, gap: spacing['2xl'], paddingBottom: spacing['4xl'] },
    footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.lg, gap: spacing.sm },
  });

  const nameError = fieldError('name');
  const itemsError = fieldError('items');

  return (
    <View style={styles.root} testID="saved-meal-editor-screen">
      <DietScreenHeader
        title={original ? t('savedMeals.editor.titleEdit') : t('savedMeals.editor.titleNew')}
        onBack={() => navigation.goBack()}
        testID="saved-meal-editor-header"
        right={
          original ? (
            <Pressable
              testID="saved-meal-editor-delete"
              accessibilityRole="button"
              accessibilityLabel={t('savedMeals.deleteA11y', { name: original.name })}
              onPress={remove}
              style={form.iconButton}
            >
              <AppIcon name="trash" size={sizes.iconLg} color={colors.text.primary} />
            </Pressable>
          ) : null
        }
      />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View onLayout={registerField('name')}>
          <Text style={form.label}>{t('savedMeals.editor.name')}</Text>
          <TextInput
            testID="saved-meal-editor-name"
            value={draft.name}
            onChangeText={name => change(previous => ({ ...previous, name }))}
            maxLength={SAVED_MEAL_NAME_MAX_LENGTH}
            placeholder={t('savedMeals.editor.namePlaceholder')}
            placeholderTextColor={colors.text.tertiary}
            accessibilityLabel={t('savedMeals.editor.name')}
            onFocus={() => onFieldFocus('name')}
            onBlur={() => onFieldBlur('name')}
            style={[form.input, nameError ? form.inputError : null]}
          />
          {nameError ? (
            <Text style={form.fieldError} testID="saved-meal-editor-name-error">
              {nameError}
            </Text>
          ) : null}
        </View>

        <View onLayout={registerField('slot')}>
          <Text style={form.label}>{t('savedMeals.editor.slot')}</Text>
          <View style={form.chips} accessibilityRole="radiogroup">
            {[null, ...MEAL_SLOTS].map(slot => {
              const selected = draft.mealSlot === slot;
              const label = slot === null ? t('savedMeals.editor.slotNone') : t(`diary.meals.${slot}`);
              return (
                <Pressable
                  key={slot ?? 'none'}
                  testID={`saved-meal-editor-slot-${slot ?? 'none'}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, checked: selected }}
                  accessibilityLabel={label}
                  onPress={() => change(previous => ({ ...previous, mealSlot: slot }))}
                  style={[form.chip, selected && form.chipSelected]}
                >
                  <Text style={[form.chipText, selected && form.chipTextSelected]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={form.section}
          onLayout={event => {
            registerField('items')(event);
            itemsBlockY.current = event.nativeEvent.layout.y;
          }}
        >
          <Text style={form.sectionTitle}>{t('savedMeals.editor.items')}</Text>
          <DietItemsEditor
            testID="saved-meal-editor-items"
            mode={draft.mode}
            onModeChange={mode => change(previous => ({ ...previous, mode }))}
            items={draft.items}
            foods={foods}
            loadingFoodIds={loaded.loadingIds}
            serverItems={serverItems}
            onUpdateItem={(itemId, patch) =>
              change(previous => ({
                ...previous,
                items: previous.items.map(item => (item.id === itemId ? withItemPatch(item, patch) : item)),
              }))
            }
            onRemoveItem={itemId => change(previous => ({ ...previous, items: previous.items.filter(item => item.id !== itemId) }))}
            onAddFood={() => navigation.navigate('FoodPicker', { target: { kind: 'savedMeal', requestId } })}
            onRestoreFood={id => void restoreFood.restore(id)}
            restoringFoodIds={restoreFood.restoringIds}
            maxItems={SAVED_MEAL_ITEMS_MAX}
            totals={draft.totals}
            onTotalsChange={totals => change(previous => ({ ...previous, totals }))}
            itemErrors={itemErrors}
            totalsErrors={totalsErrors}
            sumTotals={draft.mode === 'foods' ? live.totals : undefined}
            accessoryId={ITEMS_ACCESSORY_ID}
            onFieldFocus={(key, y) => onNestedFieldFocus(key, itemsBlockY.current + y)}
          />
          {itemsError ? (
            <Text style={form.fieldError} testID="saved-meal-editor-items-error">
              {itemsError}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {!isOnline ? (
          <Text style={form.note} testID="saved-meal-editor-offline">
            {t('savedMeals.editor.offlineNote')}
          </Text>
        ) : null}
        {formError ? (
          <Text style={form.error} testID="saved-meal-editor-error" accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}
        <Pressable
          testID="saved-meal-editor-save"
          accessibilityRole="button"
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          onPress={() => void save()}
          style={[form.button, form.primary, saving && form.disabled]}
        >
          <Text style={[form.buttonText, form.primaryText]}>{saving ? t('savedMeals.editor.saving') : t('savedMeals.editor.save')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
