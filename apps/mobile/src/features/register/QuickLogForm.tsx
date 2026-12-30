// CP-N2.2 — Registro rápido: nome (opcional), refeição, macros e calorias.
//
// • Calorias vazias: P×4 + C×4 + G×9, mostrado e enviado.
// • Calorias longe dos macros: aviso, nunca bloqueia.
// • O clientRequestId e o dia nascem com a folha e não mudam: tentar de novo
//   nunca duplica.
// • Os avisos ficam DENTRO da folha: um toast sairia atrás do Modal.
// • Nada do que é digitado vai para log ou PostHog.

import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { MEAL_SLOTS, NUTRIENT_LIMITS, type LocalDate, type MealSlot } from '@blendi/shared';

import { NumericKeyboardAccessory } from '../../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useNumericFieldChain } from '../../hooks/useNumericFieldChain';
import { useToday } from '../../hooks/useToday';
import { trackEvent } from '../../services/analytics.service';
import { toNutritionServiceError, updateFoodLog } from '../../services/nutrition.service';
import { createFoodLogOrQueue } from '../../utils/offlineSubmit.utils';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { showToast } from '../../utils/toast.events';
import { diaryDateTitle } from '../diary/diaryDay.utils';
import type { FieldError, ManualField } from '../diary/diaryEdit.utils';
import {
  buildQuickLogInput,
  correctionForSavedLog,
  emptyQuickLogForm,
  hasAnyValue,
  readQuickLogForm,
} from './quickLog.utils';
import { useRegisterFormStyles } from './useRegisterFormStyles';

const NUMBER_FIELDS = ['protein', 'carbs', 'fat', 'calories'] as const;
const ACCESSORY_ID = 'register-quick-accessory';

export interface QuickLogFormProps {
  clientRequestId: string;
  localDate: LocalDate;
  initialMealSlot: MealSlot;
  /** Gravou: fecha a folha. */
  onDone: () => void;
}

export function QuickLogForm({ clientRequestId, localDate, initialMealSlot, onDone }: QuickLogFormProps) {
  const colors = useColors();
  const styles = useRegisterFormStyles();
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { formatDate } = useDateFormat();
  const today = useToday();
  const queryClient = useQueryClient();
  const { fieldProps, accessoryProps } = useNumericFieldChain(NUMBER_FIELDS, ACCESSORY_ID);

  const [form, setForm] = useState(() => emptyQuickLogForm(initialMealSlot));
  const [showErrors, setShowErrors] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // Trava síncrona: dois toques no mesmo instante ainda veem isSaving = false.
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reading = readQuickLogForm(form);
  const canSave = hasAnyValue(form) && !isSaving;

  const setField = (field: ManualField, value: string) => {
    setMessage(null);
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const errorText = (error: FieldError | undefined): string | null => {
    if (!error) return null;
    if (error.key === 'diary.edit.invalidNumber') return t(error.key, { min: error.min, max: error.max });
    if (error.key === 'errors.validation.too_long') return t(error.key, { max: error.max });
    return t(error.key);
  };

  const handleSave = async () => {
    if (savingRef.current || !hasAnyValue(form)) return;
    const input = buildQuickLogInput(form, { clientRequestId, localDate }, t('register.quick.defaultName'));
    if (!input) {
      setShowErrors(true);
      setMessage(t('errors.validation_invalid_input'));
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    setMessage(null);
    try {
      // CP-N2.3: sem internet, erro de rede, 5xx ou 429 → fila (mesmo id e dia).
      const outcome = await createFoodLogOrQueue(input);
      if (outcome.status === 'queued') {
        trackEvent('meal_logged', { source: 'manual' });
        showToast({ message: t('register.queued'), forceCustom: true });
        if (mountedRef.current) onDone();
        return;
      }
      const saved = outcome.result;
      const correction = correctionForSavedLog(saved, input);
      if (correction) await updateFoodLog(saved.id, correction);
      trackEvent('meal_logged', { source: 'manual' });
      showToast({ message: t('register.saved'), forceCustom: true });
      if (mountedRef.current) onDone();
      await invalidateAfterDiaryChange(queryClient, [localDate], 'food');
    } catch (error) {
      const text = t(toNutritionServiceError(error).translationKey);
      // Folha já fechada: só aí o toast aparece.
      if (mountedRef.current) setMessage(text);
      else showToast({ message: text, forceCustom: true, tone: 'error' });
      // Só a falha destrava: gravado, um toque na folha descendo não reenvia.
      savingRef.current = false;
      if (mountedRef.current) setIsSaving(false);
    }
  };

  const dayKind = diaryDateTitle(localDate, today);
  const dayLabel = dayKind === 'yesterday' ? t('diary.dateNav.yesterday') : formatDate(localDate);

  return (
    <View style={styles.form} testID="quick-log-form">
      {dayKind !== 'today' ? (
        <Text style={styles.note} testID="quick-log-day">
          {t('register.quick.day', { day: dayLabel })}
        </Text>
      ) : null}

      <View>
        <Text style={styles.label}>{t('register.quick.name')}</Text>
        <TextInput
          testID="quick-log-name"
          value={form.name}
          onChangeText={value => setField('name', value)}
          placeholder={t('register.quick.defaultName')}
          placeholderTextColor={colors.text.tertiary}
          style={styles.input}
          accessibilityLabel={t('register.quick.name')}
          maxLength={NUTRIENT_LIMITS.itemNameMaxLength}
        />
      </View>

      <View>
        <Text style={styles.label}>{t('register.quick.meal')}</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {MEAL_SLOTS.map(slot => {
            const selected = slot === form.mealSlot;
            return (
              <Pressable
                key={slot}
                testID={`quick-log-meal-${slot}`}
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected }}
                accessibilityLabel={t(`diary.meals.${slot}`)}
                onPress={() => setForm(prev => ({ ...prev, mealSlot: slot }))}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{t(`diary.meals.${slot}`)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.numbers}>
        {NUMBER_FIELDS.map(field => {
          const error = showErrors ? errorText(reading.errors[field]) : null;
          return (
            <View key={field} style={styles.numberField}>
              <Text style={styles.label}>{t(`register.quick.${field}`)}</Text>
              <TextInput
                testID={`quick-log-${field}`}
                value={form[field]}
                onChangeText={value => setField(field, value)}
                keyboardType="decimal-pad"
                style={[styles.input, error !== null && styles.inputError]}
                accessibilityLabel={t(`register.quick.${field}`)}
                {...fieldProps(field)}
              />
              {error ? <Text style={styles.fieldError}>{error}</Text> : null}
            </View>
          );
        })}
      </View>

      {reading.calculatedCalories !== null ? (
        <Text style={styles.note} testID="quick-log-calculated" accessibilityLiveRegion="polite">
          {t('register.quick.calculated', { kcal: formatCount(reading.calculatedCalories) })}
        </Text>
      ) : null}
      {reading.mismatch ? (
        <Text style={styles.warning} testID="quick-log-mismatch" accessibilityLiveRegion="polite">
          {t('register.quick.mismatch')}
        </Text>
      ) : null}
      {message ? (
        <Text style={styles.error} testID="quick-log-message" accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {message}
        </Text>
      ) : null}

      <Pressable
        testID="quick-log-save"
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave, busy: isSaving }}
        disabled={!canSave}
        onPress={() => void handleSave()}
        style={[styles.button, styles.primary, !canSave && styles.disabled]}
      >
        <Text style={[styles.buttonText, styles.primaryText]}>{t('register.quick.save')}</Text>
      </Pressable>

      <NumericKeyboardAccessory nativeID={ACCESSORY_ID} {...accessoryProps} />
    </View>
  );
}
