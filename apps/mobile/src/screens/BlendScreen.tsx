// apps/mobile/src/screens/BlendScreen.tsx
// Tela do Blend — orquestra timer, receita ativa, avaliação e logging.
//
// CP-N2.2: sem aba na barra. Chega-se pelo "+ Registrar", pelos botões das
// outras telas e pelas notificações; o voltar leva à aba de onde se veio.
//
// ─── Arquitetura do timer ─────────────────────────────────────────────────────
//
// Há dois contadores independentes em operação simultânea:
//
// 1. BlendScreen.elapsedSeconds — rastreado via setInterval interno.
//    Finalidade: recuperação de estado (saber quantos segundos passaram desde
//    timerStartedAt ao remontar a tela) e calcular `remainingSeconds` para
//    passar ao TimerCircle na transição de status.
//
// 2. TimerCircle — gerencia o próprio countdown internamente.
//    Recebe `duration` (= timerDuration − elapsedSeconds) apenas no momento
//    da transição para 'running'. Enquanto rodando, ignora mudanças externas
//    de `duration` e chama onComplete quando chega a zero.
//
// Recuperação: ao montar com isTimerRunning = true, setElapsedSeconds é chamado
// ANTES de setTimerStatus('running'). O React 18 batcha os dois no mesmo render,
// garantindo que TimerCircle receba o `remainingSeconds` correto na transição.
//
// ─── CP-N2.2a: um blend = um registro ────────────────────────────────────────
//
// • O id do envio nasce UMA vez, quando o timer termina, e fica no blend.store
//   (persistido junto com o timer, a receita e o favorito do blend ativo).
//   Envio, "Tentar de novo", fila e a avaliação que reaparece depois de
//   reabrir o app usam o mesmo id. Só um timer novo gera outro.
// • Falha com resposta do servidor (5xx etc.): mensagem e "Tentar de novo" na
//   tela, o blend continua ativo. Sem resposta (rede): vai para a fila. Recusa
//   definitiva: avisa. Nos dois últimos o blend sai do estado ativo.
// • Com o blend ativo (timer contando ou avaliação pendente), receita nova só
//   entra depois de confirmar; confirmando, o blend é descartado sem gravar.
// • Tela acesa só com o timer contando e o Blend em foco.

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useQueryClient } from '@tanstack/react-query';
import type { CreateBlendLogInput, PulseAiRecipe } from '@blendi/shared';

import { BLENDER_LIMITS, fonts, fontWeights, spacing, surface, type BlendiModel } from '@blendi/shared';
import type { AppTabScreenProps } from '../navigation/types';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { IconButton, InlineNotice, Overline, PrimaryButton, SegmentedControl } from '../components/surface';
import { ActiveRecipeHeader } from '../components/blend/ActiveRecipeHeader';
import { TimerCircle, type TimerCircleStatus } from '../components/blend/TimerCircle';
import { TimerControls } from '../components/blend/TimerControls';
import { StepModeView } from '../components/blend/StepModeView';
import { RatingBottomSheet } from '../components/blend/RatingBottomSheet';
import { CleaningReminder } from '../components/blend/CleaningReminder';
import { useBlendStore, useHasBlendStoreHydrated } from '../store/blend.store';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import {
  BlendLogServiceError,
  createBlendLog,
  isNetworkBlendLogError,
  isPermanentBlendLogError,
} from '../services/blendLog.service';
import { BlendReturnTabContext, useRegister } from '../features/register/registerContext';
import { useTutorial } from '../features/tutorial/tutorialContext';
import { TutorialAnchor } from '../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useUnits } from '../hooks/useUnits';
import { getModelDisplay } from '../utils/blenderOwnership.utils';
import { invalidateAfterDiaryChange } from '../utils/diaryInvalidation.utils';
import { addPendingBlend, wasBlendHandedOff } from '../utils/pendingBlends.utils';
import { showToast } from '../utils/toast.utils';
import type { TranslationKey } from '../locales/i18n';

type BlendViewMode = 'timer' | 'steps';

/** CP-R2 — nome da aba de volta, ao lado da seta (mockup: "‹ Pulse AI"). */
const RETURN_TAB_LABEL_KEYS = {
  Home: 'navigation.home',
  PulseAI: 'navigation.pulseAI',
  Track: 'navigation.track',
  Me: 'navigation.me',
} as const satisfies Record<ReturnType<React.ContextType<typeof BlendReturnTabContext>>, TranslationKey>;

// ─── Constantes ───────────────────────────────────────────────────────────────

const STOP_RESET_DELAY_MS = 300;
const COMPLETE_SHOW_RATING_DELAY_MS = 800;
const LOG_CLEAN_CHECK_DELAY_MS = 300;
const HAPTIC_SEQUENCE_DELAY_MS = 100;
const CLEANING_STALE_DAYS = 7;
/** CP-N2.2a: tag própria — só esta tela liga e desliga a tela acesa. */
const KEEP_AWAKE_TAG = 'blendi-blend-timer';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getLastCleanedAt(userSnapshot: unknown): string | null {
  if (!userSnapshot || typeof userSnapshot !== 'object') {
    return null;
  }

  const candidate = (userSnapshot as { lastCleanedAt?: unknown }).lastCleanedAt;
  return typeof candidate === 'string' ? candidate : null;
}

function isPulseAiRecipe(value: unknown): value is PulseAiRecipe {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as {
    title?: unknown;
    ingredients?: unknown;
    macros?: unknown;
    prepTimeSeconds?: unknown;
    blendInstruction?: unknown;
    tip?: unknown;
    hasSubstitutes?: unknown;
  };

  if (
    typeof candidate.title !== 'string'
    || typeof candidate.prepTimeSeconds !== 'number'
    || typeof candidate.blendInstruction !== 'string'
    || typeof candidate.hasSubstitutes !== 'boolean'
    || (candidate.tip !== undefined && typeof candidate.tip !== 'string')
  ) {
    return false;
  }

  if (!Array.isArray(candidate.ingredients)) {
    return false;
  }

  const hasValidIngredients = candidate.ingredients.every((ingredient) => {
    if (!ingredient || typeof ingredient !== 'object') {
      return false;
    }

    const typedIngredient = ingredient as { name?: unknown; amount?: unknown };
    return typeof typedIngredient.name === 'string' && typeof typedIngredient.amount === 'string';
  });

  if (!hasValidIngredients || !candidate.macros || typeof candidate.macros !== 'object') {
    return false;
  }

  const typedMacros = candidate.macros as {
    protein?: unknown;
    carbs?: unknown;
    fat?: unknown;
    calories?: unknown;
  };

  return (
    typeof typedMacros.protein === 'number'
    && typeof typedMacros.carbs === 'number'
    && typeof typedMacros.fat === 'number'
    && typeof typedMacros.calories === 'number'
  );
}

function getIncomingRecipe(routeParams: unknown): PulseAiRecipe | null {
  if (!routeParams || typeof routeParams !== 'object') {
    return null;
  }

  const candidate = (routeParams as { recipe?: unknown }).recipe;
  return isPulseAiRecipe(candidate) ? candidate : null;
}

/** CP-N2.2a: favorito que veio junto com a receita; sem ele, null (receita comum). */
function getIncomingFavoriteId(routeParams: unknown): string | null {
  if (!routeParams || typeof routeParams !== 'object') {
    return null;
  }

  const candidate = (routeParams as { favoriteId?: unknown }).favoriteId;
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : null;
}

/** Início do timer em ms (Date na sessão, texto ISO depois de relido do aparelho). */
function startedAtMs(timerStartedAt: Date | string | null): number | null {
  if (timerStartedAt === null) return null;
  const ms = new Date(timerStartedAt).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * CP-N2.2a: quando o blend terminou — início + duração, nunca depois de agora.
 * Num blend que acabou com o app fechado, o dia e a refeição são os do fim
 * real, não os da hora em que a tela descobriu.
 */
function blendEndedAt(timerStartedAt: Date | string | null, durationSeconds: number): Date {
  const now = Date.now();
  const startedAt = startedAtMs(timerStartedAt);
  if (startedAt === null) return new Date(now);
  return new Date(Math.min(startedAt + durationSeconds * 1000, now));
}

function shouldShowCleaningReminder(lastCleanedAt?: string | null): boolean {
  if (!lastCleanedAt) {
    return true;
  }

  const cleanedAt = new Date(lastCleanedAt);
  const staleAt = new Date(cleanedAt.getTime() + CLEANING_STALE_DAYS * 24 * 60 * 60 * 1000);

  return staleAt.getTime() <= Date.now();
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function BlendScreen({ navigation, route }: AppTabScreenProps<'Blend'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  // ── Voltar (CP-N2.2) ─────────────────────────────────────────────────────
  // O timer continua: a tela não desmonta ao sair.
  const getReturnTab = useContext(BlendReturnTabContext);
  const { isSheetPresented } = useRegister();
  const { isRunning: isTutorialRunning } = useTutorial();
  const handleBack = useCallback(() => {
    // O tipo do navigate não aceita união de rotas sem parâmetros.
    navigation.navigate(getReturnTab() as 'Home');
  }, [getReturnTab, navigation]);

  useFocusEffect(
    useCallback(() => {
      // Com o tutorial aberto, o voltar do Android é do balão.
      if (isTutorialRunning) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        handleBack();
        return true;
      });
      return () => subscription.remove();
    }, [handleBack, isTutorialRunning]),
  );

  // ── Blend store ──────────────────────────────────────────────────────────

  const activeRecipe = useBlendStore((s) => s.activeRecipe);
  const timerDuration = useBlendStore((s) => s.timerDuration);
  const isTimerRunning = useBlendStore((s) => s.isTimerRunning);
  const timerStartedAt = useBlendStore((s) => s.timerStartedAt);
  const hasBlendStoreHydrated = useHasBlendStoreHydrated();
  const startTimer = useBlendStore((s) => s.startTimer);
  const stopTimer = useBlendStore((s) => s.stopTimer);
  const completeBlend = useBlendStore((s) => s.completeBlend);
  const ensureSubmission = useBlendStore((s) => s.ensureSubmission);
  const setActiveRecipe = useBlendStore((s) => s.setActiveRecipe);
  const setActiveFavoriteId = useBlendStore((s) => s.setActiveFavoriteId);
  const setTimerDuration = useBlendStore((s) => s.setTimerDuration);
  const resetToFree = useBlendStore((s) => s.resetToFree);

  // ── Auth store ───────────────────────────────────────────────────────────

  const blendiModel = useAuthStore((s) => s.user?.blendiModel);
  // CP-R2: só para a overline (modelo · copo).
  const blendiOwnership = useAuthStore((s) => s.user?.blendiOwnership);
  const otherBlenderModel = useAuthStore((s) => s.user?.otherBlenderModel);
  const { displayVolume } = useUnits();
  const isConnected = useNetworkStore((s) => s.isConnected);

  // ── Local state ──────────────────────────────────────────────────────────

  const [timerStatus, setTimerStatus] = useState<TimerCircleStatus>('ready');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showRating, setShowRating] = useState(false);
  const [showCleaningReminder, setShowCleaningReminder] = useState(false);
  const [viewMode, setViewMode] = useState<BlendViewMode>('timer');
  // CP-N2.2a: falha com resposta do servidor — a mensagem e "Tentar de novo".
  const [logError, setLogError] = useState<TranslationKey | null>(null);
  // CP-N2.2a: pergunta de troca de receita aberta (a avaliação espera).
  const [isConfirmingReplace, setIsConfirmingReplace] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isLoggingRef = useRef(false);
  const isConfirmingReplaceRef = useRef(false);
  /** Nota dada na avaliação: o "Tentar de novo" reenvia com ela. */
  const lastRatingRef = useRef<number | undefined>(undefined);

  // ── Tela acesa (CP-N2.2a) ────────────────────────────────────────────────
  // Só com o timer contando E o Blend na frente. A tela não desmonta (a rota
  // fica nas abas), então o useKeepAwake de antes valia a sessão inteira.
  const isFocused = useIsFocused();
  const shouldKeepAwake = timerStatus === 'running' && isFocused;

  useEffect(() => {
    if (!shouldKeepAwake) return undefined;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [shouldKeepAwake]);

  // ── Timer helpers ─────────────────────────────────────────────────────────

  const clearTimer = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  /** Volta ao "pronto": o blend ativo (e o id dele) some sem gravar. */
  const resetBlend = useCallback(() => {
    clearTimer();
    stopTimer();
    setShowRating(false);
    setLogError(null);
    lastRatingRef.current = undefined;
    setTimerStatus('stopped');
    setElapsedSeconds(0);

    setTimeout(() => {
      setTimerStatus('ready');
    }, STOP_RESET_DELAY_MS);
  }, [clearTimer, stopTimer]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleComplete = useCallback(() => {
    clearTimer();
    // CP-N2.2a: o id nasce aqui, uma vez por blend; se já existe (avaliação
    // que reaparece depois de reabrir o app), é o mesmo.
    const { timerStartedAt: startedAt, timerDuration: duration } = useBlendStore.getState();
    ensureSubmission(blendEndedAt(startedAt, duration));

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setTimeout(() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      }, HAPTIC_SEQUENCE_DELAY_MS);
    }, HAPTIC_SEQUENCE_DELAY_MS);

    setTimerStatus('completed');

    setTimeout(() => {
      setShowRating(true);
    }, COMPLETE_SHOW_RATING_DELAY_MS);
  }, [clearTimer, ensureSubmission]);

  const handleStart = useCallback(() => {
    // Blend novo: startTimer apaga o id do anterior; o novo nasce no fim.
    setLogError(null);
    lastRatingRef.current = undefined;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    startTimer();
    setTimerStatus('running');
    intervalRef.current = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
  }, [startTimer]);

  const handleStop = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    resetBlend();
  }, [resetBlend]);

  /** O blend saiu do estado ativo (gravado, na fila ou recusado): volta ao "pronto". */
  const finishBlend = useCallback(() => {
    completeBlend();
    lastRatingRef.current = undefined;

    setTimeout(() => {
      const currentLastCleanedAt = getLastCleanedAt(useAuthStore.getState().user);

      if (shouldShowCleaningReminder(currentLastCleanedAt)) {
        setShowCleaningReminder(true);
      }
      setTimerStatus('ready');
      setElapsedSeconds(0);
    }, LOG_CLEAN_CHECK_DELAY_MS);
  }, [completeBlend]);

  const submitBlend = useCallback(
    async (rating: number | undefined) => {
      if (isLoggingRef.current) return;
      isLoggingRef.current = true;
      setIsSending(true);

      setShowRating(false);
      setLogError(null);
      lastRatingRef.current = rating;

      // Tudo do blend ativo, lido na hora: receita e favorito não mudam com o
      // blend ativo (CP-N2.2a), e o id é o do fim do timer.
      const state = useBlendStore.getState();
      const submission = state.ensureSubmission(blendEndedAt(state.timerStartedAt, state.timerDuration));
      const recipe = state.activeRecipe;
      const blendLogInput: CreateBlendLogInput = {
        recipeName: recipe?.title,
        protein: recipe?.macros.protein ?? 0,
        carbs: recipe?.macros.carbs ?? 0,
        fat: recipe?.macros.fat ?? 0,
        calories: recipe?.macros.calories ?? 0,
        blendiModel: blendiModel ?? 'Lite',
        durationSeconds: state.timerDuration,
        ...(state.activeFavoriteId !== null ? { fromFavoriteId: state.activeFavoriteId } : {}),
        ...(rating !== undefined ? { rating } : {}),
        clientRequestId: submission.clientRequestId,
        localDate: submission.localDate,
        // CP-N1.2a: refeição da hora em que o blend terminou (não do envio).
        mealSlot: submission.mealSlot,
        // CP-N1.4b: a hora do fim do blend (online, fila e "Tentar de novo").
        completedAt: submission.completedAt,
        portionFraction: 1,
      };

      try {
        if (!isConnected) {
          addPendingBlend(blendLogInput);
          showToast(t('blend.savedLocally'));
          finishBlend();
          return;
        }

        try {
          await createBlendLog(blendLogInput);
        } catch (error) {
          if (isPermanentBlendLogError(error)) {
            // Recusa definitiva (dia com 100 registros, fora da janela, corpo
            // inválido): reenviar nunca daria certo. Avisa e encerra o blend.
            showToast({ message: t(error.translationKey), tone: 'error' });
            finishBlend();
            return;
          }

          if (isNetworkBlendLogError(error)) {
            // Sem resposta (rede caiu, timeout): para a fila, com o MESMO id —
            // se o servidor gravou e só a resposta se perdeu, não duplica.
            addPendingBlend(blendLogInput);
            showToast(t('blend.savedLocally'));
            finishBlend();
            return;
          }

          // O servidor respondeu com erro (5xx, 429…): o blend continua ativo,
          // com a mensagem e "Tentar de novo" (mesmo id) na tela.
          setLogError(error instanceof BlendLogServiceError ? error.translationKey : 'errors.network.server');
          return;
        }

        finishBlend();
        // CP-N2.2: o dia do blend (anéis da Home e Diário), missões,
        // históricos e relatório — o mesmo conjunto de qualquer registro.
        // Já gravado: uma falha aqui não vira "Tentar de novo".
        await invalidateAfterDiaryChange(queryClient, [submission.localDate], 'food').catch(() => undefined);
      } finally {
        isLoggingRef.current = false;
        setIsSending(false);
      }
    },
    [blendiModel, isConnected, queryClient, finishBlend, t],
  );

  const handleRetry = useCallback(() => {
    void submitBlend(lastRatingRef.current);
  }, [submitBlend]);

  const handleAdjust = useCallback(
    (delta: 5 | -5) => {
      setTimerDuration(timerDuration + delta);
    },
    [timerDuration, setTimerDuration],
  );

  // ── Troca de receita com o blend ativo (CP-N2.2a) ─────────────────────────
  // Blend ativo = timer contando OU terminado e ainda não registrado. Nos dois,
  // nada troca a receita (ou o favorito) sem confirmar: o blend é gravado com
  // a receita com que foi feito. Confirmando, ele é descartado sem gravar.

  /** true = há blend ativo e a pergunta foi feita; false = pode trocar direto. */
  const confirmReplaceIfBlendActive = useCallback(
    (onConfirm: () => void, onCancel: () => void): boolean => {
      const state = useBlendStore.getState();
      if (!state.isTimerRunning) return false;

      const startedAt = startedAtMs(state.timerStartedAt);
      const hasFinished =
        state.submission !== null
        || (startedAt !== null && startedAt + state.timerDuration * 1000 <= Date.now());

      isConfirmingReplaceRef.current = true;
      setIsConfirmingReplace(true);
      let answered = false;
      const answer = (confirmed: boolean) => {
        if (answered) return;
        answered = true;
        isConfirmingReplaceRef.current = false;
        setIsConfirmingReplace(false);
        if (confirmed) {
          resetBlend();
          onConfirm();
        } else {
          onCancel();
        }
      };

      Alert.alert(
        t(hasFinished ? 'blend.replace.discardTitle' : 'blend.replace.stopTitle'),
        t(hasFinished ? 'blend.replace.discardMessage' : 'blend.replace.stopMessage'),
        [
          { text: t('common.actions.cancel'), style: 'cancel', onPress: () => answer(false) },
          { text: t('blend.replace.confirm'), style: 'destructive', onPress: () => answer(true) },
        ],
        // Android: tocar fora = Cancelar.
        { cancelable: true, onDismiss: () => answer(false) },
      );
      return true;
    },
    [resetBlend, t],
  );

  /** O "x" da receita: com blend ativo, pergunta antes de tirar. */
  const handleCloseRecipe = useCallback(() => {
    if (isConfirmingReplaceRef.current) return;
    if (!confirmReplaceIfBlendActive(resetToFree, () => undefined)) {
      resetToFree();
    }
  }, [confirmReplaceIfBlendActive, resetToFree]);

  // ── Recuperação de timer em andamento (montagem ou hidratação) ────────────
  // Aplica-se quando isTimerRunning = true no store, seja numa remontagem
  // dentro do mesmo processo, seja após a hidratação assíncrona do MMKV
  // terminar (deps: [hasBlendStoreHydrated] — dispara de novo se a
  // montagem acontecer antes da hidratação terminar, não só uma vez).
  // O React 18 batcha setElapsedSeconds + setTimerStatus no mesmo render,
  // garantindo que TimerCircle receba remainingSeconds correto na transição.

  useEffect(() => {
    // blend.store.ts usa skipHydration: true (hidratação manual, disparada
    // em App.tsx depois do boot) — antes de hasBlendStoreHydrated virar
    // true, isTimerRunning/timerStartedAt ainda são os valores padrão
    // (false/null), não o que estiver persistido. Sem essa checagem, este
    // efeito (que só roda quando as deps mudam, incluindo esta) chegaria a
    // rodar com o valor errado sempre que hidratasse antes do mount — agora
    // ele espera de verdade a hidratação terminar antes de decidir.
    if (!hasBlendStoreHydrated || !isTimerRunning || !timerStartedAt) {
      return undefined;
    }

    // timerStartedAt é persistido no MMKV (blend.store.ts) e, reidratado,
    // chega como texto ISO — startedAtMs aceita Date ou texto.
    const timerStartedAtMs = startedAtMs(timerStartedAt);

    if (timerStartedAtMs === null) {
      return undefined;
    }

    // CP-N2.2a: blend que um build anterior já pôs na fila (ou o servidor
    // recusou) com o timer ainda marcado: não pede a avaliação de novo, que
    // geraria um segundo registro.
    if (wasBlendHandedOff(timerStartedAtMs)) {
      completeBlend();
      return undefined;
    }

    const elapsed = Math.floor((Date.now() - timerStartedAtMs) / 1000);

    // CP-N2.2a: com o id já criado, o blend terminou (o id nasce no fim) —
    // mesmo que o relógio do aparelho tenha mudado depois.
    if (useBlendStore.getState().submission !== null || elapsed >= timerDuration) {
      // Blend já terminou enquanto a tela estava fora do foco
      handleComplete();
    } else {
      // Retoma a partir do ponto atual
      setElapsedSeconds(elapsed);
      setTimerStatus('running');
      intervalRef.current = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    }

    return () => {
      clearTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasBlendStoreHydrated]);

  // ── Receita via parâmetro de navegação ────────────────────────────────────
  // Home, Pulse AI, Pantry, Favoritos, "repetir o último" e notificações.
  //
  // CP-N2.2a — receita e favorito andam juntos:
  //   • receita COM favoriteId (Favoritos): o favorito é definido;
  //   • receita SEM favoriteId (todo o resto): o favorito é limpo — senão o
  //     blend contaria para um favorito escolhido antes;
  //   • SEM receita (notificação, "+ Registrar", "repetir" sem último blend):
  //     nada muda. A pessoa volta à tela que deixou, com a receita (e o
  //     favorito) que já estavam nela.
  // Com o blend ativo, a troca só acontece depois de confirmar (Cancelar
  // limpa os parâmetros, para não perguntar de novo).

  useEffect(() => {
    if (!hasBlendStoreHydrated || isConfirmingReplaceRef.current) return;

    const incomingRecipe = getIncomingRecipe(route.params);
    if (incomingRecipe === null) return;

    const incomingFavoriteId = getIncomingFavoriteId(route.params);
    const state = useBlendStore.getState();
    if (incomingRecipe === state.activeRecipe && incomingFavoriteId === state.activeFavoriteId) return;

    const load = () => {
      setActiveRecipe(incomingRecipe);
      setActiveFavoriteId(incomingFavoriteId);
    };
    const keepCurrent = () => {
      navigation.setParams({ recipe: undefined, favoriteId: undefined });
    };

    if (!confirmReplaceIfBlendActive(load, keepCurrent)) {
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params, hasBlendStoreHydrated]);

  // ── Derivados ─────────────────────────────────────────────────────────────
  // remainingSeconds é passado ao TimerCircle como `duration`.
  // Na transição para 'running', o TimerCircle captura esse valor como ponto
  // de partida do seu próprio countdown interno — não é atualizado enquanto
  // o timer está rodando.

  const remainingSeconds = Math.max(0, timerDuration - elapsedSeconds);
  const recipeSteps = activeRecipe?.steps;
  const hasSteps = Array.isArray(recipeSteps) && recipeSteps.length > 0;
  const showStepMode = hasSteps && viewMode === 'steps';

  const handleStepsComplete = useCallback(() => {
    setViewMode('timer');
  }, []);

  // ── Render ────────────────────────────────────────────────────────────────
  // CP-R2: cabeçalho do mockup — voltar com o nome da aba, overline com o
  // modelo e o copo (só para quem tem BLENDi), o título da receita (ou
  // "Blend") e o seletor Timer | Passos. A linha "Vai para o Diário" fica de
  // fora: a refeição só é decidida quando o blend termina (mealSlot).

  const ownership = blendiOwnership;
  const model: BlendiModel = blendiModel ?? 'Lite';
  const modelDisplay = getModelDisplay(model, ownership, otherBlenderModel);
  const modelName = t(modelDisplay.key, modelDisplay.options);
  const overline = ownership === 'none' || ownership === 'other'
    ? modelName
    : t('blend.overline', { model: modelName, volume: displayVolume(BLENDER_LIMITS[model]?.maxVolumeMl ?? BLENDER_LIMITS.Lite.maxVolumeMl) });

  return (
    <View style={styles.root}>
      <ScreenGlow />

      <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]}>
        <View style={styles.header}>
          <View style={styles.backRow}>
            <IconButton
              icon="back"
              variant="ghost"
              accessibilityLabel={t('register.blend.back')}
              onPress={handleBack}
              testID="blend-back"
            />
            <Text style={[styles.backLabel, { color: colors.text.secondary }]} numberOfLines={1} importantForAccessibility="no" accessibilityElementsHidden>
              {t(RETURN_TAB_LABEL_KEYS[getReturnTab()])}
            </Text>
          </View>
          <Overline color={colors.surface.textMuted}>{overline}</Overline>
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header" numberOfLines={2}>
            {activeRecipe?.title ?? t('navigation.blend')}
          </Text>
        </View>

        {hasSteps && (
          <TutorialAnchor id="blend.modeToggle" style={styles.viewModeToggleAnchor}>
            <SegmentedControl
              options={[
                { value: 'timer', label: t('blend.viewModeTimer') },
                { value: 'steps', label: t('blend.viewModeSteps') },
              ]}
              value={viewMode}
              onChange={setViewMode}
              accessibilityLabel={t('blend.viewModeA11y')}
              testIDPrefix="blend-mode"
              size="touch"
            />
          </TutorialAnchor>
        )}

        {activeRecipe !== null && <ActiveRecipeHeader recipe={activeRecipe} onClose={handleCloseRecipe} />}

        <View style={styles.timerArea}>
          {showStepMode ? (
            <StepModeView steps={recipeSteps} onComplete={handleStepsComplete} />
          ) : (
            <TutorialAnchor id="blend.timer">
              <TimerCircle
                duration={remainingSeconds}
                status={timerStatus}
                onComplete={handleComplete}
              />
            </TutorialAnchor>
          )}
        </View>

        {!showStepMode && (
          <View style={styles.controlsArea}>
            <TutorialAnchor id="blend.controls">
              <TimerControls
                status={timerStatus}
                duration={timerDuration}
                onAdjust={handleAdjust}
                onStart={handleStart}
                onStop={handleStop}
              />
            </TutorialAnchor>
            {/* CP-N2.2a: a gravação falhou com resposta do servidor. */}
            {timerStatus === 'completed' && logError !== null && (
              <View style={styles.retryArea} testID="blend-log-error">
                <View accessibilityLiveRegion="polite">
                  <InlineNotice tone="danger" icon="alert" text={t(logError)} accessibilityRole="alert" />
                </View>
                <PrimaryButton
                  label={t('blend.retry')}
                  icon="refresh"
                  testID="blend-retry"
                  onPress={handleRetry}
                  loading={isSending}
                  disabled={isSending}
                />
              </View>
            )}
          </View>
        )}
      </View>

      <RatingBottomSheet
        // A folha de registro aberta por cima: espera ela sair (o iOS não
        // mostra duas janelas, e sem avaliar o blend não é gravado).
        // CP-N2.2a: e espera a pergunta de troca de receita ser respondida.
        visible={showRating && !isSheetPresented && !isConfirmingReplace}
        recipeName={activeRecipe?.title}
        onRate={(r) => {
          void submitBlend(r);
        }}
        onSkip={() => {
          void submitBlend(undefined);
        }}
      />

      <CleaningReminder visible={showCleaningReminder} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: {
    flex: 1,
    paddingHorizontal: surface.screen.paddingX,
    gap: surface.screen.gap,
  },
  header: { gap: spacing.sm },
  // O botão de 44 pt alinha a seta à margem da tela (o ícone fica no meio dele).
  backRow: { flexDirection: 'row', alignItems: 'center', marginLeft: -spacing.lg },
  backLabel: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body },
  title: {
    fontFamily: fonts.display,
    fontSize: surface.type.editorTitle,
    lineHeight: surface.type.editorTitleLineHeight,
    letterSpacing: surface.type.screenTitleLetterSpacing,
    fontWeight: fontWeights.bold,
  },
  timerArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // CP-C2: invólucro da âncora com a largura do seletor.
  viewModeToggleAnchor: { alignSelf: 'stretch' },
  controlsArea: { paddingBottom: surface.screen.bottomGap },
  retryArea: { gap: spacing.md, marginTop: spacing.md },
});
