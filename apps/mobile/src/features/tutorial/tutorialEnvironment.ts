// CP-C2 — Ambiente real do motor: React Navigation, registro de âncoras,
// folhas abertas, celebração de nível, AppState (alertas do sistema deixam o
// app 'inactive' no iOS) e teclado.
import type { AnalyticsEventProperties } from '@blendi/shared';
import type { RefObject } from 'react';
import { AppState, Keyboard, type View } from 'react-native';

import { navigationRef } from '../../navigation/navigationRef';
import { trackEvent } from '../../services/analytics.service';
import { useGamificationStore } from '../../store/gamification.store';
import type { TutorialEnvironment, TutorialTelemetry } from './TutorialController';
import type { TutorialRect, TutorialUnavailableReason } from './tutorial.types';
import {
  clipRectToViewport,
  measureAnchorRef,
  measureScrollViewportOf,
  rectsAreClose,
  revealAnchorInScroll,
} from './tutorialMeasure';
import {
  getAllTutorialScrollables,
  getTutorialAnchor,
  getTutorialBlockerCount,
  getTutorialScrollable,
  setTutorialTourActive,
  subscribeTutorialBlockers,
} from './tutorialRegistry';
import {
  isTutorialScreen,
  navigateToTutorialScreen,
  restoreTutorialStacks,
  snapshotTutorialStacks,
  TUTORIAL_FOCUSED_ROUTE,
  type TutorialStackSnapshot,
} from './tutorialScreens';

/** Quanto esperar uma âncora aparecer (tela carregando dados, lista montando). */
export const TUTORIAL_ANCHOR_TIMEOUT_MS = 5_000;
const ANCHOR_POLL_MS = 120;
/** Espera a transição de tela antes da primeira medição. */
const NAVIGATION_SETTLE_MS = 180;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRootOnAppFlow(): boolean {
  if (!navigationRef.isReady()) return false;
  const root = navigationRef.getRootState();
  const top = root?.routes[root.index ?? 0];
  return top?.name === 'AppFlow';
}

export function isTutorialSurfaceFree(): boolean {
  return (
    getTutorialBlockerCount() === 0 &&
    useGamificationStore.getState().levelUpData === null &&
    AppState.currentState === 'active' &&
    isRootOnAppFlow()
  );
}

export function getCurrentTutorialRouteName(): string | undefined {
  return navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
}

/**
 * CP-N3.5 — Nas telas da pilha do Diário, a âncora só vale com a rota certa em
 * foco (TrackMain continua montada embaixo de Minha dieta: mediria escondida).
 */
export function isTutorialScreenFocused(screen: string, currentRoute: string | undefined): boolean {
  if (!isTutorialScreen(screen)) return true;
  const expected = TUTORIAL_FOCUSED_ROUTE[screen];
  return expected === undefined || expected === currentRoute;
}

function isOnScreen(rect: TutorialRect, windowHeight: number): boolean {
  return rect.y + rect.height > 0 && rect.y < windowHeight;
}

/**
 * CP-N3.5 — Mede a âncora e, se ela está dentro da rolagem da tela, devolve só
 * a parte visível: o destaque nunca passa da rolagem (nem cobre a barra de
 * abas). Âncora fora da rolagem (barra de abas) volta inteira.
 */
async function measureVisibleAnchor(ref: RefObject<View | null> | undefined, screen: string | undefined): Promise<TutorialRect | null> {
  const rect = await measureAnchorRef(ref);
  if (!rect || !screen) return rect;
  const viewport = await measureScrollViewportOf(ref, getTutorialScrollable(screen));
  return viewport ? clipRectToViewport(rect, viewport) : rect;
}

export function createTutorialEnvironment(options: {
  isReducedMotion: () => boolean;
  getWindowHeight: () => number;
}): TutorialEnvironment {
  let stackSnapshot: TutorialStackSnapshot | null = null;
  return {
    navigateTo: (screen) => navigateToTutorialScreen(navigationRef, screen),

    resolveAnchor: async (anchorId, screen, isCancelled) => {
      const deadline = Date.now() + TUTORIAL_ANCHOR_TIMEOUT_MS;
      let revealed = false;
      let previous: TutorialRect | null = null;
      await wait(NAVIGATION_SETTLE_MS);

      while (Date.now() < deadline) {
        if (isCancelled()) return null;
        const ref = getTutorialAnchor(anchorId);

        if (ref?.current && isTutorialScreenFocused(screen, getCurrentTutorialRouteName())) {
          if (!revealed) {
            await revealAnchorInScroll(ref, getTutorialScrollable(screen), {
              animated: !options.isReducedMotion(),
            });
            revealed = true;
          }
          const rect = await measureVisibleAnchor(ref, screen);
          // Só aceita depois de duas medições iguais: a transição de tela e
          // a rolagem terminaram.
          if (rect && isOnScreen(rect, options.getWindowHeight())) {
            if (previous && rectsAreClose(previous, rect)) return rect;
            previous = rect;
          } else {
            previous = null;
          }
        }

        await wait(ANCHOR_POLL_MS);
      }

      return null;
    },

    measureAnchor: (anchorId, screen) => measureVisibleAnchor(getTutorialAnchor(anchorId), screen),

    isSurfaceFree: isTutorialSurfaceFree,

    subscribeSurface: (listener) => {
      const unsubscribeBlockers = subscribeTutorialBlockers(listener);
      const unsubscribeGamification = useGamificationStore.subscribe((state, previous) => {
        if (state.levelUpData !== previous.levelUpData) listener();
      });
      const appStateSubscription = AppState.addEventListener('change', listener);
      const unsubscribeNavigation = navigationRef.addListener('state', listener);
      return () => {
        unsubscribeBlockers();
        unsubscribeGamification();
        appStateSubscription.remove();
        unsubscribeNavigation();
      };
    },

    scrollToTop: () => {
      for (const ref of getAllTutorialScrollables()) {
        try {
          ref.current?.scrollTo({ y: 0, animated: false });
        } catch {
          // Melhor esforço.
        }
      }
    },

    dismissKeyboard: () => {
      Keyboard.dismiss();
    },

    beginTour: () => {
      setTutorialTourActive(true);
      // Um tour novo por cima de outro (tema iniciado com o completo pausado):
      // vale a foto do primeiro.
      stackSnapshot ??= snapshotTutorialStacks(navigationRef);
    },

    endTour: () => {
      setTutorialTourActive(false);
      if (stackSnapshot) restoreTutorialStacks(navigationRef, stackSnapshot);
      stackSnapshot = null;
    },

    wait,
  };
}

export const tutorialTelemetry: TutorialTelemetry = {
  track: (event, properties) => {
    // CP-N0.4: o roteiro do tutorial monta as propriedades como Record
    // genérico; o trackEvent confere cada uma contra o catálogo do shared em
    // tempo de execução (step_id, mode, reason, index, total, steps).
    trackEvent(event, properties as AnalyticsEventProperties<typeof event>);
  },
  logUnavailable: (stepId: string, reason: TutorialUnavailableReason) => {
    if (__DEV__) {
      console.info(`[tutorial] etapa pulada: ${stepId} (${reason})`);
    }
  },
};
