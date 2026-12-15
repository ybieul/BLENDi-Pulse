// CP-N2.1 — Folha de edição de um registro do Diário (Modal do React Native,
// como as outras folhas do app; sem biblioteca nova).
//
// • Manual: nome, kcal, P, C, G (um item), refeição e dia (dentro da janela)
//   → PATCH /food-logs/:id. Validação do shared; aviso (não bloqueia) quando
//   kcal não bate com os macros.
// • Blend: refeição e porção (¼ ½ ¾ Tudo); o servidor refaz os macros.
// • Apagar: fecha a folha e apaga com "Desfazer" (o mesmo fluxo do deslizar).
// Água e suplemento não se editam.

import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import {
  MEAL_SLOTS,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  spacing,
  type BlendPortionFraction,
  type FoodLogResponse,
  type LocalDate,
  type MealSlot,
  type UpdateFoodLogInput,
} from '@blendi/shared';

import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import {
  PORTION_OPTIONS,
  buildBlendPatch,
  buildManualPatch,
  canEditItems,
  currentBlendPortion,
  initialManualForm,
  type FieldError,
  type ManualEditForm,
  type ManualField,
} from '../../features/diary/diaryEdit.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { TranslationKey } from '../../locales/i18n';
import { useColors } from '../../hooks/useColors';
import { updateFoodLog, toNutritionServiceError } from '../../services/nutrition.service';
import { useNetworkStore } from '../../store/network.store';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { showToast } from '../../utils/toast.events';
import { DiaryDateNavigator } from './DiaryDateNavigator';

const PORTION_LABELS: Record<BlendPortionFraction, { label: TranslationKey; a11y: TranslationKey }> = {
  0.25: { label: 'diary.edit.portionQuarter', a11y: 'diary.edit.portionQuarterA11y' },
  0.5: { label: 'diary.edit.portionHalf', a11y: 'diary.edit.portionHalfA11y' },
  0.75: { label: 'diary.edit.portionThreeQuarters', a11y: 'diary.edit.portionThreeQuartersA11y' },
  1: { label: 'diary.edit.portionAll', a11y: 'diary.edit.portionAllA11y' },
};

const NUMBER_FIELDS: ReadonlyArray<Exclude<ManualField, 'name'>> = ['calories', 'protein', 'carbs', 'fat'];

export interface DiaryEditSheetProps {
  log: FoodLogResponse | null;
  today: LocalDate;
  onClose: () => void;
  onDelete: (log: FoodLogResponse) => void;
}

export function DiaryEditSheet({ log, today, onClose, onDelete }: DiaryEditSheetProps) {
  const visible = log !== null;
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t, locale } = useAppTranslation();
  const queryClient = useQueryClient();
  const isConnected = useNetworkStore(state => state.isConnected);
  const decimalSeparator = locale === 'pt-BR' ? ',' : '.';

  const [form, setForm] = useState<ManualEditForm | null>(null);
  const [mealSlot, setMealSlot] = useState<MealSlot>('other');
  const [portion, setPortion] = useState<BlendPortionFraction>(1);
  const [errors, setErrors] = useState<Partial<Record<ManualField, FieldError>>>({});
  const [isSaving, setIsSaving] = useState(false);
  // CP-N2.2: aviso DENTRO da folha (o toast saía atrás do Modal, invisível).
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!log) return;
    setForm(initialManualForm(log, decimalSeparator));
    setMealSlot(log.mealSlot);
    setPortion(currentBlendPortion(log));
    setErrors({});
    setMessage(null);
    setIsSaving(false);
  }, [log, decimalSeparator]);

  const isBlend = log?.source === 'blend';
  const itemsEditable = log ? canEditItems(log) : false;

  const preview = useMemo(() => {
    if (!log || !form || isBlend) return null;
    return buildManualPatch(log, { ...form, mealSlot });
  }, [form, isBlend, log, mealSlot]);
  const showMismatch = preview?.ok === true && preview.mismatch;

  const errorText = (error: FieldError | undefined): string | null => {
    if (!error) return null;
    if (error.key === 'diary.edit.invalidNumber') return t(error.key, { min: error.min, max: error.max });
    if (error.key === 'errors.validation.too_long') return t(error.key, { max: error.max });
    return t(error.key);
  };

  const handleSave = async () => {
    if (!log || !form) return;
    if (!isConnected) {
      setMessage(t('diary.edit.offline'));
      return;
    }

    let input: UpdateFoodLogInput | null;
    if (isBlend) {
      input = buildBlendPatch(log, { mealSlot, portionFraction: portion });
    } else {
      const result = buildManualPatch(log, { ...form, mealSlot });
      if (!result.ok) {
        setErrors(result.errors);
        return;
      }
      input = result.input;
    }
    setErrors({});
    setMessage(null);
    if (input === null) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateFoodLog(log.id, input);
      await invalidateAfterDiaryChange(
        queryClient,
        [log.localDate, updated.localDate],
        'food',
      );
      showToast({ message: t('diary.edit.saved'), forceCustom: true });
      onClose();
    } catch (error) {
      const serviceError = toNutritionServiceError(error);
      setMessage(t(serviceError.translationKey));
    } finally {
      setIsSaving(false);
    }
  };

  const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: '90%',
      borderTopLeftRadius: borderRadius.lg * 2,
      borderTopRightRadius: borderRadius.lg * 2,
      backgroundColor: colors.background.primary,
      borderWidth: 1,
      borderColor: colors.overlay.plum[10],
    },
    content: { padding: spacing['3xl'], gap: spacing.xl, paddingBottom: insets.bottom + spacing['3xl'] },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
    label: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm, marginBottom: spacing.sm },
    input: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
    },
    inputError: { borderColor: colors.feedback.error },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.xs, marginTop: spacing.sm },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    numberField: { flexBasis: '45%', flexGrow: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    chip: {
      minHeight: 36,
      paddingHorizontal: spacing.lg,
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
    },
    chipSelected: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    chipText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    chipTextSelected: { color: colors.text.inverse, fontWeight: fontWeights.bold },
    warning: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.xs },
    note: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    actions: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
    button: {
      flex: 1,
      minHeight: 48,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
    },
    primary: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    buttonText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    primaryText: { color: colors.text.inverse },
    deleteButton: { alignSelf: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.xl },
    deleteText: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
  });

  const renderChip = (key: string, label: string, selected: boolean, onPress: () => void, a11y?: string) => (
    <Pressable
      key={key}
      testID={`diary-edit-chip-${key}`}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );

  const setField = (field: ManualField, value: string) => setForm(prev => (prev ? { ...prev, [field]: value } : prev));

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('diary.edit.cancel')} />
        {log && form ? (
          <View style={styles.sheet} testID="diary-edit-sheet">
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <Text style={styles.title} accessibilityRole="header">
                {isBlend ? t('diary.edit.blendTitle') : t('diary.edit.title')}
              </Text>

              {!isBlend && itemsEditable ? (
                <>
                  <View>
                    <Text style={styles.label}>{t('diary.edit.name')}</Text>
                    <TextInput
                      testID="diary-edit-name"
                      value={form.name}
                      onChangeText={value => setField('name', value)}
                      style={[styles.input, errors.name && styles.inputError]}
                      accessibilityLabel={t('diary.edit.name')}
                      maxLength={120}
                    />
                    {errors.name ? <Text style={styles.error}>{errorText(errors.name)}</Text> : null}
                  </View>
                  <View style={styles.numbers}>
                    {NUMBER_FIELDS.map(field => (
                      <View key={field} style={styles.numberField}>
                        <Text style={styles.label}>{t(`diary.edit.${field}`)}</Text>
                        <TextInput
                          testID={`diary-edit-${field}`}
                          value={form[field]}
                          onChangeText={value => setField(field, value)}
                          keyboardType="decimal-pad"
                          style={[styles.input, errors[field] && styles.inputError]}
                          accessibilityLabel={t(`diary.edit.${field}`)}
                        />
                        {errors[field] ? <Text style={styles.error}>{errorText(errors[field])}</Text> : null}
                      </View>
                    ))}
                  </View>
                  {showMismatch ? (
                    <Text style={styles.warning} testID="diary-edit-mismatch" accessibilityLiveRegion="polite">
                      {t('diary.edit.mismatchWarning')}
                    </Text>
                  ) : null}
                </>
              ) : null}

              {!isBlend && !itemsEditable ? <Text style={styles.note}>{t('diary.edit.multipleItems')}</Text> : null}

              <View>
                <Text style={styles.label}>{t('diary.edit.meal')}</Text>
                <View style={styles.chips} accessibilityRole="radiogroup">
                  {MEAL_SLOTS.map(slot =>
                    renderChip(slot, t(`diary.meals.${slot}`), slot === mealSlot, () => setMealSlot(slot)),
                  )}
                </View>
              </View>

              {isBlend ? (
                <View>
                  <Text style={styles.label}>{t('diary.edit.portion')}</Text>
                  <View style={styles.chips} accessibilityRole="radiogroup">
                    {PORTION_OPTIONS.map(option =>
                      renderChip(
                        `portion-${option}`,
                        t(PORTION_LABELS[option].label),
                        option === portion,
                        () => setPortion(option),
                        t(PORTION_LABELS[option].a11y),
                      ),
                    )}
                  </View>
                </View>
              ) : (
                <View>
                  <Text style={styles.label}>{t('diary.edit.day')}</Text>
                  <DiaryDateNavigator
                    date={form.localDate}
                    today={today}
                    onChange={date => setForm(prev => (prev ? { ...prev, localDate: date } : prev))}
                  />
                </View>
              )}

              {message ? (
                <Text style={styles.error} testID="diary-edit-message" accessibilityRole="alert" accessibilityLiveRegion="assertive">
                  {message}
                </Text>
              ) : null}

              <View style={styles.actions}>
                <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
                  <Text style={styles.buttonText}>{t('diary.edit.cancel')}</Text>
                </Pressable>
                <Pressable
                  testID="diary-edit-save"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isSaving, busy: isSaving }}
                  disabled={isSaving}
                  onPress={() => void handleSave()}
                  style={[styles.button, styles.primary]}
                >
                  <Text style={[styles.buttonText, styles.primaryText]}>{t('diary.edit.save')}</Text>
                </Pressable>
              </View>

              <Pressable
                testID="diary-edit-delete"
                accessibilityRole="button"
                onPress={() => onDelete(log)}
                style={styles.deleteButton}
              >
                <Text style={styles.deleteText}>{t('diary.actions.delete')}</Text>
              </Pressable>
            </ScrollView>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}
