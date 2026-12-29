// apps/mobile/src/screens/NutritionGoalsScreen.tsx
// CP-1.1.1b — tela "Minhas metas": proteína, carboidratos, calorias, hidratação
// e dieta. Aberta pela linha "Minhas metas" do Me (root stack, por cima das
// abas, com botão de voltar — mesmo esquema do CompleteProfile).
// CP-N3.4 — vira "Metas" (mesma rota 'NutritionGoals', a navegação não muda):
// em cima, DE ONDE vem a meta (3 modos — features/targets/), embaixo o que
// cada modo edita. Componentes e contas em apps/mobile/src/features/targets/.
//
// ── O que a tela faz ──────────────────────────────────────────────────────────
// • Modo (GET /users/me/targets; salvar = PUT /users/me/targets):
//   – "O BLENDi calcula" (app): os campos de sempre (proteína, carbo,
//     calorias — PATCH /users/me) + aviso do limite de 1%/semana quando o
//     servidor já limitou a perda (weeklyLossAboveLimit applied);
//   – "Seguir a minha dieta" (diet): sem dieta → atalho para Minha dieta; com
//     dieta → "Totais da nutricionista" × "Soma calculada" (os dois valores e
//     a diferença %), avisos de incompleta/teto, lista por tipo de dia no Pro
//     e cadeado no grátis (paywall 'pro_feature');
//   – "Definir manualmente" (manual): kcal, P, C, G (kcal calculado se vazio,
//     aviso de mismatch).
//   Piso (decisão 2): aviso âmbar com "consulte um profissional"; ao salvar
//   abaixo do piso, confirmação com o valor do piso (modo app: aqui mesmo,
//   antes do PATCH, e depois dele um PUT { mode: 'app', confirmFloor: true }
//   para o servidor guardar a confirmação; diet/manual: 409 do PUT) e
//   reenvio com confirmFloor. Fuso sincronizado antes do PATCH e do PUT (A9).
//   400 menor de idade, 409 dieta indisponível e 403 consentimento recusado
//   viram explicação simples. Consentimento recusado (personalizationAllowed
//   false) → só o modo app, com explicação. Sem internet → não troca o modo.
//   Texto fixo: "vale a partir de hoje; os dias passados não mudam".
// • Quatro campos numéricos validados com os limites de @blendi/shared (nada de
//   número fixo aqui — ver GOAL_LIMITS em nutritionGoals.utils.ts), com erro
//   inline por campo só depois que a pessoa digitou algo. Fora do modo app só a
//   hidratação aparece (as outras metas vêm da dieta ou do modo manual).
// • Hidratação na unidade do usuário (useUnits, como a Home): ml inteiro no
//   métrico; fl oz com uma casa decimal no imperial, com faixa derivada da
//   faixa em ml do shared. O PATCH sempre leva ml inteiro, e "mudou?" é
//   decidido na unidade exibida (abrir e salvar não troca 2500 ml por 2499).
// • Dieta em múltipla escolha, com os mesmos cards/textos/alerta de alergia do
//   onboarding (DietaryPreferencesPicker).
// • "Salvar" envia no PATCH /users/me SÓ o que mudou e, se o modo/base/metas
//   manuais mudaram, o PUT /users/me/targets (depois do PATCH). Em sucesso
//   invalida tudo que lê a meta (invalidateAfterGoalChange), mostra o toast e
//   volta ao Me — a menos que o backend devolva avisos de meta
//   (data.user.warnings): nesse caso a pessoa fica na tela e cada aviso
//   aparece junto do campo.
// • Sair com alteração não salva pede confirmação (beforeRemove).
// • Proteções contra corrida (achados do pentest, ver
//   docs/fixes/cp-1.1.1b-testes-pentest.md): duplo toque em "Salvar" envia um só
//   PATCH (isSavingRef); durante o envio os campos ficam bloqueados; se a pessoa sair
//   da tela com o envio em voo, o resultado ainda sincroniza o app mas não dá goBack;
//   uma resposta 2xx fora do formato conta como salva, sem "erro de rede" falso.
//
// ── Teclado e responsividade ──────────────────────────────────────────────────
// Segue o padrão do AuthScreenLayout/OnboardingLayout (KeyboardAvoidingView
// 'padding' no iOS e 'height' no Android + ScrollView com
// keyboardShouldPersistTaps="handled" + insets de área segura), mais:
// • rolagem explícita até o campo em foco (nos 4, inclusive o último) — não
//   depende de o sistema rolar sozinho, que difere entre iOS e Android;
// • "Salvar" FIXO no rodapé, fora do ScrollView: a tela é longa (4 campos + 4
//   cards de dieta), então o botão no fim do conteúdo exigiria rolar tudo com o
//   teclado aberto. Fora do scroll ele sobe junto com o teclado nas duas
//   plataformas e o toque nele nunca é engolido pelo ScrollView;
// • teclado numérico: o do iOS não tem tecla de retorno, então uma barra
//   "Próximo/Concluir" (NumericKeyboardAccessory, componente compartilhado)
//   faz esse papel; no Android a ação do próprio teclado (returnKeyType) faz.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios from 'axios';

import {
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  DIET_DEFAULT_DAY_TYPE_ID,
  DEFAULT_DIET_TARGETS_BASIS,
  fontSizes,
  fonts,
  fontWeights,
  layoutFractions,
  lineHeights,
  sizes,
  spacing,
  surface,
  type DietaryPreference,
  type DietTargetsBasis,
  type PutTargetsInput,
  type TargetMode,
} from '@blendi/shared';

import { api } from '../config/api';
import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { AppIcon, GoalTile, GoalTileInput, PrimaryButton, ScreenTitle, SurfaceCard } from '../components/surface';
import { DietaryPreferencesPicker } from '../components/ui/DietaryPreferencesPicker';
import { NumericKeyboardAccessory, keyboardAccessoryId } from '../components/ui/NumericKeyboardAccessory';
import { useIsOnline } from '../features/diet/hooks/useRequireOnline';
import { DietTargetsPanel } from '../features/targets/components/DietTargetsPanel';
import { ManualTargetsPanel } from '../features/targets/components/ManualTargetsPanel';
import { TargetModeSelector } from '../features/targets/components/TargetModeSelector';
import { TargetWarningBox } from '../features/targets/components/TargetWarningBox';
import { useSaveTargets } from '../features/targets/hooks/useSaveTargets';
import { useTargetsState } from '../features/targets/hooks/useTargetsState';
import {
  EMPTY_MANUAL_TARGETS_TEXTS,
  MANUAL_TARGET_KEYS,
  manualTargetsChanged,
  manualTargetsToTexts,
  readManualTargetsForm,
  type ManualTargetKey,
  type ManualTargetsTexts,
} from '../features/targets/model/manualTargetsForm';
import { targetsSaveErrorKey } from '../features/targets/model/targetsSaveError';
import {
  availableTargetModes,
  belowFloorKcal,
  dietPreviewFor,
  hasMinorDeficitWarning,
  todayDietDayType,
  isTypedBelowFloor,
  weeklyLossWarning,
} from '../features/targets/model/targetsView';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { WithInfo } from '../components/ui/InfoButton';
import { InfoTopicButton } from '../components/ui/infoTopics';
import { useFormatNumbers } from '../hooks/useFormatNumbers';
import { useUnits } from '../hooks/useUnits';
import type { TranslationKey } from '../locales/i18n';
import type { RootStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/auth.store';
import { invalidateAfterGoalChange } from '../utils/diaryInvalidation.utils';
import { getAxiosErrorTranslationKey } from '../utils/error.utils';
import { syncTimezoneIfNeeded } from '../services/timezone.service';
import {
  GOAL_FIELDS,
  areGoalDraftsValid,
  buildGoalsPatch,
  formatGoalDisplayValue,
  formatGoalLimit,
  getGoalDisplayLimits,
  hasUnsavedGoalChanges,
  isGoalFieldInFlOz,
  isGoalTextValid,
  parseGoalDraftText,
  parsePatchResponseWarnings,
  toggleDietPreference,
  type GoalField,
  type GoalWarnings,
  type GoalsPatch,
  type GoalsTextDraft,
  type GoalsValues,
} from '../utils/nutritionGoals.utils';
import { showToast } from '../utils/toast.utils';

// ─── Tipos ────────────────────────────────────────────────────────────────────

type NutritionGoalsScreenProps = NativeStackScreenProps<RootStackParamList, 'NutritionGoals'>;

interface GoalsProfile {
  dailyProteinTarget?: number;
  dailyCarbTarget?: number;
  dailyCalorieTarget?: number;
  dailyHydrationTarget?: number;
  dietaryPreferences?: DietaryPreference[];
}

interface GoalsProfileResponse {
  success: true;
  data: { user: GoalsProfile };
}

// ─── Constantes ───────────────────────────────────────────────────────────────

const GOAL_FIELD_LABELS: Readonly<Record<GoalField, TranslationKey>> = {
  dailyProteinTarget: 'onboarding.proteinPlaceholder',
  dailyCarbTarget: 'onboarding.carbTarget',
  dailyCalorieTarget: 'onboarding.caloriesPlaceholder',
  dailyHydrationTarget: 'nutritionGoals.hydrationLabel',
};

/** CP-R1 (ajuste 2) — rótulo curto do quadro (o rótulo falado continua GOAL_FIELD_LABELS). */
const GOAL_TILE_LABELS: Readonly<Record<GoalField, TranslationKey>> = {
  dailyProteinTarget: 'targets.today.protein',
  dailyCarbTarget: 'targets.today.carbs',
  dailyCalorieTarget: 'targets.today.calories',
  dailyHydrationTarget: 'targets.today.water',
};

/** Quadros só leitura (dieta e manual): kcal, P, C e G da meta de hoje. */
const TODAY_TILES = [
  { key: 'calories', label: 'targets.today.calories' },
  { key: 'protein', label: 'targets.today.protein' },
  { key: 'carbs', label: 'targets.today.carbs' },
  { key: 'fat', label: 'targets.today.fat' },
] as const satisfies ReadonlyArray<{ key: 'calories' | 'protein' | 'carbs' | 'fat'; label: TranslationKey }>;

// Rótulo da hidratação no imperial (fl oz); no métrico vale o de GOAL_FIELD_LABELS (ml).
const HYDRATION_LABEL_IMPERIAL: TranslationKey = 'nutritionGoals.hydrationLabelImperial';

// Mesmo padrão do Me e o default do backend (CP-N1.3: a constante do shared): só vale se nem o
// perfil nem o usuário local trouxerem a meta de hidratação (campo opcional).
const FALLBACK_HYDRATION_TARGET_ML = DEFAULT_DAILY_HYDRATION_TARGET_ML;

/** CP-N3.4 — fora do modo app só a água é editada aqui (as outras metas vêm do modo). */
const NON_APP_GOAL_FIELDS: readonly GoalField[] = ['dailyHydrationTarget'];

const KEYBOARD_ACCESSORY_ID = 'nutritionGoalsKeyboardAccessory';
const MANUAL_KEYBOARD_ACCESSORY_ID = 'targetsManualKeyboardAccessory';
const FOCUS_SCROLL_MARGIN = spacing['3xl'];
const SCREEN_HORIZONTAL_PADDING = surface.screen.paddingX;

async function fetchGoalsProfile(): Promise<GoalsProfileResponse> {
  const response = await api.get<GoalsProfileResponse>('/users/me');
  return response.data;
}

/** Só os campos que o modo mostra (o resto do rascunho não vai no PATCH). */
function pickDraft(draft: GoalsTextDraft, fields: readonly GoalField[]): GoalsTextDraft {
  const picked: GoalsTextDraft = {};
  for (const field of fields) {
    if (draft[field] !== undefined) picked[field] = draft[field];
  }
  return picked;
}

// ─── Tela ─────────────────────────────────────────────────────────────────────

export function NutritionGoalsScreen({ navigation }: NutritionGoalsScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t, locale } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  // Mesma fonte da unidade que a Home usa; sem unidade conhecida, métrico (ml).
  const { unitSystem, volumeUnit } = useUnits();
  const queryClient = useQueryClient();
  const authUser = useAuthStore((state) => state.user);
  const updateUserProfile = useAuthStore((state) => state.updateUserProfile);
  const isOnline = useIsOnline();
  const saveTargets = useSaveTargets();

  // ── Valores salvos (baseline) ──────────────────────────────────────────────

  const { data: profileResponse } = useQuery<GoalsProfileResponse>({
    queryKey: QUERY_KEYS.userProfile,
    queryFn: fetchGoalsProfile,
    staleTime: CACHE_CONFIG.USER_PROFILE_TTL,
  });
  const profile = profileResponse?.data.user;

  // CP-N3.4 — o modo da meta e as prévias (só com rede; sem ele, fica o app).
  const targetsQuery = useTargetsState();
  const targetsState = targetsQuery.data ?? null;

  // O que acabou de ser salvo nesta tela. Vale até o perfil refeito chegar,
  // para a tela não voltar ao valor antigo nem tratar o salvo como alteração.
  const [savedValues, setSavedValues] = useState<Partial<GoalsValues>>({});

  const baseline = useMemo((): GoalsValues | null => {
    const protein = savedValues.dailyProteinTarget ?? profile?.dailyProteinTarget ?? authUser?.dailyProteinTarget;
    const carb = savedValues.dailyCarbTarget ?? profile?.dailyCarbTarget ?? authUser?.dailyCarbTarget;
    const calorie = savedValues.dailyCalorieTarget ?? profile?.dailyCalorieTarget ?? authUser?.dailyCalorieTarget;

    if (protein === undefined || carb === undefined || calorie === undefined) {
      return null;
    }

    return {
      dailyProteinTarget: protein,
      dailyCarbTarget: carb,
      dailyCalorieTarget: calorie,
      dailyHydrationTarget:
        savedValues.dailyHydrationTarget ??
        profile?.dailyHydrationTarget ??
        authUser?.dailyHydrationTarget ??
        FALLBACK_HYDRATION_TARGET_ML,
      dietaryPreferences:
        savedValues.dietaryPreferences ?? profile?.dietaryPreferences ?? authUser?.dietaryPreferences ?? [],
    };
  }, [savedValues, profile, authUser]);

  // ── Edição ─────────────────────────────────────────────────────────────────

  const [textDraft, setTextDraft] = useState<GoalsTextDraft>({});
  const [dietDraft, setDietDraft] = useState<DietaryPreference[] | null>(null);
  const [warnings, setWarnings] = useState<GoalWarnings>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // O estado `isSaving` só chega ao próximo render; o ref barra o segundo toque
  // que cai antes disso (duplo toque) e é lido depois dos `await`.
  const isSavingRef = useRef(false);
  const isMountedRef = useRef(true);

  // CP-N3.4 — rascunho do modo (null = o que está salvo).
  const [modeDraft, setModeDraft] = useState<TargetMode | null>(null);
  const [basisDraft, setBasisDraft] = useState<DietTargetsBasis | null>(null);
  const [manualTexts, setManualTexts] = useState<ManualTargetsTexts | null>(null);
  const [manualTouched, setManualTouched] = useState<ReadonlySet<ManualTargetKey>>(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // ── Modo da meta (CP-N3.4) ─────────────────────────────────────────────────

  const availableModes = availableTargetModes(targetsState);
  const savedMode: TargetMode = targetsState?.mode ?? 'app';
  const selectedModeCandidate = modeDraft ?? savedMode;
  const selectedMode: TargetMode = availableModes.includes(selectedModeCandidate) ? selectedModeCandidate : 'app';
  const savedBasis = targetsState?.basis ?? DEFAULT_DIET_TARGETS_BASIS;
  const selectedBasis = basisDraft ?? savedBasis;
  const savedManualTexts = useMemo(
    () => (targetsState ? manualTargetsToTexts(targetsState.manual, String) : EMPTY_MANUAL_TARGETS_TEXTS),
    [targetsState],
  );
  const currentManualTexts = manualTexts ?? savedManualTexts;
  // A API completa a proteína ausente com a do BLENDi (prévia dos derivados).
  const fallbackProtein = targetsState?.previews.app.targets.protein ?? baseline?.dailyProteinTarget ?? 0;
  const manualResult = readManualTargetsForm(currentManualTexts, fallbackProtein);
  const floorKcal = targetsState?.today.floorKcal ?? null;

  const targetsInput = useMemo((): PutTargetsInput | null => {
    if (!targetsState) return null;
    const modeChanged = selectedMode !== targetsState.mode;
    if (selectedMode === 'app') return modeChanged ? { mode: 'app' } : null;
    if (selectedMode === 'diet') {
      return modeChanged || selectedBasis !== targetsState.basis ? { mode: 'diet', basis: selectedBasis } : null;
    }
    const manualChanged = manualTexts !== null && manualTargetsChanged(manualTexts, savedManualTexts);
    if (!modeChanged && !manualChanged) return null;
    return manualResult.kind === 'ok' ? { mode: 'manual', manual: manualResult.input } : null;
  }, [targetsState, selectedMode, selectedBasis, manualTexts, savedManualTexts, manualResult]);
  // Mudou o modo/base/manual mas o manual está inválido: não salva.
  const targetsDirty =
    targetsState !== null &&
    (selectedMode !== targetsState.mode ||
      (selectedMode === 'diet' && selectedBasis !== targetsState.basis) ||
      (selectedMode === 'manual' && manualTexts !== null && manualTargetsChanged(manualTexts, savedManualTexts)));
  const targetsBlocked = targetsDirty && targetsInput === null;

  const visibleGoalFields = selectedMode === 'app' ? GOAL_FIELDS : NON_APP_GOAL_FIELDS;
  const effectiveTextDraft = useMemo(() => pickDraft(textDraft, visibleGoalFields), [textDraft, visibleGoalFields]);

  const patch = useMemo(
    () => (baseline ? buildGoalsPatch(baseline, effectiveTextDraft, dietDraft, unitSystem) : {}),
    [baseline, effectiveTextDraft, dietDraft, unitSystem],
  );
  const hasUnsavedChanges =
    (baseline ? hasUnsavedGoalChanges(baseline, effectiveTextDraft, dietDraft, unitSystem) : false) || targetsDirty;
  const canSave =
    !isSaving &&
    baseline !== null &&
    (Object.keys(patch).length > 0 || targetsInput !== null) &&
    !targetsBlocked &&
    areGoalDraftsValid(effectiveTextDraft, unitSystem, baseline);
  const canChangeMode = isOnline && targetsState !== null && !isSaving;

  // ── Teclado e rolagem ──────────────────────────────────────────────────────

  const scrollRef = useRef<ScrollView>(null);
  const inputRefs = useRef<Partial<Record<GoalField, TextInput | null>>>({});
  const manualInputRefs = useRef<Partial<Record<ManualTargetKey, TextInput | null>>>({});
  const fieldsTopRef = useRef(0);
  // CP-R1: os campos ficam dentro do cartão "Metas de hoje"; a rolagem soma a posição dele.
  const fieldsCardTopRef = useRef(0);
  const manualTopRef = useRef(0);
  const fieldOffsetsRef = useRef<Partial<Record<GoalField, number>>>({});
  const focusedFieldRef = useRef<GoalField | null>(null);
  const [focusedField, setFocusedField] = useState<GoalField | null>(null);
  const [focusedManual, setFocusedManual] = useState<ManualTargetKey | null>(null);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  const scrollToField = useCallback((field: GoalField) => {
    const offset = fieldsCardTopRef.current + fieldsTopRef.current + (fieldOffsetsRef.current[field] ?? 0);
    scrollRef.current?.scrollTo({ y: Math.max(0, offset - FOCUS_SCROLL_MARGIN), animated: true });
  }, []);

  useEffect(() => {
    const isIos = Platform.OS === 'ios';
    const subscriptions = [
      Keyboard.addListener(isIos ? 'keyboardWillShow' : 'keyboardDidShow', () => {
        setIsKeyboardVisible(true);
      }),
      Keyboard.addListener(isIos ? 'keyboardWillHide' : 'keyboardDidHide', () => {
        setIsKeyboardVisible(false);
      }),
      // Com o teclado já aberto a área rolável encolheu: reforça a rolagem para
      // o campo em foco (cobre o último campo em telas altas, onde o primeiro
      // scrollTo ainda ocorre contra a área antiga e pode ser limitado).
      Keyboard.addListener('keyboardDidShow', () => {
        if (focusedFieldRef.current) {
          scrollToField(focusedFieldRef.current);
        }
      }),
    ];

    return () => {
      subscriptions.forEach((subscription) => { subscription.remove(); });
    };
  }, [scrollToField]);

  const handleFieldFocus = (field: GoalField) => {
    focusedFieldRef.current = field;
    setFocusedField(field);
    setFocusedManual(null);
    scrollToField(field);
  };

  const handleFieldBlur = (field: GoalField) => {
    if (focusedFieldRef.current === field) {
      focusedFieldRef.current = null;
      setFocusedField(null);
    }
  };

  // "Próximo" leva ao campo seguinte; no último, "Concluir" fecha o teclado.
  const advanceFromField = (field: GoalField) => {
    const nextField = visibleGoalFields[visibleGoalFields.indexOf(field) + 1];
    if (nextField) {
      inputRefs.current[nextField]?.focus();
      return;
    }
    Keyboard.dismiss();
  };

  const isLastFieldFocused = focusedField === visibleGoalFields[visibleGoalFields.length - 1];

  const advanceFromManual = (key: ManualTargetKey) => {
    const next = MANUAL_TARGET_KEYS[MANUAL_TARGET_KEYS.indexOf(key) + 1];
    if (next) {
      manualInputRefs.current[next]?.focus();
      return;
    }
    Keyboard.dismiss();
  };

  // ── Sair com alteração não salva ───────────────────────────────────────────

  const hasUnsavedChangesRef = useRef(false);
  const allowLeaveRef = useRef(false);

  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (!hasUnsavedChangesRef.current || allowLeaveRef.current) {
        return;
      }

      event.preventDefault();
      Alert.alert(t('nutritionGoals.discard.title'), t('nutritionGoals.discard.message'), [
        { text: t('nutritionGoals.discard.keepEditing'), style: 'cancel' },
        {
          text: t('nutritionGoals.discard.confirm'),
          style: 'destructive',
          onPress: () => {
            allowLeaveRef.current = true;
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
  }, [navigation, t]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleChangeText = (field: GoalField, text: string) => {
    setTextDraft((previous) => ({ ...previous, [field]: text }));
    // O aviso é sobre o valor que foi salvo; editar o campo o descarta.
    setWarnings((previous) => {
      if (!previous[field]) {
        return previous;
      }
      const next = { ...previous };
      delete next[field];
      return next;
    });
    setFormError(null);
  };

  const handleToggleDiet = (preference: DietaryPreference) => {
    if (!baseline || isSavingRef.current) {
      return;
    }
    setDietDraft((previous) => toggleDietPreference(previous ?? baseline.dietaryPreferences, preference));
    setFormError(null);
  };

  const handleSelectMode = (mode: TargetMode) => {
    if (!canChangeMode) return;
    setModeDraft(mode);
    setFormError(null);
  };

  const handleSelectBasis = (basis: DietTargetsBasis) => {
    if (!canChangeMode) return;
    setBasisDraft(basis);
    setFormError(null);
  };

  const handleManualChange = (key: ManualTargetKey, text: string) => {
    setManualTexts((previous) => ({ ...(previous ?? savedManualTexts), [key]: text }));
    setManualTouched((previous) => (previous.has(key) ? previous : new Set([...previous, key])));
    setFormError(null);
  };

  // Atalho "Cadastrar minha dieta" / "Abrir Minha dieta": a pilha do Diário.
  const openDietPlan = () => {
    navigation.navigate('AppFlow', { screen: 'Track', params: { screen: 'DietPlan', initial: false } });
  };

  // Cadeado dos tipos de dia (grátis). A tela é da pilha raiz: navega direto.
  const openProPaywall = () => {
    navigation.navigate('Upgrade', { trigger: 'pro_feature' });
  };

  /** Campos do PATCH que deram certo: o salvo vira o novo baseline. */
  const applyPatchSuccess = (sentPatch: GoalsPatch, incomingWarnings: GoalWarnings) => {
    setSavedValues((previous) => ({ ...previous, ...sentPatch }));
    setTextDraft({});
    setDietDraft(null);
    // Campos enviados agora têm o aviso (ou a ausência dele) desta resposta;
    // os demais não foram reavaliados e seguem como estavam.
    setWarnings((previous) => {
      const next = { ...previous };
      for (const field of GOAL_FIELDS) {
        if (sentPatch[field] !== undefined) {
          delete next[field];
        }
      }
      return { ...next, ...incomingWarnings };
    });
  };

  // O Alert chama a versão MAIS NOVA do salvar (depois do PATCH, o rascunho
  // já foi limpo: o reenvio só repete o PUT, com confirmFloor).
  const runSaveRef = useRef<(options: { confirmFloor: boolean }) => Promise<void>>(() => Promise.resolve());

  const askFloorConfirmation = (floor: number | null) => {
    Alert.alert(
      t('targets.floorConfirm.title'),
      t('targets.floorConfirm.message', { floor: formatCount(floor ?? floorKcal ?? 0) }),
      [
        { text: t('targets.floorConfirm.review'), style: 'cancel' },
        {
          text: t('targets.floorConfirm.keep'),
          onPress: () => {
            void runSaveRef.current({ confirmFloor: true });
          },
        },
      ],
    );
  };

  const runSave = async ({ confirmFloor }: { confirmFloor: boolean }) => {
    if (isSavingRef.current) {
      return;
    }
    const sentPatch = patch;
    const hasPatch = Object.keys(sentPatch).length > 0;
    // CP-N3.4 (decisão 2): no modo app a meta abaixo do piso vai pelo PATCH e
    // a confirmação é pedida aqui no aparelho (handleSave). Para o servidor
    // também saber que a pessoa confirmou (floorConfirmedAt/For — sem isso o
    // aviso e a confirmação voltariam), depois do PATCH vai um PUT
    // { mode: 'app', confirmFloor: true }. Melhor esforço: o PATCH já salvou.
    const floorConfirmOnly =
      targetsInput === null && confirmFloor && selectedMode === 'app' && sentPatch.dailyCalorieTarget !== undefined;
    const sentTargets: PutTargetsInput | null = targetsInput
      ? (confirmFloor ? { ...targetsInput, confirmFloor: true } : targetsInput)
      : floorConfirmOnly
        ? { mode: 'app', confirmFloor: true }
        : null;
    if (!hasPatch && !sentTargets) {
      return;
    }

    isSavingRef.current = true;
    Keyboard.dismiss();
    setFormError(null);
    setIsSaving(true);

    let incomingWarnings: GoalWarnings = {};
    try {
      if (hasPatch) {
        // A9: "hoje" no servidor é o dia do fuso da conta — quem viajou sem
        // abrir o app gravaria a meta no dia errado. Falha não impede salvar
        // (o servidor usa o fuso que já tem); o PUT abaixo faz o mesmo.
        try {
          await syncTimezoneIfNeeded();
        } catch {
          // Segue com o fuso que o servidor já tem.
        }
        try {
          const response = await api.patch<unknown>('/users/me', sentPatch);
          incomingWarnings = parsePatchResponseWarnings(response.data);
        } catch (error) {
          if (isMountedRef.current) {
            const translationKey = axios.isAxiosError(error)
              ? getAxiosErrorTranslationKey(error)
              : 'errors.network_internal_server_error';
            setFormError(t(translationKey));
          }
          return;
        }

        // WeeklyReport e History leem as metas direto do usuário local (Zustand),
        // sem passar pela query — o Me fazia o mesmo ao salvar uma meta.
        updateUserProfile(sentPatch);

        // A meta que a Home e o Diário mostram vem de /nutrition/day. Com PUT
        // em seguida, quem invalida é ele (uma vez só, depois de tudo). Sem
        // esperar as releituras: as chaves já ficam velhas na hora da chamada
        // (inclusive ['targets'], que esta tela observa e relê).
        if (!sentTargets) {
          void invalidateAfterGoalChange(queryClient);
        }

        if (isMountedRef.current) {
          applyPatchSuccess(sentPatch, incomingWarnings);
        }
      }

      if (sentTargets && floorConfirmOnly) {
        // Só a confirmação do piso: falhou (sem rede, toque duplo…) → a meta
        // já está salva; só falta a invalidação que o PUT faria.
        const outcome = await saveTargets(sentTargets);
        if (outcome.status !== 'saved') {
          void invalidateAfterGoalChange(queryClient);
        }
      } else if (sentTargets) {
        const outcome = await saveTargets(sentTargets);
        if (outcome.status === 'busy') {
          return;
        }
        if (outcome.status === 'error') {
          if (!isMountedRef.current) {
            return;
          }
          if (outcome.error.kind === 'floorConfirmation') {
            askFloorConfirmation(outcome.error.floorKcal);
          } else {
            setFormError(t(targetsSaveErrorKey(outcome.error)));
          }
          return;
        }
        if (isMountedRef.current) {
          setModeDraft(null);
          setBasisDraft(null);
          setManualTexts(null);
          setManualTouched(new Set());
        }
      }

      showToast(t('nutritionGoals.saved'));

      // A pessoa pode ter saído da tela (descartando) com o envio em voo: o
      // servidor salvou e o resto do app já foi avisado acima, mas não há mais
      // tela para atualizar nem para fechar (um goBack aqui desempilharia outra).
      if (!isMountedRef.current) {
        return;
      }

      if (Object.keys(incomingWarnings).length === 0) {
        allowLeaveRef.current = true;
        navigation.goBack();
      }
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };
  runSaveRef.current = runSave;

  const handleSave = () => {
    if (!canSave || isSavingRef.current) {
      return;
    }
    // Modo app: a meta digitada vai pelo PATCH (sem 409 do servidor) — a
    // confirmação do piso é feita aqui, com o piso que o servidor informou.
    const typedCalories = patch.dailyCalorieTarget;
    if (selectedMode === 'app' && isTypedBelowFloor(typedCalories, floorKcal)) {
      askFloorConfirmation(floorKcal);
      return;
    }
    void runSave({ confirmFloor: false });
  };

  // ── Estilos ────────────────────────────────────────────────────────────────

  const styles = StyleSheet.create({
    flex: {
      flex: 1,
    },
    root: {
      flex: 1,
      backgroundColor: colors.background.primary,
    },
    scrollContent: {
      paddingHorizontal: SCREEN_HORIZONTAL_PADDING,
      paddingBottom: surface.screen.bottomGap,
      gap: surface.screen.gap,
    },
    subtitle: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      lineHeight: fontSizes.md * lineHeights.normal,
    },
    modeSection: {
      gap: spacing.md,
    },
    fields: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.md,
    },
    fieldGroup: {
      flexBasis: layoutFractions.halfColumn,
      flexGrow: 1,
      gap: spacing.md,
    },
    todayCard: {
      gap: spacing.md,
    },
    todayHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    todayTitle: {
      flexShrink: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontWeight: fontWeights.bold,
      fontSize: surface.type.body,
    },
    todayHint: {
      color: colors.surface.textMuted,
      fontFamily: fonts.body,
      fontSize: surface.type.caption,
    },
    todayTile: {
      flexBasis: layoutFractions.halfColumn,
      flexGrow: 1,
    },
    notice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingHorizontal: spacing.xs,
    },
    noticeText: {
      flex: 1,
      color: colors.surface.textMuted,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      lineHeight: fontSizes.xs * lineHeights.normal,
    },
    retry: {
      minHeight: sizes.touchTarget,
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    retryText: {
      color: colors.surface.accentText,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    dietSection: {
      gap: spacing.md,
      marginTop: spacing.md,
    },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontWeight: fontWeights.bold,
      fontSize: fontSizes.lg,
    },
    footer: {
      paddingHorizontal: SCREEN_HORIZONTAL_PADDING,
      paddingTop: spacing.lg,
      gap: spacing.md,
      borderTopWidth: sizes.hairline,
      borderTopColor: colors.surface.divider,
      backgroundColor: colors.background.primary,
    },
    errorText: {
      color: colors.feedback.error,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
      textAlign: 'center',
    },
  });

  // Sem nenhum dado de meta (nem perfil nem usuário local) não há o que editar.
  if (!baseline) {
    return <View style={styles.root} />;
  }

  const currentDiet = dietDraft ?? baseline.dietaryPreferences;

  // ── Avisos do modo escolhido ───────────────────────────────────────────────

  const modeWarnings: Array<{ key: string; message: string }> = [];
  if (targetsState) {
    if (selectedMode === 'app') {
      const typedText = effectiveTextDraft.dailyCalorieTarget;
      const typed = typedText !== undefined ? parseGoalDraftText('dailyCalorieTarget', typedText, unitSystem) : null;
      const calories = typed ?? baseline.dailyCalorieTarget;
      if (isTypedBelowFloor(calories, floorKcal)) {
        modeWarnings.push({ key: 'floor', message: t('targets.belowFloor', { floor: formatCount(floorKcal ?? 0) }) });
      }
      const weekly = weeklyLossWarning(targetsState.previews.app.warnings);
      if (weekly?.applied) {
        modeWarnings.push({ key: 'weekly', message: t('targets.weeklyLossApplied', { percent: formatCount(weekly.maxWeeklyLossPercent) }) });
      }
    } else if (selectedMode === 'manual') {
      const calories = manualResult.kind === 'ok' ? manualResult.completed?.calories : null;
      if (isTypedBelowFloor(calories, floorKcal)) {
        modeWarnings.push({ key: 'floor', message: t('targets.belowFloor', { floor: formatCount(floorKcal ?? 0) }) });
      }
      const weekly = manualTexts === null && targetsState.previews.manual ? weeklyLossWarning(targetsState.previews.manual.warnings) : null;
      if (weekly) {
        modeWarnings.push({ key: 'weekly', message: t('targets.weeklyLossWarning', { percent: formatCount(weekly.maxWeeklyLossPercent) }) });
      }
    } else if (targetsState.previews.diet) {
      const preview = dietPreviewFor(targetsState.previews.diet, selectedBasis);
      const previewWarnings = preview?.warnings ?? [];
      const floor = belowFloorKcal(previewWarnings);
      if (floor !== null) {
        modeWarnings.push({ key: 'floor', message: t('targets.belowFloor', { floor: formatCount(floor) }) });
      }
      const weekly = weeklyLossWarning(previewWarnings);
      if (weekly) {
        modeWarnings.push({ key: 'weekly', message: t('targets.weeklyLossWarning', { percent: formatCount(weekly.maxWeeklyLossPercent) }) });
      }
      if (hasMinorDeficitWarning(previewWarnings)) {
        modeWarnings.push({ key: 'minor', message: t('targets.minorDeficit') });
      }
    }
  }

  const renderModeSection = () => {
    if (!targetsState) {
      if (targetsQuery.isError) {
        return (
          <View style={styles.modeSection} testID="targets-mode-error">
            <TargetWarningBox tone="info" message={t(isOnline ? 'targets.loadError' : 'targets.offlineMode')} />
            {isOnline ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => { void targetsQuery.refetch(); }}
                style={styles.retry}
                testID="targets-mode-retry"
              >
                <Text style={styles.retryText}>{t('common.actions.retry')}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      }
      return (
        <Text style={styles.noticeText} testID="targets-mode-loading">
          {t('targets.loading')}
        </Text>
      );
    }

    return (
      <View style={styles.modeSection} testID="targets-mode-section">
        <WithInfo info={<InfoTopicButton name="calorieFloor" />}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {t('targets.modeTitle')}
          </Text>
        </WithInfo>
        {!targetsState.personalizationAllowed ? (
          <TargetWarningBox message={t('targets.consentDeclined')} testID="targets-consent-declined" />
        ) : null}
        <TargetModeSelector
          disabled={!canChangeMode}
          modes={availableModes}
          onSelect={handleSelectMode}
          selected={selectedMode}
        />
        {!isOnline ? <TargetWarningBox tone="info" message={t('targets.offlineMode')} testID="targets-offline" /> : null}
        <TargetWarningBox tone="info" message={t('targets.fromToday')} testID="targets-from-today" />
      </View>
    );
  };

  // ── Metas de hoje (CP-R1, ajuste 2) ────────────────────────────────────────

  const goalTileUnit = (field: GoalField) =>
    field === 'dailyHydrationTarget'
      ? volumeUnit
      : field === 'dailyCalorieTarget'
        ? t('common.units.kilocalories')
        : t('common.units.grams');
  const goalTileColor = (field: GoalField) =>
    field === 'dailyProteinTarget'
      ? colors.dataviz.protein
      : field === 'dailyCarbTarget'
        ? colors.dataviz.carbs
        : field === 'dailyHydrationTarget'
          ? colors.dataviz.water
          : colors.text.primary;
  const todayTileColor = (key: (typeof TODAY_TILES)[number]['key']) =>
    key === 'calories' ? colors.text.primary : colors.dataviz[key];

  /** A meta de hoje dos modos sem campo (dados que a tela já tem: prévias do GET /users/me/targets). */
  const readOnlyToday = (() => {
    if (!targetsState || selectedMode === 'app') return null;
    if (selectedMode === 'diet') {
      const diet = targetsState.previews.diet;
      if (!diet) return null;
      const dayType = todayDietDayType(diet);
      return {
        values: dietPreviewFor(diet, selectedBasis)?.targets ?? null,
        dayTypeName: dayType && dayType.dayTypeId !== DIET_DEFAULT_DAY_TYPE_ID ? dayType.name : null,
      };
    }
    const typed = manualResult.kind === 'ok' ? manualResult.completed : null;
    return { values: typed ?? targetsState.previews.manual?.targets ?? null, dayTypeName: null };
  })();

  const renderTodayHeader = (dayTypeName: string | null) => (
    <View style={styles.todayHeader}>
      <Text accessibilityRole="header" style={styles.todayTitle}>
        {dayTypeName ? t('targets.today.titleDayType', { dayType: dayTypeName }) : t('targets.today.title')}
      </Text>
      <Text style={styles.todayHint}>{t('targets.today.fromToday')}</Text>
    </View>
  );

  const renderReadOnlyToday = () => {
    if (!readOnlyToday) return null;
    const { values, dayTypeName } = readOnlyToday;
    return (
      <SurfaceCard style={styles.todayCard} testID="targets-today">
        {renderTodayHeader(dayTypeName)}
        <View style={styles.fields}>
          {TODAY_TILES.map(({ key, label }) => {
            const unit = key === 'calories' ? t('common.units.kilocalories') : t('common.units.grams');
            const value = values ? formatCount(values[key]) : t('targets.diet.noValue');
            return (
              <View key={key} style={styles.todayTile}>
                <GoalTile
                  label={t(label)}
                  value={value}
                  unit={values ? unit : ''}
                  color={todayTileColor(key)}
                  accessibilityLabel={t('targets.today.tileA11y', { label: t(label), value, unit: values ? unit : '' })}
                  testID={`targets-today-${key}`}
                />
              </View>
            );
          })}
        </View>
      </SurfaceCard>
    );
  };

  const renderField = (field: GoalField) => {
    const draftText = textDraft[field];
    const { min, max } = getGoalDisplayLimits(field, unitSystem);
    const isFlOz = isGoalFieldInFlOz(field, unitSystem);
    const label = isFlOz ? HYDRATION_LABEL_IMPERIAL : GOAL_FIELD_LABELS[field];
    const value = draftText ?? formatGoalDisplayValue(field, baseline[field], unitSystem, locale);
    // Só depois que a pessoa digitou algo (mesmo critério do onboarding).
    const error =
      draftText !== undefined &&
      draftText.length > 0 &&
      !isGoalTextValid(field, draftText, unitSystem, baseline)
        ? t('errors.validation.number_range', {
            min: formatGoalLimit(field, min, unitSystem, locale),
            max: formatGoalLimit(field, max, unitSystem, locale),
          })
        : undefined;
    const fieldWarnings = warnings[field] ?? [];
    const isLast = field === visibleGoalFields[visibleGoalFields.length - 1];

    return (
      <View
        key={field}
        onLayout={(event: LayoutChangeEvent) => {
          fieldOffsetsRef.current[field] = event.nativeEvent.layout.y;
        }}
        style={styles.fieldGroup}
        testID={`goal-field-${field}`}
      >
        <GoalTileInput
          ref={(node) => {
            inputRefs.current[field] = node;
          }}
          label={t(GOAL_TILE_LABELS[field])}
          unit={goalTileUnit(field)}
          color={goalTileColor(field)}
          accessibilityLabel={t(label)}
          editable={!isSaving}
          error={error}
          inputAccessoryViewID={keyboardAccessoryId(KEYBOARD_ACCESSORY_ID)}
          keyboardType={isFlOz ? 'decimal-pad' : 'number-pad'}
          onBlur={() => { handleFieldBlur(field); }}
          onChangeText={(text) => { handleChangeText(field, text); }}
          onFocus={() => { handleFieldFocus(field); }}
          onSubmitEditing={() => { advanceFromField(field); }}
          returnKeyType={isLast ? 'done' : 'next'}
          submitBehavior="submit"
          value={value}
        />

        {!error
          ? fieldWarnings.map((warningKey) => (
              <TargetWarningBox key={warningKey} message={t(warningKey)} />
            ))
          : null}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.flex}
    >
      <View style={styles.root}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + surface.screen.topGap }]}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.flex}
        >
          <ScreenTitle
            back={{
              label: t('navigation.me'),
              accessibilityLabel: t('common.actions.back'),
              onPress: () => { navigation.goBack(); },
            }}
            subtitle={t('nutritionGoals.subtitle')}
            testID="nutrition-goals-title"
            title={t('nutritionGoals.title')}
          />

          {renderModeSection()}

          {selectedMode === 'diet' && targetsState ? (
            <DietTargetsPanel
              basis={selectedBasis}
              diet={targetsState.previews.diet}
              disabled={!canChangeMode}
              isPro={targetsState.isPro}
              onLockedPress={openProPaywall}
              onOpenDiet={openDietPlan}
              onSelectBasis={handleSelectBasis}
            />
          ) : null}

          {selectedMode === 'manual' && targetsState ? (
            <View
              onLayout={(event: LayoutChangeEvent) => {
                manualTopRef.current = event.nativeEvent.layout.y;
              }}
            >
              <ManualTargetsPanel
                accessoryId={MANUAL_KEYBOARD_ACCESSORY_ID}
                disabled={isSaving || !isOnline}
                onChangeText={handleManualChange}
                onFocusField={(key) => {
                  focusedFieldRef.current = null;
                  setFocusedField(null);
                  setFocusedManual(key);
                  scrollRef.current?.scrollTo({ y: Math.max(0, manualTopRef.current - FOCUS_SCROLL_MARGIN), animated: true });
                }}
                onSubmitField={advanceFromManual}
                registerInput={(key, node) => {
                  manualInputRefs.current[key] = node;
                }}
                result={manualResult}
                texts={currentManualTexts}
                touched={manualTouched}
              />
            </View>
          ) : null}

          {renderReadOnlyToday()}

          <View
            onLayout={(event: LayoutChangeEvent) => {
              fieldsCardTopRef.current = event.nativeEvent.layout.y;
            }}
          >
          <SurfaceCard style={styles.todayCard}>
            {selectedMode === 'app' ? renderTodayHeader(null) : null}
            <View
              onLayout={(event: LayoutChangeEvent) => {
                fieldsTopRef.current = event.nativeEvent.layout.y;
              }}
              style={styles.fields}
              testID="goal-fields"
            >
              {visibleGoalFields.map(renderField)}
            </View>
          </SurfaceCard>
          </View>

          {/* Mockup: o aviso do piso vem depois das metas de hoje. */}
          {modeWarnings.map(({ key, message }) => (
            <TargetWarningBox key={key} message={message} testID={`targets-warning-${key}`} />
          ))}

          {selectedMode === 'app' ? (
            <View style={styles.notice}>
              <AppIcon color={colors.surface.textMuted} name="info" size={sizes.iconSm} />
              <Text style={styles.noticeText}>{t('nutritionGoals.recalcNotice')}</Text>
            </View>
          ) : null}

          <View style={styles.dietSection}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {t('nutritionGoals.dietTitle')}
            </Text>
            <Text style={styles.subtitle}>{t('onboarding.diet.subtitle')}</Text>
            <DietaryPreferencesPicker onToggle={handleToggleDiet} selected={currentDiet} />
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            // Com o teclado aberto ele cobre a área da barra inferior do sistema.
            { paddingBottom: isKeyboardVisible ? spacing.lg : insets.bottom + spacing.xl },
          ]}
          testID="goal-footer"
        >
          {formError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {formError}
            </Text>
          ) : null}

          <PrimaryButton disabled={!canSave} label={t('common.actions.save')} loading={isSaving} onPress={handleSave} />
        </View>
      </View>

      <NumericKeyboardAccessory
        isLastField={isLastFieldFocused}
        nativeID={KEYBOARD_ACCESSORY_ID}
        onNext={() => {
          if (focusedField) {
            advanceFromField(focusedField);
          } else {
            Keyboard.dismiss();
          }
        }}
      />
      {selectedMode === 'manual' && targetsState ? (
        <NumericKeyboardAccessory
          isLastField={focusedManual === MANUAL_TARGET_KEYS[MANUAL_TARGET_KEYS.length - 1]}
          nativeID={MANUAL_KEYBOARD_ACCESSORY_ID}
          onNext={() => {
            if (focusedManual) {
              advanceFromManual(focusedManual);
            } else {
              Keyboard.dismiss();
            }
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}
