// apps/mobile/src/features/diet/screens/DietDayTypesScreen.tsx
// CP-N3.2 (Tarefa 7, decisão 2) — Tipos de dia (Pro): treino, descanso…
//   • até DIET_DAY_TYPES_MAX (contando "Todos os dias", fixo: cobre os dias
//     que os outros não listam — sempre weekdays []);
//   • nome (DIET_DAY_TYPE_NAME_MAX_LENGTH) + chips seg–dom no idioma da conta
//     (WEEKDAYS ISO, Intl — useDietFormat; nunca getDay cru);
//   • dia já usado por outro tipo fica indisponível (impede dia repetido);
//   • apagar tipo pergunta o que fazer com as refeições que só valiam nele
//     (B5: apagar ou mover para outro tipo).
// Grátis: cadeado → paywall pro_feature; os tipos que já existem continuam no
// rascunho e no PUT (B4), só não dá para mexer.
// Edita direto no rascunho; o Salvar da Minha dieta grava.

import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DIET_DAY_TYPES_MAX,
  DIET_DAY_TYPE_NAME_MAX_LENGTH,
  DIET_DEFAULT_DAY_TYPE_ID,
  WEEKDAYS,
  sizes,
  spacing,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { AppIcon } from '../../../components/surface/icons';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { DietSheet } from '../components/DietSheet';
import { ProLockBadge } from '../components/ProLockBadge';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { useDietDraftLiveTotals } from '../hooks/useDietDraftLiveTotals';
import { DIET_MACRO_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useScrollToFocusedField } from '../hooks/useScrollToFocusedField';
import { mealsOnlyInDayType, type DietDraftDayType } from '../model/dietDraft';
import { useDietDraft, useDietDraftStore } from '../model/dietDraftStore';
import { validateDietDraft } from '../model/dietDraftValidation';
import { toggleWeekday, weekdayOwners } from '../model/dietPlanView';
import { translateValidationMessage } from '../model/validationMessages';

export function DietDayTypesScreen({ navigation }: TrackStackScreenProps<'DietDayTypes'>) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { weekdayShort, weekdayLong, dayTypeLabel } = useDietFormat();
  const isPro = useIsPro();
  const { openProFeaturePaywall } = useDietPaywall();
  const { scrollRef, registerField, onFieldFocus, onFieldBlur } = useScrollToFocusedField();

  const draft = useDietDraft();
  const { totals } = useDietDraftLiveTotals(draft);
  const [attempted, setAttempted] = useState(false);
  const [removing, setRemoving] = useState<DietDraftDayType | null>(null);

  const planDayTypes = draft?.plan.dayTypes;
  const dayTypes = useMemo(() => planDayTypes ?? [], [planDayTypes]);
  const owners = useMemo(() => weekdayOwners(dayTypes), [dayTypes]);
  const validation = useMemo(() => (draft && totals ? validateDietDraft(draft, totals) : null), [draft, totals]);
  const dayTypeIssues = validation?.issues.filter(issue => issue.dayTypeId !== undefined) ?? [];
  const editable = isPro;
  const dispatch = useDietDraftStore.getState().dispatch;
  const translate = (message: string) =>
    translateValidationMessage(message, t, value => formatDecimal(value, DIET_MACRO_DECIMALS), {
      max: DIET_DAY_TYPE_NAME_MAX_LENGTH,
    });

  const localStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { paddingHorizontal: spacing.xl, paddingBottom: spacing['5xl'], gap: spacing.xl },
    footer: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      paddingBottom: insets.bottom + spacing.xl,
      borderTopWidth: sizes.hairline,
      borderTopColor: colors.surface.divider,
    },
    weekday: { minWidth: sizes.touchTarget },
  });

  const addDayType = () => {
    if (!editable) {
      openProFeaturePaywall();
      return;
    }
    useDietDraftStore.getState().addDayType('', []);
  };

  const typeName = (type: DietDraftDayType) => {
    const name = dayTypeLabel(type);
    return name.trim().length > 0 ? name : t('diet.dayTypeEditor.unnamed');
  };

  const askRemove = (type: DietDraftDayType) => {
    if (!draft) return;
    const onlyHere = mealsOnlyInDayType(draft.plan, type.id);
    if (onlyHere.length > 0) {
      // B5: perguntar o destino das refeições que só valiam neste tipo.
      setRemoving(type);
      return;
    }
    Alert.alert(
      t('diet.dayTypeEditor.removeTitle', { name: typeName(type) }),
      t('diet.dayTypeEditor.removeSimpleMessage'),
      [
        { text: t('common.actions.cancel'), style: 'cancel' },
        {
          text: t('diet.dayTypeEditor.removeConfirm'),
          style: 'destructive',
          onPress: () => dispatch({ type: 'removeDayType', dayTypeId: type.id, resolution: { kind: 'deleteMeals' } }),
        },
      ],
    );
  };

  const resolveRemoval = (resolution: { kind: 'deleteMeals' } | { kind: 'moveTo'; dayTypeId: string }) => {
    if (!removing) return;
    dispatch({ type: 'removeDayType', dayTypeId: removing.id, resolution });
    setRemoving(null);
  };

  const handleDone = () => {
    if (editable && dayTypeIssues.length > 0) {
      setAttempted(true);
      return;
    }
    navigation.goBack();
  };

  if (!draft) {
    return (
      <View style={localStyles.root} testID="diet-day-types-screen">
        <DietScreenHeader title={t('diet.screens.dayTypes')} onBack={() => navigation.goBack()} testID="diet-day-types-header" />
        <View style={localStyles.content}>
          <Text style={styles.note}>{t('diet.common.loading')}</Text>
        </View>
      </View>
    );
  }

  const removingMeals = removing ? mealsOnlyInDayType(draft.plan, removing.id) : [];
  const destinations = removing ? dayTypes.filter(type => type.id !== removing.id) : [];

  return (
    <KeyboardAvoidingView
      style={localStyles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="diet-day-types-screen"
    >
      <DietScreenHeader title={t('diet.screens.dayTypes')} onBack={() => navigation.goBack()} testID="diet-day-types-header" />
      <ScrollView ref={scrollRef} contentContainerStyle={localStyles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.note}>{t('diet.dayTypeEditor.intro')}</Text>
        {editable ? null : (
          <View style={styles.card} testID="diet-day-types-locked">
            <Text style={styles.buttonText}>{t('diet.dayTypeEditor.lockedTitle')}</Text>
            <ProLockBadge onPress={openProFeaturePaywall} testID="diet-day-types-lock" />
          </View>
        )}

        {dayTypes.map(type => {
          if (type.id === DIET_DEFAULT_DAY_TYPE_ID) {
            return (
              <View key={type.id} style={styles.card} testID={`diet-day-type-${type.id}`}>
                <Text style={styles.buttonText}>{dayTypeLabel(type)}</Text>
                <Text style={styles.note}>{t('diet.dayTypeEditor.allDaysNote')}</Text>
              </View>
            );
          }
          const issues = attempted ? dayTypeIssues.filter(issue => issue.dayTypeId === type.id) : [];
          const nameIssue = issues.find(issue => issue.field === 'name');
          const weekdaysIssue = issues.find(issue => issue.field?.startsWith('weekdays'));
          return (
            <View key={type.id} style={styles.card} testID={`diet-day-type-${type.id}`} onLayout={registerField(type.id)}>
              <View style={styles.rowHeader}>
                <TextInput
                  testID={`diet-day-type-${type.id}-name`}
                  value={type.name}
                  editable={editable}
                  maxLength={DIET_DAY_TYPE_NAME_MAX_LENGTH}
                  placeholder={t('diet.dayTypeEditor.namePlaceholder')}
                  placeholderTextColor={colors.text.tertiary}
                  accessibilityLabel={t('diet.dayTypeEditor.nameLabel')}
                  onFocus={() => onFieldFocus(type.id)}
                  onBlur={() => onFieldBlur(type.id)}
                  onChangeText={name => dispatch({ type: 'updateDayType', dayTypeId: type.id, patch: { name } })}
                  style={[styles.input, styles.grow, nameIssue ? styles.inputError : null, !editable && styles.disabled]}
                />
                {editable ? (
                  <Pressable
                    testID={`diet-day-type-${type.id}-remove`}
                    accessibilityRole="button"
                    accessibilityLabel={t('diet.dayTypeEditor.removeA11y', { name: typeName(type) })}
                    onPress={() => askRemove(type)}
                    style={styles.iconButton}
                  >
                    <AppIcon name="trash" size={sizes.iconMd} color={colors.text.secondary} />
                  </Pressable>
                ) : null}
              </View>
              {nameIssue ? <Text style={styles.fieldError}>{translate(nameIssue.message)}</Text> : null}
              <Text style={styles.label}>{t('diet.dayTypeEditor.weekdaysLabel')}</Text>
              <View style={styles.chips}>
                {WEEKDAYS.map(weekday => {
                  const checked = type.weekdays.includes(weekday);
                  const owner = owners.get(weekday);
                  const takenBy = owner !== undefined && owner !== type.id ? dayTypes.find(other => other.id === owner) : undefined;
                  const disabled = !editable || takenBy !== undefined;
                  return (
                    <Pressable
                      key={weekday}
                      testID={`diet-day-type-${type.id}-weekday-${weekday}`}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled }}
                      accessibilityLabel={
                        takenBy
                          ? t('diet.dayTypeEditor.weekdayTakenA11y', { day: weekdayLong(weekday), name: typeName(takenBy) })
                          : weekdayLong(weekday)
                      }
                      disabled={disabled}
                      onPress={() => {
                        const next = toggleWeekday(dayTypes, type.id, weekday);
                        if (next) dispatch({ type: 'updateDayType', dayTypeId: type.id, patch: { weekdays: next } });
                      }}
                      style={[localStyles.weekday, styles.chip, checked && styles.chipSelected, disabled && !checked && styles.disabled]}
                    >
                      <Text style={[styles.chipText, checked && styles.chipTextSelected]}>{weekdayShort(weekday)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {weekdaysIssue ? <Text style={styles.fieldError}>{translate(weekdaysIssue.message)}</Text> : null}
            </View>
          );
        })}

        {dayTypes.length < DIET_DAY_TYPES_MAX ? (
          <Pressable
            testID="diet-day-types-add"
            accessibilityRole="button"
            accessibilityHint={editable ? undefined : t('diet.common.proFeatureHint')}
            onPress={addDayType}
            style={[styles.button, styles.rowHeader]}
          >
            {editable ? null : <AppIcon name="lock" size={sizes.iconXs} color={colors.surface.accentText} />}
            <Text style={styles.linkText}>{t('diet.dayTypeEditor.add')}</Text>
          </Pressable>
        ) : (
          <Text style={styles.note} testID="diet-day-types-limit">
            {t('diet.dayTypeEditor.limit', { max: DIET_DAY_TYPES_MAX })}
          </Text>
        )}
      </ScrollView>

      <View style={localStyles.footer}>
        <Pressable testID="diet-day-types-done" accessibilityRole="button" onPress={handleDone} style={[styles.button, styles.primary]}>
          <Text style={[styles.buttonText, styles.primaryText]}>{t('diet.dayTypeEditor.done')}</Text>
        </Pressable>
      </View>

      {/* B5 — o que fazer com as refeições que só valiam no tipo apagado. */}
      <DietSheet
        visible={removing !== null}
        onClose={() => setRemoving(null)}
        title={removing ? t('diet.dayTypeEditor.removeTitle', { name: typeName(removing) }) : ''}
        testID="diet-day-types-remove-sheet"
      >
        <View style={styles.section}>
          <Text style={styles.note}>{t('diet.dayTypeEditor.mealsQuestion', { count: removingMeals.length })}</Text>
          <Pressable
            testID="diet-day-types-remove-delete-meals"
            accessibilityRole="button"
            onPress={() => resolveRemoval({ kind: 'deleteMeals' })}
            style={styles.button}
          >
            <Text style={styles.error}>{t('diet.dayTypeEditor.deleteMeals', { count: removingMeals.length })}</Text>
          </Pressable>
          {destinations.map(destination => (
            <Pressable
              key={destination.id}
              testID={`diet-day-types-remove-move-${destination.id}`}
              accessibilityRole="button"
              onPress={() => resolveRemoval({ kind: 'moveTo', dayTypeId: destination.id })}
              style={styles.button}
            >
              <Text style={styles.buttonText}>{t('diet.dayTypeEditor.moveTo', { name: typeName(destination) })}</Text>
            </Pressable>
          ))}
        </View>
      </DietSheet>
    </KeyboardAvoidingView>
  );
}
