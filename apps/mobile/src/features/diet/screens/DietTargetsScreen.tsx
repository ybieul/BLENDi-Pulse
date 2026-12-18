// apps/mobile/src/features/diet/screens/DietTargetsScreen.tsx
// CP-N3.2 (Tarefa 7, D12) — Metas declaradas da dieta: kcal, P, C, G.
// CP-N3.4 — só as kcal são obrigatórias; P/C/G vazios mostram o valor
// derivado como "Calculado: X" (a mesma conta da API, com a proteína do
// perfil — completePartialTargets). Aviso de kcal × macros sem bloquear (só
// com os 4 informados). Texto curto: a escolha de qual meta vale fica em Metas.
// Formulário local (meta parcial não cabe no rascunho); "Aplicar" grava no
// rascunho (setDeclaredTargets) e volta — o Salvar da Minha dieta faz o PUT.
// Sair sem aplicar, com algo digitado → "Descartar alterações?".

import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sizes, spacing } from '@blendi/shared';

import { NumericKeyboardAccessory } from '../../../components/ui/NumericKeyboardAccessory';
import { useAuthStore } from '../../../store/auth.store';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useNumericFieldChain } from '../../../hooks/useNumericFieldChain';
import type { TranslationKey } from '../../../locales/i18n';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { DIET_MACRO_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useScrollToFocusedField } from '../hooks/useScrollToFocusedField';
import { useDietDraft, useDietDraftStore } from '../model/dietDraftStore';
import { NUTRIENT_KEYS, type NutrientKey } from '../model/dietPlanView';
import { readTargetsForm, targetsToTexts, type DietTargetsTexts } from '../model/dietTargetsForm';
import { translateValidationMessage } from '../model/validationMessages';

const ACCESSORY_ID = 'diet-targets-accessory';

const LABEL_KEYS: Record<NutrientKey, TranslationKey> = {
  calories: 'common.macros.calories',
  protein: 'common.macros.protein',
  carbs: 'common.macros.carbs',
  fat: 'common.macros.fat',
};

export function DietTargetsScreen({ navigation }: TrackStackScreenProps<'DietTargets'>) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { formatInputNumber } = useDietFormat();
  const { fieldProps, accessoryProps } = useNumericFieldChain(NUTRIENT_KEYS, ACCESSORY_ID);
  const { scrollRef, registerField, onFieldFocus, onFieldBlur } = useScrollToFocusedField();

  const draft = useDietDraft();
  // A API completa a proteína ausente com a do perfil (prévia igual à do servidor).
  const fallbackProtein = useAuthStore(state => state.user?.dailyProteinTarget ?? 0);
  const current = draft?.plan.declaredTargets ?? null;
  const [initialTexts] = useState<DietTargetsTexts>(() =>
    targetsToTexts(current, value => formatInputNumber(value, DIET_MACRO_DECIMALS)),
  );
  const [texts, setTexts] = useState<DietTargetsTexts>(initialTexts);
  const [showErrors, setShowErrors] = useState(false);

  const result = readTargetsForm(texts, DIET_MACRO_DECIMALS, fallbackProtein);
  const completed = result.kind === 'ok' ? result.completed : null;
  const errors = result.kind === 'invalid' ? result.errors : {};
  const mismatch = result.kind === 'ok' && result.mismatch;
  const changed = NUTRIENT_KEYS.some(key => texts[key] !== initialTexts[key]);

  // Sair sem aplicar, com algo mudado.
  const changedRef = useRef(changed);
  changedRef.current = changed;
  const allowLeaveRef = useRef(false);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', event => {
        if (allowLeaveRef.current || !changedRef.current) return;
        event.preventDefault();
        Alert.alert(t('diet.common.discardTitle'), t('diet.common.discardMessage'), [
          { text: t('diet.common.keepEditing'), style: 'cancel' },
          {
            text: t('diet.common.discardConfirm'),
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              navigation.dispatch(event.data.action);
            },
          },
        ]);
      }),
    [navigation, t],
  );

  const apply = () => {
    if (!draft) return;
    if (result.kind === 'invalid') {
      setShowErrors(true);
      return;
    }
    useDietDraftStore.getState().dispatch({
      type: 'setDeclaredTargets',
      targets: result.kind === 'ok' ? result.targets : null,
    });
    allowLeaveRef.current = true;
    navigation.goBack();
  };

  const clearAll = () => setTexts({ calories: '', protein: '', carbs: '', fat: '' });

  const localStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { paddingHorizontal: spacing.xl, paddingBottom: spacing['5xl'], gap: spacing.xl },
    footer: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      paddingBottom: insets.bottom + spacing.xl,
      borderTopWidth: sizes.hairline,
      borderTopColor: colors.overlay.plum[10],
    },
  });

  return (
    <KeyboardAvoidingView
      style={localStyles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="diet-targets-screen"
    >
      <DietScreenHeader title={t('diet.screens.targets')} onBack={() => navigation.goBack()} testID="diet-targets-header" />
      <ScrollView ref={scrollRef} contentContainerStyle={localStyles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.note}>{t('diet.targets.intro')}</Text>
        <Text style={styles.note} testID="diet-targets-all-or-none">
          {t('diet.targets.allOrNone')}
        </Text>

        <View style={styles.numbers}>
          {NUTRIENT_KEYS.map(key => {
            const chain = fieldProps(key);
            const error = showErrors ? errors[key] : undefined;
            const unit = t(key === 'calories' ? 'common.units.kilocalories' : 'common.units.grams');
            const label = t('diet.a11y.labelWithUnit', { label: t(LABEL_KEYS[key]), unit });
            return (
              <View key={key} style={styles.numberField} onLayout={registerField(key)}>
                <Text style={styles.label}>{label}</Text>
                <TextInput
                  {...chain}
                  testID={`diet-targets-${key}`}
                  value={texts[key]}
                  keyboardType="decimal-pad"
                  accessibilityLabel={label}
                  placeholderTextColor={colors.text.tertiary}
                  style={[styles.input, error ? styles.inputError : null]}
                  onFocus={() => {
                    chain.onFocus();
                    onFieldFocus(key);
                  }}
                  onBlur={() => {
                    chain.onBlur();
                    onFieldBlur(key);
                  }}
                  onChangeText={text => setTexts(previous => ({ ...previous, [key]: text }))}
                />
                {completed && completed.derived[key] && texts[key].trim().length === 0 ? (
                  <Text style={styles.note} testID={`diet-targets-${key}-derived`}>
                    {t('diet.targets.derived', {
                      value: `${formatInputNumber(completed[key], DIET_MACRO_DECIMALS)} ${unit}`,
                    })}
                  </Text>
                ) : null}
                {error ? (
                  <Text style={styles.fieldError} testID={`diet-targets-${key}-error`}>
                    {translateValidationMessage(error, t, value => formatDecimal(value, DIET_MACRO_DECIMALS))}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>

        {mismatch ? (
          <Text style={styles.warning} testID="diet-targets-mismatch">
            {t('diet.targets.mismatch')}
          </Text>
        ) : null}
        <Text style={styles.note}>{t('diet.targets.whereChoice')}</Text>

        {NUTRIENT_KEYS.some(key => texts[key].length > 0) ? (
          <Pressable testID="diet-targets-clear" accessibilityRole="button" onPress={clearAll} style={styles.button}>
            <Text style={styles.buttonText}>{t('diet.targets.clear')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={localStyles.footer}>
        <Pressable
          testID="diet-targets-apply"
          accessibilityRole="button"
          onPress={apply}
          style={[styles.button, styles.primary]}
        >
          <Text style={[styles.buttonText, styles.primaryText]}>{t('diet.targets.apply')}</Text>
        </Pressable>
      </View>
      <NumericKeyboardAccessory nativeID={ACCESSORY_ID} {...accessoryProps} />
    </KeyboardAvoidingView>
  );
}
