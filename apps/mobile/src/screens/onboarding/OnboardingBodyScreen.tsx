// apps/mobile/src/screens/onboarding/OnboardingBodyScreen.tsx
// Passo do onboarding: coleta de dados corporais e cálculo de macros (só
// depois do consentimento de dados de saúde aceito — CP-N3.4).
//
// Inputs numéricos de peso (kg ou lbs) e altura (cm, ou pés + polegadas no
// imperial), sempre enviados em kg/cm, disparam POST /users/calculate-macros
// com debounce de 600ms. O IMC e a classificação são exibidos em tempo real.
// Um seletor de nível de atividade recalcula ao ser alterado.
//
// Caminho principal: preenche dados → CTA "Calcular macros" salva no store e
// avança para OnboardingMacros.
// Caminho alternativo: link "Pular por agora" avança sem salvar dados corporais
// (skipOnboardingBody — o mesmo caminho da recusa do consentimento).
//
// CP-R3 — visual do redesign: unidades no SegmentedControl (sai o
// UnitSystemToggle), campos do kit com a unidade dentro, atividade, sexo e
// objetivo de peso em segmentos (botões com selecionado, como antes) e os
// botões fixos embaixo. Cálculo, debounce, validação e destino: iguais.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { CalculateMacrosResponse, UserGoal } from '@blendi/shared';
import { calculateMacrosSchema, fontSizes, fonts, fontWeights, spacing, surface } from '@blendi/shared';
import { api } from '../../config/api';
import { LinkButton, PrimaryButton, SegmentedControl, TextField } from '../../components/surface';
import { NumericKeyboardAccessory } from '../../components/ui/NumericKeyboardAccessory';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
import { formatFixedDecimal } from '../../utils/formatNumbers';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useNumericFieldChain } from '../../hooks/useNumericFieldChain';
import { useUnits } from '../../hooks/useUnits';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { useOnboardingStore } from '../../store/onboarding.store';
import { getDefaultOnboardingUnitSystem, skipOnboardingBody } from '../../features/onboarding/onboardingBodySkip';
import {
  BIRTH_DATE_MASKED_LENGTH,
  birthDateInputToIso,
  maskBirthDateInput,
  translateBirthDateError,
} from '../../utils/birthDate.utils';
import {
  HEIGHT_FEET_MAX_LENGTH,
  HEIGHT_INCHES_MAX_LENGTH,
  evaluateBodyFields,
  getBodyNumericFields,
  translateBodyFieldError,
} from '../../utils/bodyFields.utils';
import {
  isWeightGoalLockedByGoal,
  isWeightGoalOptionDisabled,
  resolveDisplayedWeightGoal,
} from '../../utils/weightGoalLock.utils';

// ─── Types ────────────────────────────────────────────────────────────────────

type ActivityLevel = 'sedentary' | 'lightlyActive' | 'moderatelyActive' | 'veryActive';
type BiologicalSex = 'male' | 'female';
type WeightGoalOption = 'lose' | 'maintain' | 'gain';

type OnboardingBodyScreenProps = {
  navigation: {
    navigate: (screen: 'OnboardingMacros') => void;
  };
};

// ─── Constants ────────────────────────────────────────────────────────────────

const DEBOUNCE_MS = 600;
const DEFAULT_ACTIVITY: ActivityLevel = 'moderatelyActive';
const DEFAULT_GOAL: UserGoal = 'Wellness';

const KEYBOARD_ACCESSORY_ID = 'onboardingBodyKeyboardAccessory';

type ActivityConfig = {
  key: ActivityLevel;
  labelKey:
    | 'onboarding.activitySedentary'
    | 'onboarding.activityLight'
    | 'onboarding.activityModerate'
    | 'onboarding.activityVery';
};

const ACTIVITY_LEVELS: ActivityConfig[] = [
  { key: 'sedentary', labelKey: 'onboarding.activitySedentary' },
  { key: 'lightlyActive', labelKey: 'onboarding.activityLight' },
  { key: 'moderatelyActive', labelKey: 'onboarding.activityModerate' },
  { key: 'veryActive', labelKey: 'onboarding.activityVery' },
];

type BiologicalSexConfig = {
  key: BiologicalSex;
  labelKey: 'onboarding.biologicalSexMale' | 'onboarding.biologicalSexFemale';
};

const BIOLOGICAL_SEX_OPTIONS: BiologicalSexConfig[] = [
  { key: 'male', labelKey: 'onboarding.biologicalSexMale' },
  { key: 'female', labelKey: 'onboarding.biologicalSexFemale' },
];

type WeightGoalConfig = {
  key: WeightGoalOption;
  labelKey: 'onboarding.weightGoalLose' | 'onboarding.weightGoalMaintain' | 'onboarding.weightGoalGain';
};

const WEIGHT_GOAL_OPTIONS: WeightGoalConfig[] = [
  { key: 'lose', labelKey: 'onboarding.weightGoalLose' },
  { key: 'maintain', labelKey: 'onboarding.weightGoalMaintain' },
  { key: 'gain', labelKey: 'onboarding.weightGoalGain' },
];

const IMC_CLASS_KEYS = {
  underweight: 'onboarding.imcUnderweight',
  normal: 'onboarding.imcNormal',
  overweight: 'onboarding.imcOverweight',
  obese: 'onboarding.imcObese',
} as const;

// ─── Screen ───────────────────────────────────────────────────────────────────

export function OnboardingBodyScreen({ navigation }: OnboardingBodyScreenProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t, locale } = useAppTranslation();
  const selectedGoal = useOnboardingStore((state) => state.selectedGoal);
  const selectedUnitSystem = useOnboardingStore((state) => state.unitSystem);
  const setBodyData = useOnboardingStore((state) => state.setBodyData);
  const setUnitSystem = useOnboardingStore((state) => state.setUnitSystem);
  const setCalculatedMacros = useOnboardingStore((state) => state.setCalculatedMacros);

  const defaultUnitSystem = useRef(getDefaultOnboardingUnitSystem()).current;
  const effectiveUnitSystem = selectedUnitSystem ?? defaultUnitSystem;
  const { inputHeightFeetUnit, inputHeightUnit, weightUnit } = useUnits(effectiveUnitSystem);
  const isImperial = effectiveUnitSystem === 'imperial';

  const [weightText, setWeightText] = useState('');
  const [heightText, setHeightText] = useState('');
  // Altura imperial: pés e polegadas em dois campos.
  const [feetText, setFeetText] = useState('');
  const [inchesText, setInchesText] = useState('');
  const [birthDateText, setBirthDateText] = useState('');
  const [biologicalSex, setBiologicalSex] = useState<BiologicalSex | null>(null);
  const [chosenWeightGoal, setWeightGoal] = useState<WeightGoalOption | null>(null);
  // Weight Loss trava "perder peso" (CP-1.1.9): a opção já aparece marcada e
  // as outras desabilitadas.
  const isWeightGoalLocked = isWeightGoalLockedByGoal(selectedGoal);
  const weightGoal = resolveDisplayedWeightGoal(selectedGoal, chosenWeightGoal);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(DEFAULT_ACTIVITY);
  const [isCalculating, setIsCalculating] = useState(false);
  const [result, setResult] = useState<CalculateMacrosResponse | null>(null);
  const [macrosError, setMacrosError] = useState(false);
  const calculationRequestIdRef = useRef(0);

  useEffect(() => {
    if (selectedUnitSystem === null) {
      setUnitSystem(defaultUnitSystem);
    }
  }, [defaultUnitSystem, selectedUnitSystem, setUnitSystem]);

  // Leitura estrita ("70abc", "1.2.3", "-3" e "1e2" são inválidos), conversão
  // para kg/cm e mensagem de cada campo: bodyFields.utils.ts. Os limites vêm
  // do shared. Esta tela não tem peso nem altura salvos para pré-preencher.
  const bodyFields = evaluateBodyFields({
    unitSystem: effectiveUnitSystem,
    weightText,
    heightText,
    feetText,
    inchesText,
    untouchedSavedHeightCm: null,
    untouchedSavedWeightKg: null,
    weightUnit,
    metricHeightUnit: inputHeightUnit,
    locale,
  });
  const storageWeight = bodyFields.weightKg;
  const storageHeight = bodyFields.heightCm;
  const { weightValid, heightValid } = bodyFields;

  // birthDate validado pelo mesmo schema Zod do backend (calculateMacrosSchema.
  // shape.birthDate, packages/shared/src/schemas/user.ts) — reaproveita a
  // faixa de idade plausível (13-120) já estabelecida ali, sem duplicar a
  // constante nem a lógica de cálculo de idade aqui.
  const birthDateIso = birthDateInputToIso(birthDateText);
  const birthDateValidation = birthDateIso
    ? calculateMacrosSchema.shape.birthDate.safeParse(birthDateIso)
    : null;
  const birthDateValid = birthDateValidation?.success === true;
  const birthDateError =
    birthDateText.length === BIRTH_DATE_MASKED_LENGTH && birthDateValidation && !birthDateValidation.success
      ? translateBirthDateError(t, birthDateValidation.error.issues[0]?.message ?? '')
      : undefined;

  // Só depois que a pessoa digitou algo: erro de formato primeiro; depois,
  // fora da faixa (a faixa aceita, na unidade do usuário).
  const weightError = translateBodyFieldError(t, bodyFields.errors.weight);
  const heightError = translateBodyFieldError(t, bodyFields.errors.height);
  const heightFeetError = translateBodyFieldError(t, bodyFields.errors.heightFeet);
  const heightInchesError = translateBodyFieldError(t, bodyFields.errors.heightInches);

  const { fieldProps, accessoryProps } = useNumericFieldChain(
    getBodyNumericFields(effectiveUnitSystem),
    KEYBOARD_ACCESSORY_ID,
  );

  const canFetch = weightValid && heightValid && birthDateValid && biologicalSex !== null && weightGoal !== null;

  // Requisição de cálculo de macros — usada tanto pelo debounce automático
  // quanto pelo retry manual. calculationRequestIdRef substitui o antigo
  // "stale flag" local do efeito: como agora duas origens podem disparar
  // esta função, um contador compartilhado garante que só a resposta da
  // chamada mais recente atualize o estado.
  const runMacrosCalculation = useCallback(async () => {
    if (!canFetch) {
      return;
    }

    const goal: UserGoal = selectedGoal ?? DEFAULT_GOAL;
    const requestId = calculationRequestIdRef.current + 1;
    calculationRequestIdRef.current = requestId;

    setIsCalculating(true);
    setMacrosError(false);

    try {
      const response = await api.post<{ success: true; data: CalculateMacrosResponse }>(
        '/users/calculate-macros',
        {
          weight: storageWeight,
          height: storageHeight,
          birthDate: birthDateIso,
          biologicalSex,
          activityLevel,
          goal,
          weightGoal,
          unitSystem: 'metric',
        },
      );

      if (calculationRequestIdRef.current === requestId) {
        setResult(response.data.data);
      }
    } catch {
      if (calculationRequestIdRef.current === requestId) {
        setResult(null);
        setMacrosError(true);
      }
    } finally {
      if (calculationRequestIdRef.current === requestId) {
        setIsCalculating(false);
      }
    }
  }, [activityLevel, biologicalSex, birthDateIso, canFetch, selectedGoal, storageHeight, storageWeight, weightGoal]);

  // Debounced auto-cálculo — dispara runMacrosCalculation 600ms após a
  // última mudança de peso/altura/atividade/objetivo.
  useEffect(() => {
    if (!canFetch) {
      setResult(null);
      setIsCalculating(false);
      setMacrosError(false);
      return;
    }

    const timer = setTimeout(() => {
      void runMacrosCalculation();
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [canFetch, runMacrosCalculation]);

  const handleRetryMacrosCalculation = useCallback(() => {
    void runMacrosCalculation();
  }, [runMacrosCalculation]);

  const handleContinue = () => {
    if (
      !result ||
      storageWeight === null ||
      storageHeight === null ||
      !birthDateIso ||
      !biologicalSex ||
      !weightGoal
    ) return;
    setBodyData({
      weight: storageWeight,
      height: storageHeight,
      activityLevel,
      birthDate: birthDateIso,
      biologicalSex,
      weightGoal,
    });
    setUnitSystem(effectiveUnitSystem);
    setCalculatedMacros({
      calculatedProtein: result.dailyProteinTarget,
      calculatedCalories: result.dailyCalorieTarget,
      calculatedCarbs: result.dailyCarbTarget,
      imc: result.imc,
    });
    navigation.navigate('OnboardingMacros');
  };

  const handleSkip = () => {
    skipOnboardingBody(navigation, effectiveUnitSystem);
  };

  const handleUnitSystemChange = (nextUnitSystem: 'metric' | 'imperial') => {
    if (nextUnitSystem === effectiveUnitSystem) {
      return;
    }

    setUnitSystem(nextUnitSystem);
    setWeightText('');
    setHeightText('');
    setFeetText('');
    setInchesText('');
    setResult(null);
    setIsCalculating(false);
  };

  const weightPlaceholder = effectiveUnitSystem === 'imperial'
    ? t('onboarding.weightPlaceholderImperial')
    : t('onboarding.weightPlaceholderMetric');

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingBody')}
      title={t('onboarding.bodyTitle')}
      subtitle={t('onboarding.bodySubtitle')}
      testID="onboarding-body-screen"
      footer={(
        <>
          <PrimaryButton
            size="tall"
            label={t('onboarding.calculateMacros')}
            disabled={result === null}
            onPress={handleContinue}
            testID="onboarding-body-continue"
          />
          <View style={styles.centered}>
            <LinkButton tone="muted" label={t('onboarding.skipCalculation')} onPress={handleSkip} testID="onboarding-body-skip" />
          </View>
        </>
      )}
    >
      <SegmentedControl<'metric' | 'imperial'>
        options={[
          { value: 'metric', label: t('onboarding.unitSystemMetric') },
          { value: 'imperial', label: t('onboarding.unitSystemImperial') },
        ]}
        value={effectiveUnitSystem}
        onChange={handleUnitSystemChange}
        accessibilityLabel={t('onboarding.unitSystemLabel')}
        role="radiogroup"
        size="touch"
        labelLines={2}
        testIDPrefix="onboarding-units"
      />

      <View style={styles.fields}>
        <TextField
          {...fieldProps('weight')}
          label={weightPlaceholder}
          suffix={weightUnit}
          value={weightText}
          onChangeText={setWeightText}
          error={weightError}
          keyboardType="decimal-pad"
          testID="onboarding-body-weight"
        />

        {isImperial ? (
          <View style={styles.heightRow}>
            <View style={styles.heightPart}>
              <TextField
                {...fieldProps('heightFeet')}
                label={t('onboarding.heightFeetPlaceholder')}
                suffix={inputHeightFeetUnit}
                value={feetText}
                onChangeText={setFeetText}
                error={heightFeetError}
                keyboardType="number-pad"
                maxLength={HEIGHT_FEET_MAX_LENGTH}
                testID="onboarding-body-height-feet"
              />
            </View>
            <View style={styles.heightPart}>
              <TextField
                {...fieldProps('heightInches')}
                label={t('onboarding.heightInchesPlaceholder')}
                suffix={inputHeightUnit}
                value={inchesText}
                onChangeText={setInchesText}
                error={heightInchesError}
                invalid={bodyFields.heightOutOfRange}
                keyboardType="number-pad"
                maxLength={HEIGHT_INCHES_MAX_LENGTH}
                testID="onboarding-body-height-inches"
              />
            </View>
          </View>
        ) : (
          <TextField
            {...fieldProps('height')}
            label={t('onboarding.heightPlaceholderMetric')}
            suffix={inputHeightUnit}
            value={heightText}
            onChangeText={setHeightText}
            error={heightError}
            keyboardType="decimal-pad"
            testID="onboarding-body-height"
          />
        )}

        <TextField
          {...fieldProps('birthDate')}
          label={t('onboarding.birthDatePlaceholder')}
          value={birthDateText}
          onChangeText={(text) => { setBirthDateText(maskBirthDateInput(text)); }}
          error={birthDateError}
          keyboardType="number-pad"
          maxLength={BIRTH_DATE_MASKED_LENGTH}
          testID="onboarding-body-birth-date"
        />
      </View>

      {/* IMC em tempo real */}
      {canFetch ? (
        <View style={styles.imcContainer} accessibilityLiveRegion="polite">
          {isCalculating ? (
            <ActivityIndicator size="small" color={palette.optionOnBorder} />
          ) : result ? (
            <View style={styles.imcContent}>
              <Text style={[styles.imcValue, { color: colors.text.primary }]}>
                {t('onboarding.imcLabel')} {formatFixedDecimal(result.imc, locale)}
              </Text>
              <Text style={[styles.imcClassification, { color: colors.text.secondary }]}>
                {t(IMC_CLASS_KEYS[result.imcClassification])}
              </Text>
            </View>
          ) : macrosError ? (
            <View style={styles.imcErrorContent}>
              <Text style={[styles.imcErrorText, { color: palette.fieldError }]} accessibilityRole="alert">
                {t('onboarding.macrosCalculationError')}
              </Text>
              <LinkButton label={t('common.actions.retry')} onPress={handleRetryMacrosCalculation} testID="onboarding-body-retry" />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Nível de atividade */}
      <View style={styles.group}>
        <Text style={[styles.sectionLabel, { color: colors.text.secondary }]}>{t('onboarding.activityLevelLabel')}</Text>
        <SegmentedControl<ActivityLevel>
          options={ACTIVITY_LEVELS.map(({ key, labelKey }) => ({ value: key, label: t(labelKey) }))}
          value={activityLevel}
          onChange={setActivityLevel}
          accessibilityLabel={t('onboarding.activityLevelLabel')}
          role="buttons"
          size="touch"
          labelLines={2}
          testIDPrefix="onboarding-activity"
        />
      </View>

      {/* Sexo biológico */}
      <View style={styles.group}>
        <Text style={[styles.sectionLabel, { color: colors.text.secondary }]}>{t('onboarding.biologicalSexLabel')}</Text>
        <SegmentedControl<BiologicalSex | ''>
          options={BIOLOGICAL_SEX_OPTIONS.map(({ key, labelKey }) => ({ value: key, label: t(labelKey) }))}
          value={biologicalSex ?? ''}
          onChange={(next) => { if (next) setBiologicalSex(next); }}
          accessibilityLabel={t('onboarding.biologicalSexLabel')}
          role="buttons"
          size="touch"
          testIDPrefix="onboarding-sex"
        />
      </View>

      {/* Objetivo de peso */}
      <View style={styles.group}>
        <Text style={[styles.sectionLabel, { color: colors.text.secondary }]}>{t('onboarding.weightGoalLabel')}</Text>
        <SegmentedControl<WeightGoalOption | ''>
          options={WEIGHT_GOAL_OPTIONS.map(({ key, labelKey }) => ({
            value: key,
            label: t(labelKey),
            disabled: isWeightGoalOptionDisabled(selectedGoal, key),
          }))}
          value={weightGoal ?? ''}
          onChange={(next) => { if (next) setWeightGoal(next); }}
          accessibilityLabel={t('onboarding.weightGoalLabel')}
          role="buttons"
          size="touch"
          labelLines={2}
          testIDPrefix="onboarding-weight-goal"
        />
        {isWeightGoalLocked ? (
          <Text style={[styles.lockedHint, { color: palette.textMuted }]}>{t('onboarding.weightGoalLockedByWeightLoss')}</Text>
        ) : null}
      </View>

      <NumericKeyboardAccessory nativeID={KEYBOARD_ACCESSORY_ID} {...accessoryProps} />
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg },
  heightRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  heightPart: { flex: 1 },
  imcContainer: { minHeight: spacing['4xl'], justifyContent: 'center' },
  imcContent: { gap: spacing.xs },
  imcValue: { fontFamily: fonts.mono, fontSize: fontSizes.lg, fontWeight: fontWeights.medium },
  imcClassification: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  imcErrorContent: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  imcErrorText: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  group: { gap: spacing.md },
  sectionLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  lockedHint: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: surface.type.captionLineHeight },
  centered: { alignItems: 'center' },
});
