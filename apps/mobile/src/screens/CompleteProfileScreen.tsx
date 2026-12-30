// apps/mobile/src/screens/CompleteProfileScreen.tsx
// CP-B.1 — tela de edição dos dados de corpo fora do onboarding.
//
// Alcançável a partir do aviso "complete seu perfil" em MeScreen, para
// contas com hasRealBodyProfile: false (nunca passaram pelo onboarding de
// corpo real, ou passaram antes do CP-B existir e ainda têm os
// placeholders de birthDate/biologicalSex/weightGoal do CP-A.4).
//
// Reaproveita os mesmos campos/validação de OnboardingBodyScreen.tsx, mas
// não toca blendiModel/goal/metas de macro — só os 6 campos de corpo, num
// único PATCH /users/me com o sinal completingBodyOnboarding: true.
//
// CP-R3 — visual do redesign (FlowScreen, TextField com a unidade no campo,
// SegmentedControl nas unidades e nas opções, PrimaryButton fixo embaixo).
// Lógica, PATCH e validação iguais.

import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios from 'axios';

import { calculateMacrosSchema, fonts, fontSizes, fontWeights, spacing, surface } from '@blendi/shared';
import type { UserGoal } from '@blendi/shared';
import { api } from '../config/api';
import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import {
  FlowHeading,
  FlowScreen,
  IconButton,
  InlineNotice,
  PrimaryButton,
  SegmentedControl,
  TextField,
} from '../components/surface';
import { NumericKeyboardAccessory } from '../components/ui/NumericKeyboardAccessory';
import { useOnboardingEntryAnimation } from '../features/onboarding/useOnboardingEntryAnimation';
import { formatFixedDecimal } from '../utils/formatNumbers';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useNumericFieldChain } from '../hooks/useNumericFieldChain';
import { useUnits } from '../hooks/useUnits';
import { useAuthStore } from '../store/auth.store';
import { invalidateAfterGoalChange } from '../utils/diaryInvalidation.utils';
import { getApiErrorTranslationKey } from '../utils/error.utils';
import {
  HEIGHT_FEET_MAX_LENGTH,
  HEIGHT_INCHES_MAX_LENGTH,
  evaluateBodyFields,
  getBodyNumericFields,
  heightCmToFeetInchesTexts,
  translateBodyFieldError,
} from '../utils/bodyFields.utils';
import { kgToPounds } from '../utils/bodyUnits';
import { showToast } from '../utils/toast.utils';
import {
  BIRTH_DATE_MASKED_LENGTH,
  birthDateInputToIso,
  isoToBirthDateInput,
  maskBirthDateInput,
  translateBirthDateError,
} from '../utils/birthDate.utils';
import {
  isWeightGoalLockedByGoal,
  isWeightGoalOptionDisabled,
  resolveDisplayedWeightGoal,
} from '../utils/weightGoalLock.utils';
import type { RootStackParamList } from '../navigation/types';

// ─── Types ────────────────────────────────────────────────────────────────────

type ActivityLevel = 'sedentary' | 'lightlyActive' | 'moderatelyActive' | 'veryActive';
type BiologicalSex = 'male' | 'female';
type WeightGoalOption = 'lose' | 'maintain' | 'gain';

interface ApiErrorResponse {
  code?: string;
}

interface PatchBodyProfileResponse {
  success: true;
  data: {
    user: {
      dailyProteinTarget: number;
      dailyCalorieTarget: number;
      dailyCarbTarget: number;
      dailyFatTarget?: number;
    };
  };
}

interface BodyProfileResponse {
  success: true;
  data: {
    user: {
      weight?: number;
      height?: number;
      birthDate?: string;
      biologicalSex?: BiologicalSex;
      weightGoal?: WeightGoalOption;
      goal?: UserGoal;
      activityLevel?: ActivityLevel;
      unitSystem?: 'metric' | 'imperial';
    };
  };
}

type CompleteProfileScreenProps = NativeStackScreenProps<RootStackParamList, 'CompleteProfile'>;

// ─── Constants ────────────────────────────────────────────────────────────────

const DEFAULT_ACTIVITY: ActivityLevel = 'moderatelyActive';

const KEYBOARD_ACCESSORY_ID = 'completeProfileKeyboardAccessory';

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

async function fetchBodyProfile(): Promise<BodyProfileResponse> {
  const response = await api.get<BodyProfileResponse>('/users/me');
  return response.data;
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function CompleteProfileScreen({ navigation }: CompleteProfileScreenProps) {
  const colorsTheme = useColors();
  const palette = colorsTheme.surface;
  const { t, locale } = useAppTranslation();
  const queryClient = useQueryClient();

  const { data: profileResponse, isLoading: isProfileLoading } = useQuery<BodyProfileResponse>({
    queryKey: QUERY_KEYS.userProfile,
    queryFn: fetchBodyProfile,
    staleTime: CACHE_CONFIG.USER_PROFILE_TTL,
  });
  const profile = profileResponse?.data.user;

  const [unitSystem, setUnitSystemState] = useState<'metric' | 'imperial'>('metric');
  const { inputHeightFeetUnit, inputHeightUnit, weightUnit } = useUnits(unitSystem);
  const isImperial = unitSystem === 'imperial';

  const [weightText, setWeightText] = useState('');
  const [heightText, setHeightText] = useState('');
  // Altura imperial: pés e polegadas em dois campos.
  const [feetText, setFeetText] = useState('');
  const [inchesText, setInchesText] = useState('');
  // Altura salva (cm) enquanto a pessoa não mexe em pés nem polegadas: é ela
  // que vai no PATCH, não a ida e volta cm -> pés/pol -> cm (178 -> 5'10" ->
  // 177.8). Vira null ao mexer em qualquer um dos dois ou trocar de unidade.
  const [untouchedSavedHeightCm, setUntouchedSavedHeightCm] = useState<number | null>(null);
  // Mesma ideia para o peso, nos dois sistemas: sem mexer, vai o peso salvo
  // (81 kg -> 178.6 lbs -> 80.997 kg era a ida e volta). Vira null ao mexer
  // no peso ou trocar de unidade.
  const [untouchedSavedWeightKg, setUntouchedSavedWeightKg] = useState<number | null>(null);
  const [birthDateText, setBirthDateText] = useState('');
  const [biologicalSex, setBiologicalSex] = useState<BiologicalSex | null>(null);
  const [chosenWeightGoal, setWeightGoal] = useState<WeightGoalOption | null>(null);
  // Weight Loss trava "perder peso" (CP-1.1.9): marcada e as outras desabilitadas.
  const savedGoal = profile?.goal ?? null;
  const isWeightGoalLocked = isWeightGoalLockedByGoal(savedGoal);
  const weightGoal = resolveDisplayedWeightGoal(savedGoal, chosenWeightGoal);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(DEFAULT_ACTIVITY);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const hasPrefilled = useRef(false);

  // Pré-preenche uma única vez quando o profile chega — tanto com valores
  // reais (conta antiga, pré-CP-B) quanto com os placeholders do CP-A.4
  // (indistinguíveis dos reais, por isso o usuário sempre pode revisar e
  // confirmar/ajustar todos os 6 campos aqui).
  useEffect(() => {
    if (hasPrefilled.current || !profile) return;
    hasPrefilled.current = true;

    const profileUnitSystem = profile.unitSystem ?? 'metric';
    setUnitSystemState(profileUnitSystem);

    if (typeof profile.weight === 'number') {
      const displayValue = profileUnitSystem === 'imperial' ? kgToPounds(profile.weight) : profile.weight;
      setWeightText(formatFixedDecimal(displayValue, locale));
      setUntouchedSavedWeightKg(profile.weight);
    }

    if (typeof profile.height === 'number') {
      if (profileUnitSystem === 'imperial') {
        const { feetText: savedFeet, inchesText: savedInches } = heightCmToFeetInchesTexts(profile.height);
        setFeetText(savedFeet);
        setInchesText(savedInches);
        setUntouchedSavedHeightCm(profile.height);
      } else {
        setHeightText(formatFixedDecimal(profile.height, locale));
      }
    }

    if (profile.birthDate) {
      setBirthDateText(isoToBirthDateInput(profile.birthDate));
    }

    if (profile.biologicalSex) {
      setBiologicalSex(profile.biologicalSex);
    }

    if (profile.weightGoal) {
      setWeightGoal(profile.weightGoal);
    }

    if (profile.activityLevel && ACTIVITY_LEVELS.some(({ key }) => key === profile.activityLevel)) {
      setActivityLevel(profile.activityLevel);
    }
  }, [locale, profile]);

  // Leitura estrita ("70abc", "1.2.3", "-3" e "1e2" são inválidos), conversão
  // para kg/cm e mensagem de cada campo: bodyFields.utils.ts. Os limites vêm
  // do shared.
  const bodyFields = evaluateBodyFields({
    unitSystem,
    weightText,
    heightText,
    feetText,
    inchesText,
    untouchedSavedHeightCm,
    untouchedSavedWeightKg,
    weightUnit,
    metricHeightUnit: inputHeightUnit,
    locale,
  });
  const storageWeight = bodyFields.weightKg;
  const storageHeight = bodyFields.heightCm;
  const { weightValid, heightValid } = bodyFields;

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

  const { fieldProps, accessoryProps } = useNumericFieldChain(getBodyNumericFields(unitSystem), KEYBOARD_ACCESSORY_ID);

  const canSubmit = weightValid && heightValid && birthDateValid && biologicalSex !== null && weightGoal !== null;

  const handleUnitSystemChange = (nextUnitSystem: 'metric' | 'imperial') => {
    if (nextUnitSystem === unitSystem) return;
    setUnitSystemState(nextUnitSystem);
    setWeightText('');
    setHeightText('');
    setFeetText('');
    setInchesText('');
    setUntouchedSavedHeightCm(null);
    setUntouchedSavedWeightKg(null);
  };

  const handleWeightChange = (text: string) => {
    setWeightText(text);
    setUntouchedSavedWeightKg(null);
  };

  const handleFeetChange = (text: string) => {
    setFeetText(text);
    setUntouchedSavedHeightCm(null);
  };

  const handleInchesChange = (text: string) => {
    setInchesText(text);
    setUntouchedSavedHeightCm(null);
  };

  const handleSave = async () => {
    if (!canSubmit || storageWeight === null || storageHeight === null || !birthDateIso) {
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const response = await api.patch<PatchBodyProfileResponse>('/users/me', {
        weight: storageWeight,
        height: storageHeight,
        birthDate: birthDateIso,
        biologicalSex,
        weightGoal,
        activityLevel,
        completingBodyOnboarding: true,
      });

      // Recalculo de macros (activityLevel/birthDate/biologicalSex/weight/
      // height/weightGoal são todos gatilhos em updateMe) muda dailyProtein/
      // Calorie/Carb/FatTarget — precisa sincronizar authUser (Zustand), não
      // só invalidar o react-query: telas e cards ainda leem essas metas
      // direto de authUser (CP-N4.4: o relatório semanal não lê mais; usa a
      // meta de cada dia que vem do servidor). Mesmo padrão já usado por
      // OnboardingMacrosScreen.tsx (handleFinish) e MeScreen.tsx
      // (handleConfirmEdit).
      const updatedUser = response.data.data.user;
      useAuthStore.getState().updateUserProfile({
        dailyProteinTarget: updatedUser.dailyProteinTarget,
        dailyCalorieTarget: updatedUser.dailyCalorieTarget,
        dailyCarbTarget: updatedUser.dailyCarbTarget,
        dailyFatTarget: updatedUser.dailyFatTarget,
      });

      // CP-N2.2: o corpo recalcula as metas — as do dia (Home e Diário) também.
      await invalidateAfterGoalChange(queryClient);
      showToast(t('completeProfile.success'));
      navigation.goBack();
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as ApiErrorResponse | undefined;
        const translationKey = getApiErrorTranslationKey(responseData?.code);
        setFormError(t(translationKey));
        return;
      }

      setFormError(t('errors.network_internal_server_error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const { opacity, translateY } = useOnboardingEntryAnimation();

  const weightPlaceholder =
    unitSystem === 'imperial' ? t('onboarding.weightPlaceholderImperial') : t('onboarding.weightPlaceholderMetric');

  // FlowScreen já traz o KeyboardAvoidingView + keyboardShouldPersistTaps
  // (sem isso, no iPhone o "Salvar" e as opções ficavam atrás do teclado e o
  // primeiro toque só fechava o teclado).
  return (
    <FlowScreen
      testID="complete-profile-screen"
      header={(
        <View style={styles.backRow}>
          <IconButton
            variant="ghost"
            icon="back"
            onPress={navigation.goBack}
            accessibilityLabel={t('common.actions.back')}
            testID="complete-profile-back"
          />
        </View>
      )}
      footer={(
        <>
          {formError ? (
            <InlineNotice tone="danger" strong accessibilityRole="alert" text={formError} testID="complete-profile-error" />
          ) : null}
          <PrimaryButton
            size="tall"
            label={t('common.actions.save')}
            loading={isSubmitting}
            disabled={!canSubmit || isSubmitting}
            onPress={() => { void handleSave(); }}
            testID="complete-profile-save"
          />
        </>
      )}
    >
      <Animated.View style={[styles.content, { opacity, transform: [{ translateY }] }]}>
        <FlowHeading title={t('completeProfile.title')} subtitle={t('completeProfile.subtitle')} />

        <SegmentedControl<'metric' | 'imperial'>
          options={[
            { value: 'metric', label: t('onboarding.unitSystemMetric') },
            { value: 'imperial', label: t('onboarding.unitSystemImperial') },
          ]}
          value={unitSystem}
          onChange={handleUnitSystemChange}
          accessibilityLabel={t('onboarding.unitSystemLabel')}
          role="radiogroup"
          size="touch"
          labelLines={2}
          testIDPrefix="complete-profile-units"
        />

        <View style={styles.fields}>
          <TextField
            {...fieldProps('weight')}
            label={weightPlaceholder}
            suffix={weightUnit}
            value={weightText}
            onChangeText={handleWeightChange}
            error={weightError}
            keyboardType="decimal-pad"
            editable={!isProfileLoading}
            testID="complete-profile-weight"
          />

          {isImperial ? (
            <View style={styles.heightRow}>
              <View style={styles.heightPart}>
                <TextField
                  {...fieldProps('heightFeet')}
                  label={t('onboarding.heightFeetPlaceholder')}
                  suffix={inputHeightFeetUnit}
                  value={feetText}
                  onChangeText={handleFeetChange}
                  error={heightFeetError}
                  keyboardType="number-pad"
                  maxLength={HEIGHT_FEET_MAX_LENGTH}
                  editable={!isProfileLoading}
                  testID="complete-profile-height-feet"
                />
              </View>
              <View style={styles.heightPart}>
                <TextField
                  {...fieldProps('heightInches')}
                  label={t('onboarding.heightInchesPlaceholder')}
                  suffix={inputHeightUnit}
                  value={inchesText}
                  onChangeText={handleInchesChange}
                  error={heightInchesError}
                  invalid={bodyFields.heightOutOfRange}
                  keyboardType="number-pad"
                  maxLength={HEIGHT_INCHES_MAX_LENGTH}
                  editable={!isProfileLoading}
                  testID="complete-profile-height-inches"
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
              editable={!isProfileLoading}
              testID="complete-profile-height"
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
            editable={!isProfileLoading}
            testID="complete-profile-birth-date"
          />
        </View>

        <View style={styles.group}>
          <Text style={[styles.sectionLabel, { color: colorsTheme.text.secondary }]}>{t('onboarding.biologicalSexLabel')}</Text>
          <SegmentedControl<BiologicalSex | ''>
            options={BIOLOGICAL_SEX_OPTIONS.map(({ key, labelKey }) => ({ value: key, label: t(labelKey), disabled: false }))}
            value={biologicalSex ?? ''}
            onChange={(next) => { if (next) setBiologicalSex(next); }}
            accessibilityLabel={t('onboarding.biologicalSexLabel')}
            role="buttons"
            size="touch"
            testIDPrefix="complete-profile-sex"
          />
        </View>

        <View style={styles.group}>
          <Text style={[styles.sectionLabel, { color: colorsTheme.text.secondary }]}>{t('onboarding.weightGoalLabel')}</Text>
          <SegmentedControl<WeightGoalOption | ''>
            options={WEIGHT_GOAL_OPTIONS.map(({ key, labelKey }) => ({
              value: key,
              label: t(labelKey),
              disabled: isWeightGoalOptionDisabled(savedGoal, key),
            }))}
            value={weightGoal ?? ''}
            onChange={(next) => { if (next) setWeightGoal(next); }}
            accessibilityLabel={t('onboarding.weightGoalLabel')}
            role="buttons"
            size="touch"
            labelLines={2}
            testIDPrefix="complete-profile-weight-goal"
          />
          {isWeightGoalLocked ? (
            <Text style={[styles.lockedHint, { color: palette.textMuted }]}>{t('onboarding.weightGoalLockedByWeightLoss')}</Text>
          ) : null}
        </View>

        <View style={styles.group}>
          <Text style={[styles.sectionLabel, { color: colorsTheme.text.secondary }]}>{t('completeProfile.activityLevelLabel')}</Text>
          <SegmentedControl<ActivityLevel>
            options={ACTIVITY_LEVELS.map(({ key, labelKey }) => ({ value: key, label: t(labelKey), disabled: false }))}
            value={activityLevel}
            onChange={setActivityLevel}
            accessibilityLabel={t('completeProfile.activityLevelLabel')}
            role="buttons"
            size="touch"
            labelLines={2}
            testIDPrefix="complete-profile-activity"
          />
        </View>
      </Animated.View>

      <NumericKeyboardAccessory nativeID={KEYBOARD_ACCESSORY_ID} {...accessoryProps} />
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  backRow: { flexDirection: 'row', marginLeft: -spacing.md },
  content: { gap: spacing.xl },
  fields: { gap: spacing.lg },
  heightRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  heightPart: { flex: 1 },
  group: { gap: spacing.md },
  sectionLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  lockedHint: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: surface.type.captionLineHeight },
});
