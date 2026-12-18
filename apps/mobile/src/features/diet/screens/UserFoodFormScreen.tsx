// apps/mobile/src/features/diet/screens/UserFoodFormScreen.tsx
// CP-N3.2 (Tarefa 5) — Criar/editar um alimento de Meus alimentos.
//
// • Campos: nome (D9: precisa de letra ou número — errors.validation.
//   name_not_searchable), marca, base (por 100 g / 100 ml / unidade, com
//   texto que explica; na edição a base não muda — o PATCH é strict),
//   kcal/P/C/G da base (kcal vazio = calculado pelos macros; aviso de kcal ×
//   macros sem bloquear), peso da unidade, porções (rótulo + g ou ml; até
//   USER_FOOD_SERVINGS_MAX) e "Avançado" recolhido (densidade e estado).
// • Validação: a do shared (model/userFoodForm.ts → createUserFoodSchema),
//   erros no campo; os do servidor (400 errors[]) também.
// • POST com clientRequestId ESTÁVEL (useStableClientRequestId): o reenvio
//   depois de timeout usa o mesmo; só muda depois do sucesso. Se o servidor
//   devolver o JÁ gravado (200 de reenvio) e o formulário mudou, manda o
//   PATCH em seguida (risco E3). M4: se o gravado tem OUTRA base, não há
//   PATCH (os macros seriam de outra base e o PATCH não muda a base): avisa
//   e abre a edição do alimento gravado, com os dados do servidor.
// • Imperial (decisão registrada no CP-N3.2): o formulário fica em g/ml
//   (bases por 100 g / 100 ml / unidade, peso da unidade em g, densidade em
//   g/ml, porções em g ou ml) também na conta imperial — a base de um rótulo
//   nutricional é métrica. Só a unidade PADRÃO ao adicionar segue a conta (oz).
// • PATCH só com o que mudou (buildUserFoodPatch). Nada mudou → só volta.
// • 403 plan/pro-required (data.limit 'user_foods') → paywall
//   'quota_exhausted' mantendo o formulário (useDietPaywall).
// • Escrever precisa de internet ("Precisa de internet"); ler, não.
// • returnTo 'FoodPicker': ao criar, volta para o FoodPicker que já está na
//   pilha (popTo + merge — no React Navigation 7 o navigate EMPILHARIA outro
//   FoodPicker) com createdUserFoodId: o alimento novo já fica escolhido.

import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackActions } from '@react-navigation/native';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import {
  USER_FOOD_BASES,
  USER_FOOD_BRAND_MAX_LENGTH,
  USER_FOOD_NAME_MAX_LENGTH,
  USER_FOOD_SERVINGS_MAX,
  USER_FOOD_SERVING_LABEL_MAX_LENGTH,
  USER_FOOD_STATES,
  buildUserFoodPatch,
  sizes,
  spacing,
  type SavedMealListResponse,
  type UserFoodBase,
  type UserFoodResponse,
} from '@blendi/shared';

import { keyboardAccessoryId, NumericKeyboardAccessory } from '../../../components/ui/NumericKeyboardAccessory';
import { WithInfo } from '../../../components/ui/InfoButton';
import { InfoTopicButton } from '../../../components/ui/infoTopics';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useNumericFieldChain } from '../../../hooks/useNumericFieldChain';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { toDietServiceError } from '../api/dietServiceError';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { ListStatus } from '../components/UserFoodListParts';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { useDiscardChangesGuard } from '../hooks/useDiscardChangesGuard';
import { DIET_MACRO_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useCreateUserFood, useUpdateUserFood } from '../hooks/useDietMutations';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useDietPlan } from '../hooks/useDietPlan';
import { useIsOnline, useRequireOnline } from '../hooks/useRequireOnline';
import { useScrollToFocusedField } from '../hooks/useScrollToFocusedField';
import { useStableClientRequestId } from '../hooks/useStableClientRequestId';
import { useUserFood } from '../hooks/useUserFoods';
import { servingIdsInUse } from '../model/dietUsage';
import {
  canAddServing,
  editableFromInput,
  emptyUserFoodForm,
  newServingDraft,
  readUserFoodForm,
  userFoodErrorsFromIssues,
  userFoodFormFromResponse,
  userFoodFormSignature,
  type ServingMeasure,
  type UserFoodFormState,
  type UserFoodServingDraft,
} from '../model/userFoodForm';
import { translateValidationMessage } from '../model/validationMessages';

const NUMBER_ACCESSORY_ID = 'user-food-form-numbers';
const EXTRA_ACCESSORY_ID = 'user-food-form-extra';
const NUMBER_FIELDS = ['calories', 'protein', 'carbs', 'fat', 'unitWeight'] as const;
type NumberField = (typeof NUMBER_FIELDS)[number];
const MACRO_FIELDS = ['calories', 'protein', 'carbs', 'fat'] as const;

/** Seção (onde a tela rola) de cada chave de erro. */
function sectionOfError(key: string): string {
  if (key.startsWith('servings')) return 'servings';
  if (key === 'density' || key === 'state') return 'advanced';
  if ((MACRO_FIELDS as readonly string[]).includes(key)) return 'nutrients';
  return key;
}

export function UserFoodFormScreen({ navigation, route }: TrackStackScreenProps<'UserFoodForm'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const userFoodId = route.params?.userFoodId;
  const existing = useUserFood(userFoodId);
  const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.background.primary } });

  if (userFoodId && !existing.data) {
    return (
      <View style={styles.root} testID="user-food-form-screen">
        <DietScreenHeader title={t('userFoods.form.titleEdit')} onBack={() => navigation.goBack()} testID="user-food-form-header" />
        <ListStatus
          testID="user-food-form"
          loading={!existing.isError}
          errorText={existing.isError ? t('userFoods.form.loadError') : null}
          onRetry={() => void existing.refetch()}
        />
      </View>
    );
  }

  return <UserFoodFormBody navigation={navigation} route={route} original={existing.data ?? null} />;
}

function UserFoodFormBody({
  navigation,
  route,
  original,
}: TrackStackScreenProps<'UserFoodForm'> & { original: UserFoodResponse | null }) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { formatDecimal } = useFormatNumbers();
  const { formatInputNumber, formatKcal } = useDietFormat();
  const returnTo = route.params?.returnTo;

  const [state, setState] = useState<UserFoodFormState>(() =>
    original ? userFoodFormFromResponse(original, formatInputNumber) : emptyUserFoodForm(),
  );
  const initialSignature = useRef(userFoodFormSignature(state));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const create = useCreateUserFood();
  const update = useUpdateUserFood();
  const saving = create.isPending || update.isPending;
  // B2: o isPending só muda no próximo render — dois toques no mesmo quadro
  // passariam juntos. A trava síncrona fica aqui.
  const submittingRef = useRef(false);
  const { clientRequestId, renew } = useStableClientRequestId();
  const { handleProRequiredError } = useDietPaywall();
  const requireOnline = useRequireOnline();
  const isOnline = useIsOnline();
  const dietPlan = useDietPlan();
  const { scrollRef, registerField, onFieldFocus, onFieldBlur, scrollToField } = useScrollToFocusedField();
  const { fieldProps, accessoryProps } = useNumericFieldChain(NUMBER_FIELDS, NUMBER_ACCESSORY_ID);
  const { allowLeave } = useDiscardChangesGuard(navigation, () => userFoodFormSignature(state) !== initialSignature.current);

  const reading = useMemo(() => readUserFoodForm(state), [state]);

  const patchForm = (patch: Partial<UserFoodFormState>) => {
    setState(previous => ({ ...previous, ...patch }));
    if (Object.keys(serverErrors).length > 0) setServerErrors({});
  };
  const updateServing = (index: number, patch: Partial<UserFoodServingDraft>) => {
    setState(previous => ({
      ...previous,
      servings: previous.servings.map((serving, position) => (position === index ? { ...serving, ...patch } : serving)),
    }));
    if (Object.keys(serverErrors).length > 0) setServerErrors({});
  };

  const errorFor = (key: string): string | null => {
    const message = serverErrors[key] ?? (showErrors ? reading.errors[key] : undefined);
    return message ? translateValidationMessage(message, t, value => formatDecimal(value, DIET_MACRO_DECIMALS)) : null;
  };

  // ── Sair ────────────────────────────────────────────────────────────────
  const leaveAfterCreate = (food: UserFoodResponse) => {
    allowLeave();
    const pickerOnStack = navigation.getState().routes.some(item => item.name === 'FoodPicker');
    if (returnTo === 'FoodPicker' && pickerOnStack) {
      navigation.dispatch(StackActions.popTo('FoodPicker', { createdUserFoodId: food.id }, { merge: true }));
      return;
    }
    navigation.goBack();
  };
  const leave = () => {
    allowLeave();
    navigation.goBack();
  };

  // ── Salvar ──────────────────────────────────────────────────────────────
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
    setShowErrors(true);
    setFormError(null);
    const errorKeys = Object.keys(reading.errors);
    if (errorKeys.length > 0) {
      const section = sectionOfError(errorKeys[0]);
      if (section === 'advanced') setAdvancedOpen(true);
      scrollToField(section);
      setFormError(t('userFoods.form.fixErrors'));
      return;
    }
    if (!requireOnline()) return;
    try {
      if (original) {
        const patch = buildUserFoodPatch(original, editableFromInput(reading.input));
        if (patch) await update.mutateAsync({ id: original.id, patch });
        leave();
        return;
      }
      const result = await create.mutateAsync({ ...reading.input, clientRequestId });
      let food = result.userFood;
      if (!result.created && food.base !== reading.input.base) {
        // M4: o 1º POST (sem resposta) tinha chegado com OUTRA base. Os macros
        // do formulário são de outra base — um PATCH (que não muda a base) os
        // gravaria com o significado errado. Avisa e abre o alimento gravado.
        renew();
        allowLeave();
        navigation.dispatch(StackActions.replace('UserFoodForm', { userFoodId: food.id }));
        Alert.alert(
          t('userFoods.form.alreadyCreatedTitle'),
          t('userFoods.form.alreadyCreatedMessage', { base: t(`diet.bases.${food.base}`) }),
        );
        return;
      }
      if (!result.created) {
        // Reenvio (200): veio o JÁ gravado, que pode ser de antes da correção (E3).
        const patch = buildUserFoodPatch(food, editableFromInput(reading.input));
        if (patch) food = await update.mutateAsync({ id: food.id, patch });
      }
      renew();
      leaveAfterCreate(food);
    } catch (error) {
      const typed = toDietServiceError(error);
      // 403 de cota: abre o paywall e MANTÉM o formulário (o mesmo clientRequestId no reenvio).
      if (handleProRequiredError(typed)) return;
      if (typed.errors.length > 0) {
        setServerErrors(userFoodErrorsFromIssues(typed.errors.map(item => ({ path: item.field, message: item.message }))));
      }
      setFormError(t(typed.translationKey));
    }
  };

  // ── Porções ─────────────────────────────────────────────────────────────
  const defaultMeasure: ServingMeasure = state.base === 'per_100ml' ? 'ml' : 'grams';
  const addServing = () => {
    if (!canAddServing(state)) return;
    patchForm({ servings: [...state.servings, newServingDraft(defaultMeasure)] });
  };
  const removeServing = (index: number) => {
    const serving = state.servings[index];
    const drop = () => patchForm({ servings: state.servings.filter((_, position) => position !== index) });
    if (!original || !serving) {
      drop();
      return;
    }
    const savedMeals = queryClient
      .getQueryData<InfiniteData<SavedMealListResponse>>(dietQueryKeys.savedMealsInfinite)
      ?.pages.flatMap(page => page.savedMeals);
    if (!servingIdsInUse(original.id, dietPlan.data, savedMeals).has(serving.id)) {
      drop();
      return;
    }
    Alert.alert(t('userFoods.form.servingInUseTitle'), t('userFoods.form.servingInUseMessage'), [
      { text: t('userFoods.cancel'), style: 'cancel' },
      { text: t('userFoods.form.removeServing'), style: 'destructive', onPress: drop },
    ]);
  };

  const baseLabel = t(`diet.bases.${state.base}`);
  const numberInput = (field: NumberField, label: string) => {
    const chain = fieldProps(field);
    const error = errorFor(field);
    return (
      <TextInput
        {...chain}
        testID={`user-food-form-${field}`}
        value={state[field]}
        onChangeText={text => patchForm({ [field]: text })}
        keyboardType="decimal-pad"
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel={label}
        style={[form.input, error ? form.inputError : null]}
        onFocus={() => {
          chain.onFocus();
          onFieldFocus(field === 'unitWeight' ? 'unitWeight' : 'nutrients');
        }}
        onBlur={() => {
          chain.onBlur();
          onFieldBlur(field === 'unitWeight' ? 'unitWeight' : 'nutrients');
        }}
      />
    );
  };
  const fieldError = (key: string) => {
    const error = errorFor(key);
    return error ? (
      <Text style={form.fieldError} testID={`user-food-form-${key}-error`}>
        {error}
      </Text>
    ) : null;
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { padding: spacing.xl, gap: spacing['2xl'], paddingBottom: spacing['4xl'] },
    footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.lg, gap: spacing.sm },
    baseOption: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });

  return (
    <View style={styles.root} testID="user-food-form-screen">
      <DietScreenHeader
        title={original ? t('userFoods.form.titleEdit') : t('userFoods.form.titleNew')}
        onBack={() => navigation.goBack()}
        testID="user-food-form-header"
      />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Nome e marca */}
        <View onLayout={registerField('name')}>
          <Text style={form.label}>{t('userFoods.form.name')}</Text>
          <TextInput
            testID="user-food-form-name"
            value={state.name}
            onChangeText={name => patchForm({ name })}
            maxLength={USER_FOOD_NAME_MAX_LENGTH}
            placeholder={t('userFoods.form.namePlaceholder')}
            placeholderTextColor={colors.text.tertiary}
            accessibilityLabel={t('userFoods.form.name')}
            onFocus={() => onFieldFocus('name')}
            onBlur={() => onFieldBlur('name')}
            style={[form.input, errorFor('name') ? form.inputError : null]}
          />
          {fieldError('name')}
        </View>
        <View onLayout={registerField('brand')}>
          <Text style={form.label}>{t('userFoods.form.brand')}</Text>
          <TextInput
            testID="user-food-form-brand"
            value={state.brand}
            onChangeText={brand => patchForm({ brand })}
            maxLength={USER_FOOD_BRAND_MAX_LENGTH}
            placeholder={t('userFoods.form.optional')}
            placeholderTextColor={colors.text.tertiary}
            accessibilityLabel={t('userFoods.form.brand')}
            onFocus={() => onFieldFocus('brand')}
            onBlur={() => onFieldBlur('brand')}
            style={[form.input, errorFor('brand') ? form.inputError : null]}
          />
          {fieldError('brand')}
        </View>

        {/* Base */}
        <View style={form.section} onLayout={registerField('base')}>
          <WithInfo info={<InfoTopicButton name="userFoodBase" />}>
            <Text style={form.sectionTitle}>{t('userFoods.form.base')}</Text>
          </WithInfo>
          {original ? (
            <View style={form.card} testID="user-food-form-base-locked">
              <Text style={form.buttonText}>{baseLabel}</Text>
              <Text style={form.note}>{t('userFoods.form.baseLocked')}</Text>
            </View>
          ) : (
            <View style={form.section} accessibilityRole="radiogroup">
              {USER_FOOD_BASES.map((base: UserFoodBase) => {
                const selected = state.base === base;
                return (
                  <Pressable
                    key={base}
                    testID={`user-food-form-base-${base}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, checked: selected }}
                    accessibilityLabel={t('diet.a11y.twoSentences', {
                      first: t(`diet.bases.${base}`),
                      second: t(`userFoods.form.baseHint.${base}`),
                    })}
                    onPress={() => patchForm({ base })}
                    style={[form.card, styles.baseOption, selected && form.chipSelected]}
                  >
                    <Ionicons
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={sizes.iconMd}
                      color={selected ? colors.text.inverse : colors.text.secondary}
                    />
                    <View style={form.grow}>
                      <Text style={[form.buttonText, selected && form.primaryText]}>{t(`diet.bases.${base}`)}</Text>
                      <Text style={[form.note, selected && form.primaryText]}>{t(`userFoods.form.baseHint.${base}`)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* kcal e macros da base */}
        <View style={form.section} onLayout={registerField('nutrients')}>
          <Text style={form.sectionTitle}>{t('userFoods.form.nutrientsTitle', { base: baseLabel })}</Text>
          <Text style={form.note}>{t('userFoods.form.caloriesHint')}</Text>
          <View style={form.numbers}>
            {MACRO_FIELDS.map(field => {
              const label = t(`userFoods.form.${field}`);
              return (
                <View key={field} style={form.numberField}>
                  <Text style={form.label}>{label}</Text>
                  {numberInput(field, t('diet.a11y.labelWithDetail', { label, detail: baseLabel }))}
                  {fieldError(field)}
                </View>
              );
            })}
          </View>
          {reading.calculatedCalories !== null ? (
            <Text style={form.note} testID="user-food-form-kcal-calculated" accessibilityLiveRegion="polite">
              {t('diet.items.kcalCalculated', { kcal: formatKcal(reading.calculatedCalories) })}
            </Text>
          ) : null}
          {reading.macroMismatch ? (
            <Text style={form.warning} testID="user-food-form-kcal-mismatch">
              {t('diet.items.macroMismatch')}
            </Text>
          ) : null}
        </View>

        {/* Peso da unidade */}
        <View onLayout={registerField('unitWeight')}>
          <Text style={form.label}>{t('userFoods.form.unitWeight')}</Text>
          {numberInput('unitWeight', t('userFoods.form.unitWeight'))}
          <Text style={form.note}>{t(`userFoods.form.unitWeightHint.${state.base}`)}</Text>
          {fieldError('unitWeight')}
        </View>

        {/* Porções */}
        <View style={form.section} onLayout={registerField('servings')}>
          <WithInfo info={<InfoTopicButton name="userFoodServings" />}>
            <Text style={form.sectionTitle}>{t('userFoods.form.servingsTitle')}</Text>
          </WithInfo>
          <Text style={form.note}>{t('userFoods.form.servingsHint')}</Text>
          {state.servings.map((serving, index) => (
            <ServingRow
              key={serving.id}
              serving={serving}
              index={index}
              labelError={errorFor(`servings.${index}.label`)}
              amountError={errorFor(`servings.${index}.amount`)}
              rowError={errorFor(`servings.${index}`)}
              onChange={patch => updateServing(index, patch)}
              onRemove={() => removeServing(index)}
              onFocus={() => onFieldFocus('servings')}
            />
          ))}
          {canAddServing(state) ? (
            <Pressable testID="user-food-form-add-serving" accessibilityRole="button" onPress={addServing} style={form.button}>
              <Text style={form.linkText}>{t('userFoods.form.addServing')}</Text>
            </Pressable>
          ) : (
            <Text style={form.note} testID="user-food-form-servings-limit">
              {t('userFoods.form.servingsLimit', { max: USER_FOOD_SERVINGS_MAX })}
            </Text>
          )}
        </View>

        {/* Avançado (recolhido) */}
        <View style={form.section} onLayout={registerField('advanced')}>
          <Pressable
            testID="user-food-form-advanced"
            accessibilityRole="button"
            accessibilityState={{ expanded: advancedOpen }}
            onPress={() => setAdvancedOpen(open => !open)}
            style={[form.rowHeader, form.iconButton]}
          >
            <Text style={[form.sectionTitle, form.grow]}>{t('userFoods.form.advanced')}</Text>
            <Ionicons name={advancedOpen ? 'chevron-up' : 'chevron-down'} size={sizes.iconMd} color={colors.text.secondary} />
          </Pressable>
          {advancedOpen ? (
            <View style={form.section} testID="user-food-form-advanced-body">
              <View>
                <Text style={form.label}>{t('userFoods.form.density')}</Text>
                <TextInput
                  testID="user-food-form-density"
                  value={state.density}
                  onChangeText={density => patchForm({ density })}
                  keyboardType="decimal-pad"
                  inputAccessoryViewID={keyboardAccessoryId(EXTRA_ACCESSORY_ID)}
                  placeholder={t('userFoods.form.optional')}
                  placeholderTextColor={colors.text.tertiary}
                  accessibilityLabel={t('userFoods.form.density')}
                  onFocus={() => onFieldFocus('advanced')}
                  style={[form.input, errorFor('density') ? form.inputError : null]}
                />
                <Text style={form.note}>{t('userFoods.form.densityHint')}</Text>
                {fieldError('density')}
              </View>
              <View>
                <Text style={form.label}>{t('userFoods.form.state')}</Text>
                <View style={form.chips} accessibilityRole="radiogroup">
                  {[null, ...USER_FOOD_STATES].map(option => {
                    const selected = state.state === option;
                    const label = option === null ? t('userFoods.form.stateNone') : t(`diet.states.${option}`);
                    return (
                      <Pressable
                        key={option ?? 'none'}
                        testID={`user-food-form-state-${option ?? 'none'}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected, checked: selected }}
                        accessibilityLabel={label}
                        onPress={() => patchForm({ state: option })}
                        style={[form.chip, selected && form.chipSelected]}
                      >
                        <Text style={[form.chipText, selected && form.chipTextSelected]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {!isOnline ? (
          <Text style={form.note} testID="user-food-form-offline">
            {t('userFoods.form.offlineNote')}
          </Text>
        ) : null}
        {formError ? (
          <Text style={form.error} testID="user-food-form-error" accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}
        <Pressable
          testID="user-food-form-save"
          accessibilityRole="button"
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          onPress={() => void save()}
          style={[form.button, form.primary, saving && form.disabled]}
        >
          <Text style={[form.buttonText, form.primaryText]}>
            {saving ? t('userFoods.form.saving') : original ? t('userFoods.form.save') : t('userFoods.form.create')}
          </Text>
        </Pressable>
      </View>
      <NumericKeyboardAccessory nativeID={NUMBER_ACCESSORY_ID} {...accessoryProps} />
      <NumericKeyboardAccessory nativeID={EXTRA_ACCESSORY_ID} isLastField onNext={() => undefined} />
    </View>
  );
}

function ServingRow({
  serving,
  index,
  labelError,
  amountError,
  rowError,
  onChange,
  onRemove,
  onFocus,
}: {
  serving: UserFoodServingDraft;
  index: number;
  labelError: string | null;
  amountError: string | null;
  rowError: string | null;
  onChange: (patch: Partial<UserFoodServingDraft>) => void;
  onRemove: () => void;
  onFocus: () => void;
}) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const testID = `user-food-form-serving-${index}`;
  const measureLabel = (measure: ServingMeasure): string => t(`userFoods.form.measure.${measure}`);
  return (
    <View style={form.card} testID={testID}>
      <View style={form.rowHeader}>
        <Text style={[form.label, form.grow]}>{t('userFoods.form.servingLabel')}</Text>
        <Pressable
          testID={`${testID}-remove`}
          accessibilityRole="button"
          accessibilityLabel={t('userFoods.form.removeServingA11y', { label: serving.label || String(index + 1) })}
          onPress={onRemove}
          style={form.iconButton}
        >
          <Ionicons name="trash-outline" size={sizes.iconMd} color={colors.text.secondary} />
        </Pressable>
      </View>
      <TextInput
        testID={`${testID}-label`}
        value={serving.label}
        onChangeText={label => onChange({ label })}
        maxLength={USER_FOOD_SERVING_LABEL_MAX_LENGTH}
        placeholder={t('userFoods.form.servingLabelPlaceholder')}
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel={t('userFoods.form.servingLabel')}
        onFocus={onFocus}
        style={[form.input, labelError ? form.inputError : null]}
      />
      {labelError ? <Text style={form.fieldError}>{labelError}</Text> : null}
      <Text style={form.label}>{t('userFoods.form.servingAmount')}</Text>
      <TextInput
        testID={`${testID}-amount`}
        value={serving.amount}
        onChangeText={amount => onChange({ amount })}
        keyboardType="decimal-pad"
        inputAccessoryViewID={keyboardAccessoryId(EXTRA_ACCESSORY_ID)}
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel={t('diet.a11y.labelWithUnit', { label: t('userFoods.form.servingAmount'), unit: measureLabel(serving.measure) })}
        onFocus={onFocus}
        style={[form.input, amountError ? form.inputError : null]}
      />
      <View style={form.chips} accessibilityRole="radiogroup">
        {(['grams', 'ml'] as const).map(measure => {
          const selected = serving.measure === measure;
          return (
            <Pressable
              key={measure}
              testID={`${testID}-measure-${measure}`}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={measureLabel(measure)}
              onPress={() => onChange({ measure })}
              style={[form.chip, selected && form.chipSelected]}
            >
              <Text style={[form.chipText, selected && form.chipTextSelected]}>{measureLabel(measure)}</Text>
            </Pressable>
          );
        })}
      </View>
      {amountError ? (
        <Text style={form.fieldError} testID={`${testID}-amount-error`}>
          {amountError}
        </Text>
      ) : null}
      {rowError ? (
        <Text style={form.fieldError} testID={`${testID}-error`}>
          {rowError}
        </Text>
      ) : null}
    </View>
  );
}
