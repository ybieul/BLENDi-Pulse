// apps/mobile/src/screens/onboarding/OnboardingMacrosScreen.tsx
// Último passo do onboarding: confirmação das metas de macros.
//
// Campos pré-preenchidos com os valores calculados na etapa anterior (se o
// usuário não pulou o cálculo). O usuário pode ajustar antes de confirmar.
//
// Ao pressionar "Finish setup":
//   0. CP-N3.4: consentimento de dados de saúde que ficou no rascunho (sem
//      rede na hora) é enviado antes (melhor esforço — não prende).
//   1. PATCH /users/me → persiste modelo, goal, macros, dados corporais,
//      planFollowing e completingOnboarding: true. CP-N3.4 (C5): a conclusão
//      é gravada no SERVIDOR aqui, não no fim da animação; a marca do
//      aparelho vira cache (markOnboardingSavedOnServer).
//   2. Sucesso → abre "Montando seu plano" (OnboardingBuildingPlanScreen), que
//      chama completeOnboarding() + resetOnboarding() quando termina.
//      O RootNavigator detecta isNewUser: false e navega para AppFlow.
//   Falha → erro aqui mesmo (formError), sem sair da tela. CP-N3.4: o 400
//   targets/minor-deficit-blocked (menor de 18 com meta de perder peso) não é
//   erro de "tentar de novo": a tela explica e oferece a saída (voltar ao
//   objetivo); o fluxo segue de lá, passando de novo pelo corpo.
//
// CP-N3.4: consentimento RECUSADO → sem campos de meta (o servidor usa as
// metas padrão e ignora corpo/metas no PATCH); a tela explica e só conclui.
//
// CP-R3 — visual do redesign: campos do kit, a recomendação e os erros no
// InlineNotice e o "Finalizar" fixo embaixo. Envio, validação e destino: iguais.

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import axios from 'axios';

import {
  ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET,
  ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET,
  AUTO_CALORIE_TARGET_MIN_SUGGESTION,
  DAILY_CALORIE_TARGET_MAX,
  DAILY_CALORIE_TARGET_MIN,
  DAILY_CARB_TARGET_MAX,
  DAILY_CARB_TARGET_MIN,
  DAILY_PROTEIN_TARGET_VALIDATION_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MIN,
  fontSizes,
  fonts,
  hasAllergies,
  lineHeights,
  resolveDailyTargets,
  spacing,
  TARGETS_ERROR_CODES,
} from '@blendi/shared';
import type { BlendiModel as SharedBlendiModel, UserGoal } from '@blendi/shared';
import { api } from '../../config/api';
import { InlineNotice, LinkButton, PrimaryButton, TextField } from '../../components/surface';
import { NumericKeyboardAccessory } from '../../components/ui/NumericKeyboardAccessory';
import { OnboardingStepLayout } from '../../features/onboarding/OnboardingStepLayout';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useNumericFieldChain } from '../../hooks/useNumericFieldChain';
import type { OnboardingScreenProps } from '../../navigation/types';
import { useAuthStore } from '../../store/auth.store';
import { useOnboardingStore } from '../../store/onboarding.store';
import { onboardingStepOf } from '../../navigation/onboardingSteps';
import { applyHealthDataConsentResult, postHealthDataConsent } from '../../features/consent/healthDataConsent.service';
import { getApiErrorTranslationKey } from '../../utils/error.utils';
import { parseStrictInteger } from '../../utils/numericInput.utils';
import type { TranslationKey } from '../../locales/i18n';

// ─── Types ─────────────────────────────────────────────────────────────────────

type BlendiModel = SharedBlendiModel;

type ValidationIssue = { message: string; code?: string; minimum?: number | bigint; maximum?: number | bigint };

interface ApiErrorResponse {
  code?: string;
}

/** Metas que o PATCH devolve (recusa do consentimento: as padrão do servidor). */
interface PatchedUserTargets {
  dailyProteinTarget?: number;
  dailyCalorieTarget?: number;
  dailyCarbTarget?: number;
}

// ─── Constants ─────────────────────────────────────────────────────────────────

// Faixas de VALIDAÇÃO: as mesmas que o backend aplica (packages/shared) —
// proteína 10–800g, calorias 300–15.000 kcal, carboidratos 0–1.500g. Antes
// eram faixas locais mais estreitas, que barravam aqui valores que o Me aceita.
const PROTEIN_MIN = DAILY_PROTEIN_TARGET_VALIDATION_MIN;
const PROTEIN_MAX = DAILY_PROTEIN_TARGET_VALIDATION_MAX;
const CALORIES_MIN = DAILY_CALORIE_TARGET_MIN;
const CALORIES_MAX = DAILY_CALORIE_TARGET_MAX;
const CARBS_MIN = DAILY_CARB_TARGET_MIN;
const CARBS_MAX = DAILY_CARB_TARGET_MAX;

// Faixa de RECOMENDAÇÃO de carboidratos, só para o texto informativo abaixo
// dos campos. Não é faixa de validação (0–1.500g aceitos, ver acima) e não
// varia por goal, ao contrário de proteína/calorias (GOAL_CONFIG).
const CARBS_RECOMMENDATION_MIN = 50;
const CARBS_RECOMMENDATION_MAX = 800;

// Goal-specific recommendation ranges and suggested defaults shown as placeholders
// when the user skipped body data collection.
const GOAL_CONFIG: Record<
  UserGoal,
  {
    proteinMin: number;
    proteinMax: number;
    caloriesMin: number;
    caloriesMax: number;
    suggestedProtein: number;
    suggestedCalories: number;
  }
> = {
  Muscle:   { proteinMin: 140, proteinMax: 200, caloriesMin: 2000, caloriesMax: 2600, suggestedProtein: 150, suggestedCalories: 2300 },
  Wellness: { proteinMin: 100, proteinMax: 160, caloriesMin: 1600, caloriesMax: 2400, suggestedProtein: 110, suggestedCalories: 2000 },
  Energy:   { proteinMin: 120, proteinMax: 180, caloriesMin: 1700, caloriesMax: 2300, suggestedProtein: 130, suggestedCalories: 1900 },
  Recovery: { proteinMin: 140, proteinMax: 200, caloriesMin: 1700, caloriesMax: 2300, suggestedProtein: 150, suggestedCalories: 2000 },
  // CP-1.1.9 — déficit e proteína alta. Proteína: 2,0 g/kg (PROTEIN_MULTIPLIERS
  // do backend) na mesma faixa de peso de referência do Muscle (70-100 kg;
  // sugerido 75 kg → 150 g). Calorias: faixa do Wellness (manutenção,
  // 1.600-2.400, sugerido 2.000) com o ajuste de 'lose' do backend (-500,
  // WEIGHT_GOAL_CALORIE_ADJUSTMENTS) → 1.100-1.900 e 1.500; o piso sobe para
  // 1.200, o mesmo da sugestão automática (AUTO_CALORIE_TARGET_MIN_SUGGESTION).
  WeightLoss: { proteinMin: 140, proteinMax: 200, caloriesMin: AUTO_CALORIE_TARGET_MIN_SUGGESTION, caloriesMax: 1900, suggestedProtein: 150, suggestedCalories: 1500 },
};
const DEFAULT_GOAL_CONFIG = GOAL_CONFIG.Wellness;

// Ordem visual dos campos (é a ordem do "Próximo").
const MACRO_FIELDS = ['protein', 'calories', 'carbs'] as const;
const KEYBOARD_ACCESSORY_ID = 'onboardingMacrosKeyboardAccessory';

// ─── Screen ────────────────────────────────────────────────────────────────────

export function OnboardingMacrosScreen({ navigation }: OnboardingScreenProps<'OnboardingMacros'>) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const translateKey = (input: string | ValidationIssue) => {
    const raw = typeof input === 'string' ? input : input.message;

    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && 'key' in parsed) {
        const { key, ...vars } = parsed as { key: TranslationKey } & Record<string, unknown>;
        return t(key, vars);
      }
    } catch {
      // não é uma mensagem serializada — trata como chave literal
    }

    if (typeof input !== 'string') {
      if (input.code === 'too_small' && typeof input.minimum === 'number') {
        return t(raw as TranslationKey, { min: input.minimum });
      }
      if (input.code === 'too_big' && typeof input.maximum === 'number') {
        return t(raw as TranslationKey, { max: input.maximum });
      }
    }

    return t(raw as TranslationKey);
  };

  const selectedModel    = useOnboardingStore((state) => state.selectedModel);
  const blendiOwnership  = useOnboardingStore((state) => state.blendiOwnership);
  const otherBlenderModel = useOnboardingStore((state) => state.otherBlenderModel);
  const selectedGoal     = useOnboardingStore((state) => state.selectedGoal);
  const dietaryPreferences = useOnboardingStore((state) => state.dietaryPreferences);
  const allergies = useOnboardingStore((state) => state.allergies);
  const unitSystem       = useOnboardingStore((state) => state.unitSystem);
  const weight           = useOnboardingStore((state) => state.weight);
  const height           = useOnboardingStore((state) => state.height);
  const birthDate        = useOnboardingStore((state) => state.birthDate);
  const biologicalSex    = useOnboardingStore((state) => state.biologicalSex);
  const weightGoal       = useOnboardingStore((state) => state.weightGoal);
  const activityLevel    = useOnboardingStore((state) => state.activityLevel);
  const calculatedProtein  = useOnboardingStore((state) => state.calculatedProtein);
  const calculatedCalories = useOnboardingStore((state) => state.calculatedCalories);
  const calculatedCarbs    = useOnboardingStore((state) => state.calculatedCarbs);
  const planFollowing      = useOnboardingStore((state) => state.planFollowing);
  const healthConsent      = useOnboardingStore((state) => state.healthConsent);
  // CP-N3.4: recusa do consentimento → metas padrão, sem campos.
  const consentDeclined = healthConsent?.status === 'declined';

  // Pre-fill from calculated values; empty string prompts the placeholder hint.
  const [proteinText, setProteinText]   = useState(() =>
    calculatedProtein  !== null ? String(calculatedProtein)  : '',
  );
  const [caloriesText, setCaloriesText] = useState(() =>
    calculatedCalories !== null ? String(calculatedCalories) : '',
  );
  const [carbsText, setCarbsText] = useState(() =>
    calculatedCarbs !== null ? String(calculatedCarbs) : '',
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError]       = useState<string | null>(null);
  // CP-N3.4: o servidor barrou meta de perder peso para menor de 18.
  const [minorBlocked, setMinorBlocked] = useState(false);

  // ── Derived ──────────────────────────────────────────────────────────────────

  const goal: UserGoal         = selectedGoal ?? 'Wellness';
  const blendiModel: BlendiModel = (selectedModel as BlendiModel | null) ?? 'Lite';
  const goalConfig             = GOAL_CONFIG[goal] ?? DEFAULT_GOAL_CONFIG;

  // Leitura estrita (só dígitos ASCII): "12abc" e "150,5" são inválidos — antes
  // o parseInt lia 12 e 150. Texto inválido vira NaN e cai no erro do campo.
  const proteinNum  = parseStrictInteger(proteinText) ?? Number.NaN;
  const caloriesNum = parseStrictInteger(caloriesText) ?? Number.NaN;
  const carbsNum = parseStrictInteger(carbsText) ?? Number.NaN;
  const proteinValid  = !isNaN(proteinNum)  && proteinNum  >= PROTEIN_MIN  && proteinNum  <= PROTEIN_MAX;
  const caloriesValid = !isNaN(caloriesNum) && caloriesNum >= CALORIES_MIN && caloriesNum <= CALORIES_MAX;
  const carbsValid = !isNaN(carbsNum) && carbsNum >= CARBS_MIN && carbsNum <= CARBS_MAX;
  const canSubmit = consentDeclined || (proteinValid && caloriesValid && carbsValid);

  // Erro inline só depois que o usuário já digitou algo — sem isso o botão
  // "Finish setup" fica desabilitado sem nenhuma explicação visível quando o
  // valor preenchido cai fora da faixa aceita (a faixa de validação não é a
  // mesma do texto de recomendação acima).
  const proteinError = proteinText.length > 0 && !proteinValid
    ? t('errors.validation.number_range', { min: PROTEIN_MIN, max: PROTEIN_MAX })
    : undefined;
  const caloriesError = caloriesText.length > 0 && !caloriesValid
    ? t('errors.validation.number_range', { min: CALORIES_MIN, max: CALORIES_MAX })
    : undefined;
  const carbsError = carbsText.length > 0 && !carbsValid
    ? t('errors.validation.number_range', { min: CARBS_MIN, max: CARBS_MAX })
    : undefined;

  const { fieldProps, accessoryProps } = useNumericFieldChain(MACRO_FIELDS, KEYBOARD_ACCESSORY_ID);

  const goalLabel = translateKey(`onboarding.goal${goal}`);

  // ── Actions ───────────────────────────────────────────────────────────────────

  const handleFinish = async () => {
    if (!canSubmit) return;

    setFormError(null);
    setMinorBlocked(false);
    setIsSubmitting(true);

    try {
      // CP-N3.4: consentimento respondido sem rede (ou que falhou na hora) vai
      // ANTES do PATCH — a recusa precisa valer antes de o perfil ser salvo.
      // Melhor esforço: se falhar de novo, a tela única antes da Home pergunta
      // quando houver rede (healthDataConsentRequired continua true).
      if (healthConsent && !healthConsent.sent) {
        try {
          const result = await postHealthDataConsent(healthConsent.status);
          await applyHealthDataConsentResult(result);
          useOnboardingStore.getState().setHealthConsent({ status: healthConsent.status, sent: true });
        } catch {
          // Segue para o PATCH.
        }
      }

      // Texto de marca/modelo só vai quando a posse é 'other' e há algo
      // digitado — nunca vai para analytics nem log, só para o perfil.
      const trimmedOtherBlenderModel = otherBlenderModel.trim();

      const payload: Record<string, unknown> = {
        blendiModel,
        blendiOwnership,
        ...(blendiOwnership === 'other' && trimmedOtherBlenderModel.length > 0 && {
          otherBlenderModel: trimmedOtherBlenderModel,
        }),
        dietaryPreferences,
        // CP-B6: pergunta opcional — só vai quando a pessoa marcou algo.
        ...(hasAllergies(allergies) && { allergies }),
        goal,
        unitSystem: unitSystem ?? 'metric',
        // CP-N3.4 (decisão 10, C5): a conclusão é gravada no servidor aqui.
        completingOnboarding: true,
        ...(planFollowing && { planFollowing }),
      };

      if (!consentDeclined) {
        payload['dailyProteinTarget'] = proteinNum;
        payload['dailyCalorieTarget'] = caloriesNum;
        payload['dailyCarbTarget'] = carbsNum;
      }

      if (weight  !== null) payload['weight']  = weight;
      if (height  !== null) payload['height']  = height;
      if (birthDate !== null) payload['birthDate'] = birthDate;
      if (biologicalSex !== null) payload['biologicalSex'] = biologicalSex;
      // Com Weight Loss, weightGoal já é 'lose' no store desde a escolha do
      // objetivo (setGoal) — vai mesmo quando a tela de corpo foi pulada.
      if (weightGoal !== null) payload['weightGoal'] = weightGoal;
      if (activityLevel !== null) payload['activityLevel'] = activityLevel;

      // CP-B.1 — sinal explícito de "perfil completo" (hasRealBodyProfile).
      // Enviado só quando os 5 campos acima vieram de verdade do onboarding
      // de corpo (não do link "Pular por agora", que deixa todos null) —
      // nunca incondicionalmente, já que este handleFinish é o mesmo ponto
      // de chegada dos dois caminhos (OnboardingBodyScreen.tsx:337-339).
      if (weight !== null && height !== null && birthDate !== null && biologicalSex !== null && weightGoal !== null) {
        payload['completingBodyOnboarding'] = true;
      }

      if (consentDeclined) {
        // Recusa: nenhum dado do corpo vai (o servidor também ignoraria).
        for (const field of ['weight', 'height', 'birthDate', 'biologicalSex', 'activityLevel', 'completingBodyOnboarding']) {
          delete payload[field];
        }
      }

      const response = await api.patch<{ success: true; data?: { user?: PatchedUserTargets } }>('/users/me', payload);

      // Metas que valem: as digitadas; na recusa, as padrão que o servidor gravou.
      const savedUser = consentDeclined ? response.data?.data?.user : undefined;
      const finalProtein = consentDeclined
        ? savedUser?.dailyProteinTarget ?? ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET
        : proteinNum;
      const finalCalories = consentDeclined
        ? savedUser?.dailyCalorieTarget ?? ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET
        : caloriesNum;
      const finalCarbs = consentDeclined
        ? savedUser?.dailyCarbTarget ??
          resolveDailyTargets({ dailyCalorieTarget: finalCalories, dailyProteinTarget: finalProtein }).carbs
        : carbsNum;

      // CP-N3.4: cache do aparelho + perfil em memória; o onboarding continua
      // aberto até o fim da tela "Montando seu plano".
      useAuthStore.getState().markOnboardingSavedOnServer({
        ...(planFollowing && { planFollowing }),
      });

      useAuthStore.getState().updateUserProfile({
        blendiModel,
        blendiOwnership,
        otherBlenderModel:
          blendiOwnership === 'other' && trimmedOtherBlenderModel.length > 0
            ? trimmedOtherBlenderModel
            : null,
        dietaryPreferences,
        ...(hasAllergies(allergies) && { allergies }),
        goal,
        dailyProteinTarget: finalProtein,
        dailyCalorieTarget: finalCalories,
        dailyCarbTarget: finalCarbs,
        unitSystem: unitSystem ?? 'metric',
      });

      // completeOnboarding() e resetOnboarding() saem daqui e vão para o fim
      // da tela "Montando seu plano". reset (e não navigate) tira esta tela e
      // as anteriores do histórico: não há para onde voltar. Os dados vão por
      // parâmetro porque o resetOnboarding() de lá limpa o store.
      navigation.reset({
        index: 0,
        routes: [{
          name: 'OnboardingBuildingPlan',
          params: {
            blendiModel,
            blendiOwnership,
            goal,
            dailyProteinTarget: finalProtein,
            dailyCalorieTarget: finalCalories,
            dailyCarbTarget: finalCarbs,
            dietaryPreferences,
            planFollowing,
          },
        }],
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as ApiErrorResponse | undefined;
        if (responseData?.code === TARGETS_ERROR_CODES.minorDeficitBlocked) {
          setMinorBlocked(true);
          return;
        }
        const translationKey = getApiErrorTranslationKey(responseData?.code);
        setFormError(translateKey(translationKey));
        return;
      }

      setFormError(translateKey('errors.network_internal_server_error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────────

  const field = (name: 'protein' | 'calories' | 'carbs') => ({
    ...fieldProps(name),
    keyboardType: 'number-pad' as const,
  });

  return (
    <OnboardingStepLayout
      step={onboardingStepOf('OnboardingMacros')}
      title={t('onboarding.macrosTitle')}
      subtitle={consentDeclined ? undefined : t('onboarding.macrosSubtitle')}
      testID="onboarding-macros-screen"
      footer={(
        <>
          {formError ? <InlineNotice tone="danger" strong accessibilityRole="alert" text={formError} testID="macros-form-error" /> : null}

          {minorBlocked ? (
            <>
              <InlineNotice tone="danger" strong accessibilityRole="alert" text={t('onboardingPlan.minorBlocked')} testID="macros-minor-blocked" />
              <View style={styles.centered}>
                <LinkButton
                  label={t('onboardingPlan.minorBlockedBack')}
                  onPress={() => {
                    setMinorBlocked(false);
                    navigation.navigate('OnboardingGoal');
                  }}
                  testID="macros-minor-blocked-back"
                />
              </View>
            </>
          ) : null}

          <PrimaryButton
            size="tall"
            label={t('onboarding.finishSetup')}
            disabled={!canSubmit}
            loading={isSubmitting}
            onPress={() => { void handleFinish(); }}
            testID="onboarding-macros-finish"
          />
        </>
      )}
    >
      {consentDeclined ? (
        <Text style={[styles.subtitle, { color: colors.text.secondary }]} testID="macros-consent-declined">
          {t('onboardingPlan.macrosDeclined')}
        </Text>
      ) : (
        <>
          <View style={styles.fields}>
            <TextField
              {...field('protein')}
              label={t('onboarding.proteinPlaceholder')}
              value={proteinText}
              onChangeText={(text) => {
                setProteinText(text);
                setFormError(null);
              }}
              error={proteinError}
              testID="onboarding-macros-protein"
            />
            <TextField
              {...field('calories')}
              label={t('onboarding.caloriesPlaceholder')}
              value={caloriesText}
              onChangeText={(text) => {
                setCaloriesText(text);
                setFormError(null);
              }}
              error={caloriesError}
              testID="onboarding-macros-calories"
            />
            <TextField
              {...field('carbs')}
              label={t('onboarding.carbTarget')}
              value={carbsText}
              onChangeText={(text) => {
                setCarbsText(text);
                setFormError(null);
              }}
              error={carbsError}
              testID="onboarding-macros-carbs"
            />
          </View>

          {/* Linha informativa com ranges recomendados — proteína/calorias
              variam por goal (goalConfig); carboidratos usa uma faixa fixa
              de recomendação própria (CARBS_RECOMMENDATION_MIN/MAX), já que
              não há um range por goal para esse macro. NÃO usar aqui a faixa
              de validação (CARBS_MIN/MAX): aceitar um valor não é recomendá-lo. */}
          <InlineNotice
            tone="info"
            testID="macros-recommendation"
            text={t('onboarding.macroRecommendation', {
              goal: goalLabel,
              proteinMin: goalConfig.proteinMin,
              proteinMax: goalConfig.proteinMax,
              caloriesMin: goalConfig.caloriesMin,
              caloriesMax: goalConfig.caloriesMax,
              carbsMin: CARBS_RECOMMENDATION_MIN,
              carbsMax: CARBS_RECOMMENDATION_MAX,
            })}
          />
        </>
      )}

      <NumericKeyboardAccessory nativeID={KEYBOARD_ACCESSORY_ID} {...accessoryProps} />
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: fontSizes.md * lineHeights.normal },
  centered: { alignItems: 'center' },
});
