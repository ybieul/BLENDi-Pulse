// CP-C2 — Liga o motor ao app. CP-N3.5: fica na raiz da navegação
// (RootNavigator), em volta do stack raiz, para que as rotas da raiz (a
// página Tutoriais) leiam o mesmo motor. Só liga (`active`) na parte logada
// do app; fora dela (login, onboarding, consentimento) não cria motor nem
// busca a dieta. O que ele faz:
//   - cria um motor por conta (troca de conta = motor novo);
//   - carrega roteiro (servidor → cache → cópia embutida) e progresso
//     (servidor + cópia local com fila offline);
//   - abre o tour sozinho na Home quando a tela está livre;
//   - mede de novo a âncora em layout, rotação e teclado;
//   - botão voltar do Android = "Voltar" do balão (só com o balão na tela);
//   - expõe `replay()`, `startTopic()` e os temas para a página Tutoriais
//     (CP-N3.5), e a dieta ativa (hasDiet) no contexto do roteiro.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { BackHandler, Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';

import { QUICK_WATER_GLASS_ML, type TutorialTopic } from '@blendi/shared';

import { useDietPlan } from '../diet/hooks/useDietPlan';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useUnits } from '../../hooks/useUnits';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import { useReduceMotion } from './useReduceMotion';
import {
  EMPTY_TOPICS_SNAPSHOT,
  TutorialController,
  type TutorialEnvironment,
  type TutorialTelemetry,
} from './TutorialController';
import { TutorialOverlay } from './TutorialOverlay';
import { TutorialContext } from './tutorialContext';
import { IDLE_TUTORIAL_VIEW_STATE, type TutorialViewState } from './tutorial.types';
import { isKnownTutorialAnchor } from './tutorialAnchors';
import { loadTutorialContent, type TutorialContentRemote } from './tutorialApi';
import { tutorialHttpRemote } from './tutorialHttpRemote';
import {
  createTutorialEnvironment,
  getCurrentTutorialRouteName,
  tutorialTelemetry,
} from './tutorialEnvironment';
import { buildTutorialMarkerValues } from './tutorialMarkers';
import { resolveTutorialLocale, type TutorialPlanSupport } from './tutorialPlanner';
import { TutorialProgressSync, type TutorialProgressRemote } from './tutorialProgressSync';
import { subscribeTutorialAnchorLayout } from './tutorialRegistry';
import { isTutorialScreen } from './tutorialScreens';
import { createTutorialStorage, type TutorialStorage } from './tutorialStorage';

/** Espera a Home assentar (dados, animação de entrada) antes de abrir o tour. */
export const TUTORIAL_AUTO_START_DELAY_MS = 900;
/** Re-medição periódica enquanto o balão está aberto (layout assíncrono). */
const REFRESH_INTERVAL_MS = 700;

const noopSubscribe = () => () => undefined;
const idleSnapshot = () => IDLE_TUTORIAL_VIEW_STATE;
const noTopics = () => EMPTY_TOPICS_SNAPSHOT;

export interface TutorialProviderProps {
  children: ReactNode;
  /** Injeção para testes; em produção, os padrões reais. */
  remote?: TutorialProgressRemote & TutorialContentRemote;
  storage?: TutorialStorage;
  environment?: TutorialEnvironment;
  telemetry?: TutorialTelemetry;
  autoStartDelayMs?: number;
  getCurrentRouteName?: () => string | undefined;
  support?: TutorialPlanSupport;
  /**
   * CP-N3.5 — dieta ativa (condições hasDiet/noDiet). Padrão: a dieta do
   * cache/servidor (useDietPlan); sem resposta = sem dieta. Testes injetam.
   */
  useHasDiet?: (enabled: boolean) => boolean;
  /**
   * CP-N3.5 — parte logada do app (AppFlow e rotas da raiz por cima dele).
   * false = sem motor, sem balão e sem busca da dieta. Padrão true (testes).
   */
  active?: boolean;
}

/** Dieta ativa no cache/servidor. Carregando, erro ou offline sem cache = false. */
export function useTutorialHasDiet(enabled: boolean): boolean {
  const dietPlan = useDietPlan({ enabled });
  return dietPlan.data !== undefined && dietPlan.data !== null;
}

const DEFAULT_SUPPORT: TutorialPlanSupport = {
  isScreenSupported: isTutorialScreen,
  isAnchorSupported: isKnownTutorialAnchor,
};

let defaultStorage: TutorialStorage | null = null;
function getDefaultStorage(): TutorialStorage {
  defaultStorage ??= createTutorialStorage();
  return defaultStorage;
}

export function TutorialProvider({
  children,
  remote = tutorialHttpRemote,
  storage,
  environment,
  telemetry = tutorialTelemetry,
  autoStartDelayMs = TUTORIAL_AUTO_START_DELAY_MS,
  getCurrentRouteName = getCurrentTutorialRouteName,
  support = DEFAULT_SUPPORT,
  useHasDiet = useTutorialHasDiet,
  active = true,
}: TutorialProviderProps) {
  const hasDiet = useHasDiet(active);
  const accountId = useAuthStore((state) => state.user?.id);
  // Fora da parte logada do app não há motor (nem balão, nem rede).
  const userId = active ? accountId : undefined;
  const isPro = useAuthStore((state) => state.user?.isPro ?? false);
  const blendiOwnership = useAuthStore((state) => state.user?.blendiOwnership);
  const { locale } = useAppTranslation();
  const contentLocale = resolveTutorialLocale(locale);
  // Copo de água na unidade da conta, pelo mesmo formatador do botão.
  const { displayVolume } = useUnits();
  const waterGlass = displayVolume(QUICK_WATER_GLASS_ML);
  const markers = useMemo(() => buildTutorialMarkerValues(waterGlass), [waterGlass]);
  const reduceMotion = useReduceMotion();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();

  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;
  const contextRef = useRef({ isPro, blendiOwnership, hasDiet, contentLocale, markers });
  contextRef.current = { isPro, blendiOwnership, hasDiet, contentLocale, markers };

  const env = useMemo(
    () =>
      environment ??
      createTutorialEnvironment({
        isReducedMotion: () => reduceMotionRef.current,
        getWindowHeight: () => windowHeightRef.current,
      }),
    [environment]
  );

  const [controller, setController] = useState<TutorialController | null>(null);
  const syncRef = useRef<TutorialProgressSync | null>(null);

  // Um motor por conta.
  useEffect(() => {
    if (!userId) return undefined;
    const resolvedStorage = storage ?? getDefaultStorage();
    const sync = new TutorialProgressSync(userId, resolvedStorage, remote);
    const {
      isPro: currentIsPro,
      blendiOwnership: currentOwnership,
      hasDiet: currentHasDiet,
      contentLocale: currentLocale,
      markers: currentMarkers,
    } = contextRef.current;
    const next = new TutorialController({
      userId,
      context: { isPro: currentIsPro, blendiOwnership: currentOwnership, hasDiet: currentHasDiet },
      locale: currentLocale,
      markers: currentMarkers,
      env,
      telemetry,
      sync,
      loadContent: async () => (await loadTutorialContent(remote, resolvedStorage))?.content ?? null,
      support,
    });
    syncRef.current = sync;
    setController(next);
    return () => {
      next.dispose();
      sync.dispose();
      syncRef.current = null;
      setController(null);
    };
  }, [env, remote, storage, support, telemetry, userId]);

  useEffect(() => {
    controller?.updateContext({ isPro, blendiOwnership, hasDiet }, contentLocale, markers);
  }, [blendiOwnership, contentLocale, controller, hasDiet, isPro, markers]);

  const state: TutorialViewState = useSyncExternalStore(
    controller?.subscribe ?? noopSubscribe,
    controller?.getState ?? idleSnapshot
  );
  const { topics, fullTourSteps } = useSyncExternalStore(
    controller?.subscribePlan ?? noopSubscribe,
    controller?.getTopicsSnapshot ?? noTopics
  );

  // Abertura automática: depois de carregar e a cada mudança de rota/tela livre.
  useEffect(() => {
    if (!controller) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!cancelled) controller.maybeAutoStart(getCurrentRouteName());
      }, autoStartDelayMs);
    };
    const unsubscribe = env.subscribeSurface(schedule);
    void controller.init().then(() => {
      if (!cancelled) schedule();
    });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [autoStartDelayMs, controller, env, getCurrentRouteName]);

  // Rede voltou: envia o que ficou na fila.
  useEffect(
    () =>
      useNetworkStore.subscribe((current, previous) => {
        if (current.isConnected && !previous.isConnected) {
          void syncRef.current?.flush();
        }
      }),
    []
  );

  // Re-medição: layout da âncora atual, teclado, rotação e um intervalo curto.
  const currentAnchor = state.phase === 'showing' ? state.step?.anchor : undefined;
  useEffect(() => {
    if (!controller || !currentAnchor) return undefined;
    const refresh = () => {
      void controller.refreshTarget();
    };
    const unsubscribeLayout = subscribeTutorialAnchorLayout((id) => {
      if (id === currentAnchor) refresh();
    });
    const showSubscription = Keyboard.addListener('keyboardDidShow', refresh);
    const hideSubscription = Keyboard.addListener('keyboardDidHide', refresh);
    const interval = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      unsubscribeLayout();
      showSubscription.remove();
      hideSubscription.remove();
      clearInterval(interval);
    };
  }, [controller, currentAnchor]);

  useEffect(() => {
    void controller?.refreshTarget();
  }, [controller, windowHeight, windowWidth]);

  // Android: voltar = "Voltar" do balão; nunca sai do app no meio do tour.
  // CP-N3.5: só com o tour na frente. Pausado (folha, paywall, Metas por
  // cima), o voltar é da tela de cima: antes ficava morto até o tour voltar.
  const tourInFront = state.isRunning && state.phase !== 'paused';
  useEffect(() => {
    if (!controller || !tourInFront) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      controller.back();
      return true;
    });
    return () => subscription.remove();
  }, [controller, tourInFront]);

  const replay = useCallback(() => {
    controller?.replay();
  }, [controller]);

  const startTopic = useCallback((topic: TutorialTopic) => controller?.startTopic(topic) ?? false, [controller]);

  const value = useMemo(
    () => ({ replay, startTopic, topics, fullTourSteps, isRunning: state.isRunning }),
    [fullTourSteps, replay, startTopic, state.isRunning, topics]
  );
  const hidesApp = state.isRunning && state.phase !== 'paused';

  return (
    <TutorialContext.Provider value={value}>
      <View
        style={styles.content}
        importantForAccessibility={hidesApp ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={hidesApp}
      >
        {children}
      </View>
      {controller ? (
        <TutorialOverlay state={state} onNext={controller.next} onBack={controller.back} onSkip={controller.skip} />
      ) : null}
    </TutorialContext.Provider>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
  },
});
