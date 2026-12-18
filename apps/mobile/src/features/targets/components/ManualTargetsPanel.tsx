// apps/mobile/src/features/targets/components/ManualTargetsPanel.tsx
// CP-N3.4 — Modo "Definir manualmente": kcal, P, C, G (inteiros). Campo
// vazio mostra o valor derivado como "Calculado: X" (kcal pelos macros; macro
// pelas kcal — a mesma conta da API). kcal × macros que não batem: só aviso.
// Erro por campo só depois que a pessoa digitou algo no campo.

import { StyleSheet, Text, TextInput, View } from 'react-native';
import { borderRadius, fontSizes, fonts, layoutFractions, sizes, spacing } from '@blendi/shared';

import { keyboardAccessoryId } from '../../../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import type { TranslationKey } from '../../../locales/i18n';
import { translateValidationMessage } from '../../diet/model/validationMessages';
import {
  MANUAL_TARGET_KEYS,
  type ManualTargetKey,
  type ManualTargetsFormResult,
  type ManualTargetsTexts,
} from '../model/manualTargetsForm';
import { TargetWarningBox } from './TargetWarningBox';

const LABEL_KEYS: Record<ManualTargetKey, TranslationKey> = {
  calories: 'common.macros.calories',
  protein: 'common.macros.protein',
  carbs: 'common.macros.carbs',
  fat: 'common.macros.fat',
};

export interface ManualTargetsPanelProps {
  texts: ManualTargetsTexts;
  /** Campos que a pessoa já mexeu (só eles mostram erro). */
  touched: ReadonlySet<ManualTargetKey>;
  result: ManualTargetsFormResult;
  disabled: boolean;
  accessoryId: string;
  onChangeText: (key: ManualTargetKey, text: string) => void;
  onFocusField?: (key: ManualTargetKey) => void;
  registerInput?: (key: ManualTargetKey, node: TextInput | null) => void;
  onSubmitField?: (key: ManualTargetKey) => void;
}

export function ManualTargetsPanel({
  texts,
  touched,
  result,
  disabled,
  accessoryId,
  onChangeText,
  onFocusField,
  registerInput,
  onSubmitField,
}: ManualTargetsPanelProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatCount, formatDecimal } = useFormatNumbers();

  const styles = StyleSheet.create({
    panel: { gap: spacing.md },
    note: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    field: { flexBasis: layoutFractions.halfColumn, flexGrow: 1, gap: spacing.sm },
    label: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    input: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
    },
    inputError: { borderColor: colors.feedback.error },
    derived: { color: colors.text.tertiary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.xs },
  });

  const errors = result.kind === 'invalid' ? result.errors : {};
  const completed = result.kind === 'ok' ? result.completed : null;

  return (
    <View style={styles.panel} testID="targets-manual-panel">
      <Text style={styles.note}>{t('targets.manual.intro')}</Text>
      <View style={styles.numbers}>
        {MANUAL_TARGET_KEYS.map((key, index) => {
          const unit = t(key === 'calories' ? 'common.units.kilocalories' : 'common.units.grams');
          const label = t('diet.a11y.labelWithUnit', { label: t(LABEL_KEYS[key]), unit });
          const error = touched.has(key) ? errors[key] : undefined;
          const derivedValue = completed && completed.derived[key] && texts[key].trim().length === 0 ? completed[key] : null;
          const derivedText =
            derivedValue === null ? null : t('targets.manual.calculatedValue', { value: `${formatCount(derivedValue)} ${unit}` });
          const isLast = index === MANUAL_TARGET_KEYS.length - 1;
          return (
            <View key={key} style={styles.field}>
              <Text style={styles.label}>{label}</Text>
              <TextInput
                ref={node => registerInput?.(key, node)}
                accessibilityLabel={label}
                accessibilityHint={derivedText ?? undefined}
                editable={!disabled}
                inputAccessoryViewID={keyboardAccessoryId(accessoryId)}
                keyboardType="number-pad"
                onChangeText={text => onChangeText(key, text)}
                onFocus={() => onFocusField?.(key)}
                onSubmitEditing={() => onSubmitField?.(key)}
                placeholder={derivedValue === null ? undefined : formatCount(derivedValue)}
                placeholderTextColor={colors.text.tertiary}
                returnKeyType={isLast ? 'done' : 'next'}
                style={[styles.input, error ? styles.inputError : null]}
                submitBehavior="submit"
                testID={`targets-manual-${key}`}
                value={texts[key]}
              />
              {derivedText ? (
                <Text style={styles.derived} testID={`targets-manual-${key}-derived`}>
                  {derivedText}
                </Text>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" style={styles.error} testID={`targets-manual-${key}-error`}>
                  {translateValidationMessage(error, t, formatDecimal)}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {result.kind === 'ok' && result.mismatch ? (
        <TargetWarningBox message={t('targets.manual.mismatch')} testID="targets-manual-mismatch" />
      ) : null}
    </View>
  );
}
