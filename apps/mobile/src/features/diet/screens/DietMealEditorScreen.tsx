// apps/mobile/src/features/diet/screens/DietMealEditorScreen.tsx
// CP-N3.2 (Tarefa 3) — Editor de UMA refeição do rascunho da Minha dieta.
// Edita direto no rascunho (store da base — dietDraftStore); quem grava é o
// Salvar da Minha dieta (que continua montada embaixo, dona da sessão).
//   • nome (DIET_MEAL_NAME_MAX_LENGTH), horário 'HH:MM' 24 h nas rodas do
//     TimeWheelSheet (sem lib nova; exibição no idioma), tipos de dia
//     (multi; grátis só "Todos os dias" — os outros com cadeado → paywall);
//   • abas Opção A | B | C (DIET_OPTIONS_PER_MEAL_MAX, DIET_OPTION_LABELS),
//     adicionar/remover; estrela "Usar na meta" = a opção de referência
//     (sempre exatamente uma: o reducer garante); B/C com cadeado "Marcar a
//     opção B é Pro" no grátis — só informativo (decisão 1: o grátis cadastra);
//   • por opção: Total ou Alimentos (DietItemsEditor da base), total ao vivo
//     com a MESMA conta da API (computeDietDraftTotals); "+ Adicionar
//     alimento" pelo canal do FoodPicker (foodPickerResult.ts);
//   • item que não dá conta mostra o motivo e bloqueia o salvar da dieta.
// Ids só pelos criadores do store (UUID novo, nunca reaproveitado).
// Refeição criada e largada em branco sai do rascunho ao fechar o editor.
// CP-N3.3 (Tarefa 8): apagar refeição/opção já marcada HOJE avisa que a
// marcação continua no Diário (useTodayDietMarks; sem dado → confirmação normal).
// CP-R1 — redesign (mockup Editor de refeição): título do editor com "Minha
// dieta" no voltar, nome e horário lado a lado (o horário continua no
// TimeWheelSheet), abas de opção (escolhida em destaque, "+" tracejado),
// "Por totais | Por alimentos" no segmentado do kit, total no card de
// destaque e Salvar fixo embaixo com o botão principal. Os ⓘ continuam nos
// mesmos campos; campos, validação e testIDs iguais.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_MEAL_NAME_MAX_LENGTH,
  DIET_OPTIONS_PER_MEAL_MAX,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  textLines,
} from '@blendi/shared';

import { TimeWheelSheet } from '../../../components/ui/TimeWheelSheet';
import { PrimaryButton } from '../../../components/surface/Buttons';
import { AppIcon } from '../../../components/surface/icons';
import { Overline, SurfaceHero } from '../../../components/surface/SurfaceHero';
import { WithInfo } from '../../../components/ui/InfoButton';
import { InfoTopicButton } from '../../../components/ui/infoTopics';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietItemsEditor } from '../components/DietItemsEditor';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { ProLockBadge } from '../components/ProLockBadge';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { serverItemsFromPlan, useDietDraftLiveTotals } from '../hooks/useDietDraftLiveTotals';
import { DIET_MACRO_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useRestoreArchivedFood } from '../hooks/useRestoreArchivedFood';
import { isDietMealMarkedToday, isDietOptionMarkedToday, useTodayDietMarks } from '../hooks/useTodayDietMarks';
import { useScrollToFocusedField } from '../hooks/useScrollToFocusedField';
import { findDraftMeal, type DietDraftOption, type DietDraftTotals } from '../model/dietDraft';
import { useDietDraft, useDietDraftStore } from '../model/dietDraftStore';
import { validateDietDraft, type DietDraftIssue } from '../model/dietDraftValidation';
import { isBlankDraftMeal, isProLockedDayType, isProLockedOptionLabel, mealTimeFromParts, mealTimeParts } from '../model/dietPlanView';
import { createFoodPickerRequestId, useFoodPickerResult } from '../model/foodPickerResult';
import { translateValidationMessage } from '../model/validationMessages';

/** Problemas de conta do item (o motivo vem de dietUnresolvedMessageKey). */
const UNRESOLVED_PREFIX = 'diet.unresolved.';

export function DietMealEditorScreen({ navigation, route }: TrackStackScreenProps<'DietMealEditor'>) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { formatMealTime, dayTypeLabel, listText } = useDietFormat();
  const isPro = useIsPro();
  const queryClient = useQueryClient();
  const { openProFeaturePaywall } = useDietPaywall();
  const restoreFood = useRestoreArchivedFood();
  const todayMarks = useTodayDietMarks();
  const { scrollRef, registerField, onFieldFocus, onNestedFieldFocus, onFieldBlur } = useScrollToFocusedField();

  const mealId = route.params?.mealId;
  const draft = useDietDraft();
  const meal = draft && mealId ? findDraftMeal(draft.plan, mealId) : undefined;
  const { foods, totals } = useDietDraftLiveTotals(draft);
  const serverItems = useMemo(() => serverItemsFromPlan(draft?.serverPlan ?? null), [draft?.serverPlan]);
  const serverItemIssues = useDietDraftStore(state => state.serverItemIssues);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [timeSheetVisible, setTimeSheetVisible] = useState(false);
  // CP-N3.5 — horário inicial das rodas, tirado no toque (não a cada render:
  // new Date() no render reabria a folha a cada virada de minuto).
  const [timeSheetInitial, setTimeSheetInitial] = useState<{ hour: number; minute: number } | null>(null);
  const showErrors = attempted || route.params?.showErrors === true;

  const mealIdRef = useRef(mealId);
  mealIdRef.current = mealId;
  const leavingRef = useRef(false);
  const itemsEditorY = useRef(0);

  // Sem mealId (entrada direta): cria a refeição agora.
  useEffect(() => {
    if (mealId) return;
    const created = useDietDraftStore.getState().addMeal();
    if (created) navigation.setParams({ mealId: created });
    else navigation.goBack();
    // Só na montagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A refeição sumiu (versão nova carregada, removida): volta.
  useEffect(() => {
    if (!mealId || !draft || meal || leavingRef.current) return;
    leavingRef.current = true;
    navigation.goBack();
  }, [draft, meal, mealId, navigation]);

  // Criada e largada em branco: não fica no rascunho (nem deixa a dieta "alterada").
  useEffect(
    () => () => {
      const current = useDietDraftStore.getState().draft;
      const id = mealIdRef.current;
      if (!current || !id) return;
      const leftMeal = findDraftMeal(current.plan, id);
      const fromServer = current.serverPlan?.meals.some(serverMeal => serverMeal.id === id) ?? false;
      if (leftMeal && !fromServer && isBlankDraftMeal(leftMeal)) {
        useDietDraftStore.getState().dispatch({ type: 'removeMeal', mealId: id });
      }
    },
    [],
  );

  // FoodPicker → item novo na opção que o abriu.
  const [pickerRequestId] = useState(createFoodPickerRequestId);
  const pickerOptionRef = useRef<string | null>(null);
  useFoodPickerResult(pickerRequestId, result => {
    const targetMealId = mealIdRef.current;
    const optionId = pickerOptionRef.current;
    if (!targetMealId || !optionId) return;
    queryClient.setQueryData(dietQueryKeys.userFood(result.food.id), result.food);
    useDietDraftStore.getState().addItem(targetMealId, optionId, {
      kind: 'food',
      userFoodId: result.food.id,
      quantity: result.quantity,
      unit: result.unit,
      ...(result.servingId !== undefined && { servingId: result.servingId }),
    });
  });

  const validation = useMemo(() => (draft && totals ? validateDietDraft(draft, totals) : null), [draft, totals]);
  const mealIssues = useMemo<DietDraftIssue[]>(
    () => (validation && mealId ? validation.issues.filter(issue => issue.mealId === mealId) : []),
    [mealId, validation],
  );

  const translate = useCallback(
    (message: string) => translateValidationMessage(message, t, value => formatDecimal(value, DIET_MACRO_DECIMALS)),
    [formatDecimal, t],
  );

  const palette = colors.surface;
  const primaryColor = palette.primary.colors[palette.primary.colors.length - 1];
  const localStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing['5xl'], gap: spacing.xl },
    footer: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: surface.screen.paddingX,
      paddingTop: surface.bottomBar.paddingTop,
      paddingBottom: insets.bottom + spacing.xl,
      borderTopWidth: sizes.hairline,
      borderTopColor: palette.divider,
      backgroundColor: colors.background.primary,
    },
    nameTimeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    nameColumn: { flex: 1, minWidth: 0 },
    timeColumn: { width: surface.editor.timeWidth },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    timeText: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: surface.type.body, fontWeight: fontWeights.medium },
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: surface.editor.optionHeight,
      minWidth: surface.editor.optionAltWidth,
      paddingHorizontal: spacing.lg,
      borderRadius: surface.inner.radius,
      borderWidth: sizes.hairline,
      borderColor: palette.fieldBorder,
      backgroundColor: palette.field,
    },
    tabSelected: { flexGrow: 1, backgroundColor: primaryColor, borderColor: primaryColor },
    tabDashed: { borderWidth: surface.stroke.dashed, borderStyle: 'dashed', borderColor: palette.dashed, backgroundColor: undefined },
    tabText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    tabTextSelected: { color: palette.primaryText },
  });

  if (!draft || !meal || !mealId) {
    return (
      <View style={localStyles.root} testID="diet-meal-editor-screen">
        <DietScreenHeader title={t('diet.screens.mealEditor')} onBack={() => navigation.goBack()} testID="diet-meal-header" />
        <View style={localStyles.content}>
          <Text style={styles.note}>{t(draft ? 'diet.mealEditor.notFound' : 'diet.common.loading')}</Text>
        </View>
      </View>
    );
  }

  const option =
    meal.options.find(item => item.id === selectedOptionId) ??
    meal.options.find(item => item.id === meal.referenceOptionId) ??
    meal.options[0];
  const isReference = option.id === meal.referenceOptionId;
  const optionLocked = !isPro && isProLockedOptionLabel(option.label);
  const mealTotals = totals?.mealTotals.get(meal.id) ?? null;
  const optionTotals = mealTotals?.options.find(item => item.optionId === option.id)?.totals ?? null;
  const dispatch = useDietDraftStore.getState().dispatch;

  // ── Erros ─────────────────────────────────────────────────────────────────
  const fieldError = (field: string) =>
    showErrors ? mealIssues.find(issue => issue.optionId === undefined && issue.field === field)?.message : undefined;
  const nameError = fieldError('name');
  const timeError = fieldError('time');
  const dayTypesError = showErrors
    ? mealIssues.find(issue => issue.optionId === undefined && issue.field?.startsWith('dayTypeIds'))?.message
    : undefined;

  const optionIssues = mealIssues.filter(issue => issue.optionId === option.id);
  const itemErrors: Record<string, string> = {};
  for (const issue of optionIssues) {
    if (issue.itemId === undefined || issue.itemId in itemErrors) continue;
    const isUnresolved = issue.message.startsWith(UNRESOLVED_PREFIX);
    if (isUnresolved) {
      // O DietItemsEditor já mostra o motivo quando tem o alimento ou o item do
      // servidor; aqui só o que ele não consegue (alimento que não existe mais).
      const item = option.items.find(candidate => candidate.id === issue.itemId);
      const known = item?.kind === 'food' && (foods.foods.has(item.userFoodId) || serverItems.get(item.id)?.unresolved);
      if (!known) itemErrors[issue.itemId] = issue.message;
    } else if (showErrors) {
      itemErrors[issue.itemId] = issue.message;
    }
  }
  // CP-N3.3 (Tarefa 0): o motivo que o 400 do PUT deu ao item (ex.: o alimento
  // mudou em outro aparelho e a conta local ainda não sabe). Só enquanto o
  // item não mudar e se a conta local não tiver nada a dizer sobre ele.
  for (const item of option.items) {
    const fromServer = serverItemIssues.get(item.id);
    if (!fromServer || fromServer.item !== item || item.id in itemErrors) continue;
    if (optionIssues.some(issue => issue.itemId === item.id)) continue;
    itemErrors[item.id] = fromServer.message;
  }
  const totalsErrors: Partial<Record<keyof DietDraftTotals, string>> = {};
  if (showErrors) {
    for (const issue of optionIssues) {
      if (issue.itemId !== undefined || !issue.field?.startsWith('totals.')) continue;
      const key = issue.field.split('.')[1] as keyof DietDraftTotals;
      totalsErrors[key] ??= issue.message;
    }
  }
  const optionHasIssues = (optionId: string) => mealIssues.some(issue => issue.optionId === optionId);

  // ── Ações ─────────────────────────────────────────────────────────────────
  const markLabel = (label: DietDraftOption['label']) => t('diet.common.markOptionPro', { label: t(`diet.optionLetters.${label}`) });

  const toggleDayType = (dayTypeId: string | null) => {
    if (dayTypeId === null) {
      dispatch({ type: 'updateMeal', mealId, patch: { dayTypeIds: [] } });
      return;
    }
    if (!isPro && isProLockedDayType(dayTypeId)) {
      openProFeaturePaywall();
      return;
    }
    const current = meal.dayTypeIds;
    const next = current.includes(dayTypeId) ? current.filter(id => id !== dayTypeId) : [...current, dayTypeId];
    dispatch({ type: 'updateMeal', mealId, patch: { dayTypeIds: next } });
  };

  const addOption = () => {
    const created = useDietDraftStore.getState().addOption(mealId);
    if (created) setSelectedOptionId(created);
  };

  const confirmRemoveOption = () => {
    const optionName = t(`diet.options.${option.label}`);
    const message = isDietOptionMarkedToday(todayMarks, mealId, option.id)
      ? t('diet.mealEditor.removeOptionMarkedTodayMessage')
      : t('diet.mealEditor.removeOptionMessage');
    Alert.alert(t('diet.mealEditor.removeOptionTitle', { option: optionName }), message, [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('diet.mealEditor.removeConfirm'),
        style: 'destructive',
        onPress: () => {
          dispatch({ type: 'removeOption', mealId, optionId: option.id });
          setSelectedOptionId(null);
        },
      },
    ]);
  };

  const confirmRemoveMeal = () => {
    const message = isDietMealMarkedToday(todayMarks, mealId)
      ? t('diet.mealEditor.removeMarkedTodayMessage')
      : t('diet.mealEditor.removeMessage');
    Alert.alert(t('diet.mealEditor.removeTitle'), message, [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('diet.mealEditor.removeConfirm'),
        style: 'destructive',
        onPress: () => {
          leavingRef.current = true;
          navigation.goBack();
          dispatch({ type: 'removeMeal', mealId });
        },
      },
    ]);
  };

  const handleDone = () => {
    if (mealIssues.length > 0) {
      setAttempted(true);
      return;
    }
    navigation.goBack();
  };

  const openFoodPicker = () => {
    pickerOptionRef.current = option.id;
    navigation.navigate('FoodPicker', {
      target: { kind: 'dietOption', requestId: pickerRequestId, mealId, optionId: option.id },
    });
  };

  const timeText = formatMealTime(meal.time);
  const openTimeSheet = () => {
    const now = new Date();
    setTimeSheetInitial(mealTimeParts(meal.time, { hour: now.getHours(), minute: now.getMinutes() }));
    setTimeSheetVisible(true);
  };
  const otherDayTypes = draft.plan.dayTypes.filter(
    type => type.id !== DIET_DEFAULT_DAY_TYPE_ID || meal.dayTypeIds.includes(type.id),
  );

  return (
    <KeyboardAvoidingView
      style={localStyles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="diet-meal-editor-screen"
    >
      <DietScreenHeader
        title={meal.name.trim().length > 0 ? meal.name : t('diet.screens.mealEditor')}
        backLabel={t('diet.screens.dietPlan')}
        variant="editor"
        onBack={() => navigation.goBack()}
        testID="diet-meal-header"
      />
      <ScrollView ref={scrollRef} contentContainerStyle={localStyles.content} keyboardShouldPersistTaps="handled">
        {/* Nome e horário lado a lado (CP-R1). */}
        <View style={localStyles.nameTimeRow}>
        <View onLayout={registerField('name')} style={localStyles.nameColumn}>
          <Text style={styles.label}>{t('diet.mealEditor.nameLabel')}</Text>
          <TextInput
            testID="diet-meal-name"
            value={meal.name}
            maxLength={DIET_MEAL_NAME_MAX_LENGTH}
            placeholder={t('diet.mealEditor.namePlaceholder')}
            placeholderTextColor={colors.text.tertiary}
            accessibilityLabel={t('diet.mealEditor.nameLabel')}
            onFocus={() => onFieldFocus('name')}
            onBlur={() => onFieldBlur('name')}
            onChangeText={name => dispatch({ type: 'updateMeal', mealId, patch: { name } })}
            style={[styles.input, nameError ? styles.inputError : null]}
          />
          {nameError ? (
            <Text style={styles.fieldError} testID="diet-meal-name-error">
              {translate(nameError)}
            </Text>
          ) : null}
        </View>

        {/* Horário */}
        <View style={localStyles.timeColumn}>
          <WithInfo info={<InfoTopicButton name="mealTime" />}>
            <Text style={styles.label}>{t('diet.mealEditor.timeLabel')}</Text>
          </WithInfo>
          <View style={localStyles.timeRow}>
            <Pressable
              testID="diet-meal-time"
              accessibilityRole="button"
              accessibilityLabel={t('diet.a11y.labelValue', {
                label: t('diet.mealEditor.timeLabel'),
                value: timeText ?? t('diet.plan.mealNoTime'),
              })}
              accessibilityHint={t('diet.mealEditor.timePick')}
              onPress={openTimeSheet}
              style={[styles.input, styles.grow, styles.rowHeader]}
            >
              <Text style={localStyles.timeText} numberOfLines={textLines.single}>
                {timeText ?? t('diet.plan.mealNoTime')}
              </Text>
            </Pressable>
            {meal.time ? (
              <Pressable
                testID="diet-meal-time-clear"
                accessibilityRole="button"
                accessibilityLabel={t('diet.mealEditor.timeClear')}
                onPress={() => dispatch({ type: 'updateMeal', mealId, patch: { time: null } })}
                style={styles.iconButton}
              >
                <AppIcon name="clear" size={sizes.iconMd} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>
          {timeError ? <Text style={styles.fieldError}>{translate(timeError)}</Text> : null}
        </View>
        </View>

        {/* Tipos de dia (grátis: só "Todos os dias"). */}
        <View style={styles.section}>
          <Text style={styles.label}>{t('diet.mealEditor.dayTypesLabel')}</Text>
          <View style={styles.chips}>
            <Pressable
              testID="diet-meal-day-type-all"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: meal.dayTypeIds.length === 0 }}
              onPress={() => toggleDayType(null)}
              style={[styles.chip, meal.dayTypeIds.length === 0 && styles.chipSelected]}
            >
              {/* CP-R2: ✓ no chip marcado (mockup do Editor). */}
              {meal.dayTypeIds.length === 0 ? <AppIcon name="check" size={sizes.iconXs} color={palette.pillOnText} /> : null}
              <Text style={[styles.chipText, meal.dayTypeIds.length === 0 && styles.chipTextSelected]}>
                {t('diet.mealEditor.dayTypesAll')}
              </Text>
            </Pressable>
            {otherDayTypes.map(type => {
              const checked = meal.dayTypeIds.includes(type.id);
              const locked = !isPro && isProLockedDayType(type.id);
              return (
                <Pressable
                  key={type.id}
                  testID={`diet-meal-day-type-${type.id}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={
                    locked ? t('diet.a11y.withState', { label: dayTypeLabel(type), state: t('diet.common.proFeature') }) : dayTypeLabel(type)
                  }
                  accessibilityHint={locked ? t('diet.common.proFeatureHint') : undefined}
                  onPress={() => toggleDayType(type.id)}
                  style={[styles.chip, checked && styles.chipSelected]}
                >
                  {locked ? (
                    <AppIcon name="lock" size={sizes.iconXs} color={checked ? palette.pillOnText : palette.accentText} />
                  ) : checked ? (
                    <AppIcon name="check" size={sizes.iconXs} color={palette.pillOnText} />
                  ) : null}
                  <Text style={[styles.chipText, checked && styles.chipTextSelected]}>{dayTypeLabel(type)}</Text>
                </Pressable>
              );
            })}
          </View>
          {dayTypesError ? <Text style={styles.fieldError}>{translate(dayTypesError)}</Text> : null}
        </View>

        {/* Abas de opção */}
        <View style={styles.section}>
          <WithInfo info={<InfoTopicButton name="mealOptions" />}>
            <Text style={styles.label}>{t('diet.mealEditor.optionsLabel')}</Text>
          </WithInfo>
          <View style={localStyles.tabs} accessibilityRole="tablist" testID="diet-meal-tabs">
            {meal.options.map(item => {
              const selected = item.id === option.id;
              const reference = item.id === meal.referenceOptionId;
              const locked = !isPro && isProLockedOptionLabel(item.label);
              const hasIssues = optionHasIssues(item.id);
              const a11y = listText([
                t(`diet.options.${item.label}`),
                ...(reference ? [t('diet.mealEditor.referenceA11y')] : []),
                ...(locked ? [markLabel(item.label)] : []),
                ...(hasIssues ? [t('diet.mealEditor.optionHasIssues')] : []),
              ]);
              return (
                <Pressable
                  key={item.id}
                  testID={`diet-meal-tab-${item.label}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={a11y}
                  onPress={() => setSelectedOptionId(item.id)}
                  style={[localStyles.tab, selected && localStyles.tabSelected]}
                >
                  <Text style={[localStyles.tabText, selected && localStyles.tabTextSelected]}>
                    {t(`diet.optionLetters.${item.label}`)}
                  </Text>
                  {reference ? (
                    <AppIcon name="star" size={sizes.iconSm} color={selected ? palette.primaryText : palette.accentText} />
                  ) : null}
                  {reference && selected ? (
                    <Text style={[localStyles.tabText, localStyles.tabTextSelected]} numberOfLines={textLines.single}>
                      {t('diet.mealEditor.reference')}
                    </Text>
                  ) : null}
                  {locked ? (
                    <AppIcon name="lock" size={sizes.iconXs} color={selected ? palette.primaryText : palette.accentText} />
                  ) : null}
                  {hasIssues ? <AppIcon name="error" size={sizes.iconXs} color={colors.feedback.error} /> : null}
                </Pressable>
              );
            })}
            {meal.options.length < DIET_OPTIONS_PER_MEAL_MAX ? (
              <Pressable
                testID="diet-meal-add-option"
                accessibilityRole="button"
                accessibilityLabel={t('diet.mealEditor.addOptionA11y')}
                onPress={addOption}
                style={[localStyles.tab, localStyles.tabDashed]}
              >
                <Text style={localStyles.tabText}>{t('diet.mealEditor.addOption')}</Text>
              </Pressable>
            ) : null}
          </View>
          {meal.options.length >= DIET_OPTIONS_PER_MEAL_MAX ? (
            <Text style={styles.note} testID="diet-meal-options-limit">
              {t('diet.mealEditor.optionsLimit', { max: DIET_OPTIONS_PER_MEAL_MAX })}
            </Text>
          ) : null}
        </View>

        {/* Opção selecionada: estrela, cadeado (só informativo), remover. */}
        <View style={styles.section} testID={`diet-meal-option-${option.label}`}>
          <View style={styles.rowHeader}>
            <Pressable
              testID="diet-meal-reference"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isReference }}
              accessibilityLabel={t('diet.mealEditor.reference')}
              accessibilityHint={t('diet.mealEditor.referenceHint')}
              onPress={() => {
                if (!isReference) dispatch({ type: 'setReference', mealId, optionId: option.id });
              }}
              style={[styles.chip, isReference && styles.chipSelected]}
            >
              <AppIcon name={isReference ? 'star' : 'starOutline'} size={sizes.iconSm} color={isReference ? palette.pillOnText : palette.accentText} />
              <Text style={[styles.chipText, isReference && styles.chipTextSelected]}>{t('diet.mealEditor.reference')}</Text>
            </Pressable>
            <View style={styles.grow} />
            {meal.options.length > 1 ? (
              <Pressable
                testID="diet-meal-remove-option"
                accessibilityRole="button"
                accessibilityLabel={t('diet.mealEditor.removeOption', { option: t(`diet.options.${option.label}`) })}
                onPress={confirmRemoveOption}
                style={styles.iconButton}
              >
                <AppIcon name="trash" size={sizes.iconMd} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.note}>{t('diet.mealEditor.referenceHint')}</Text>
          {optionLocked ? (
            <ProLockBadge label={markLabel(option.label)} onPress={openProFeaturePaywall} testID="diet-meal-option-lock" />
          ) : null}
        </View>

        <View
          onLayout={(event: LayoutChangeEvent) => {
            itemsEditorY.current = event.nativeEvent.layout.y;
          }}
        >
          <DietItemsEditor
            key={option.id}
            testID="diet-meal-items"
            mode={option.mode}
            onModeChange={mode => dispatch({ type: 'setOptionMode', mealId, optionId: option.id, mode })}
            modeLabelAccessory={<InfoTopicButton name="mealMode" />}
            items={option.items}
            foods={foods.foods}
            loadingFoodIds={foods.loadingIds}
            serverItems={serverItems}
            onUpdateItem={(itemId, patch) => dispatch({ type: 'updateItem', mealId, optionId: option.id, itemId, patch })}
            onRemoveItem={itemId => dispatch({ type: 'removeItem', mealId, optionId: option.id, itemId })}
            onAddFood={openFoodPicker}
            onRestoreFood={id => void restoreFood.restore(id)}
            restoringFoodIds={restoreFood.restoringIds}
            maxItems={DIET_ITEMS_PER_OPTION_MAX}
            totals={option.totals}
            onTotalsChange={next => dispatch({ type: 'setOptionTotals', mealId, optionId: option.id, totals: next })}
            itemErrors={itemErrors}
            totalsErrors={totalsErrors}
            sumTotals={optionTotals}
            accessoryId={`diet-meal-${option.id}`}
            onFieldFocus={(key, y) => onNestedFieldFocus(key, itemsEditorY.current + y)}
          />
        </View>

        {/* Total da refeição (opção de referência). */}
        <SurfaceHero size="sm" glow={false}>
          <Overline>{t('diet.mealEditor.mealTotal')}</Overline>
          <NutrientTotalsRow
            totals={mealTotals?.totals ?? null}
            label={t('diet.mealEditor.mealTotal')}
            variant="emphasis"
            tone="hero"
            testID="diet-meal-total"
          />
        </SurfaceHero>

        {showErrors && mealIssues.length > 0 ? (
          <Text style={styles.error} testID="diet-meal-review" accessibilityLiveRegion="polite">
            {t('diet.mealEditor.reviewErrors')}
          </Text>
        ) : null}

        <Pressable testID="diet-meal-remove" accessibilityRole="button" onPress={confirmRemoveMeal} style={styles.button}>
          <Text style={styles.error}>{t('diet.mealEditor.remove')}</Text>
        </Pressable>
      </ScrollView>

      <View style={localStyles.footer}>
        <PrimaryButton testID="diet-meal-done" label={t('diet.mealEditor.done')} onPress={handleDone} style={styles.grow} />
      </View>

      <TimeWheelSheet
        visible={timeSheetVisible}
        initialHour={timeSheetInitial?.hour ?? 0}
        initialMinute={timeSheetInitial?.minute ?? 0}
        title={t('diet.mealEditor.timeTitle')}
        confirmLabel={t('diet.mealEditor.timeDone')}
        onClose={() => setTimeSheetVisible(false)}
        onConfirm={({ hour, minute }) => {
          setTimeSheetVisible(false);
          dispatch({ type: 'updateMeal', mealId, patch: { time: mealTimeFromParts(hour, minute) } });
        }}
      />
    </KeyboardAvoidingView>
  );
}
