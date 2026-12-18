// CP-C2 — Telas por onde o tour pode passar e como chegar em cada uma.
// `screen` no roteiro é o nome da rota; rota fora daqui = etapa pulada
// (motivo 'route'). Abas e telas DENTRO das pilhas das abas: o overlay do
// tutorial fica no AppFlow, por cima do Tab.Navigator, então tudo o que está
// dentro de uma aba fica por baixo dele. Rotas de raiz (Upgrade,
// NutritionGoals, Tutoriais...) ficam por CIMA do overlay e não entram: com
// uma delas aberta o tour pausa (tutorialEnvironment.isRootOnAppFlow).
//
// CP-N3.5 — telas da pilha do Diário (Listas, Minha dieta, prévia do editor):
//   - `pop: true`: se a rota já está na pilha, volta até ela em vez de
//     empilhar outra (no React Navigation 7, navigate EMPILHA por padrão; o
//     tour empilhava um segundo TrackMain quando a pessoa tinha deixado uma
//     tela aberta no Diário);
//   - `initial: false`: com a aba nunca aberta, a raiz (TrackMain) fica
//     embaixo (voltar funciona);
//   - beginTour/endTour (snapshot/restore): no fim do tour a prévia sai
//     sempre, e o que o tour empilhou sai se a pilha estava na raiz.
import { CommonActions, type NavigationContainerRefWithCurrent, type NavigationState, type PartialState } from '@react-navigation/native';

import { pulseAiChatRoute } from '../../navigation/pulseAiRoutes';
import type { RootStackParamList } from '../../navigation/types';

type NavigationRef = NavigationContainerRefWithCurrent<RootStackParamList>;

/** Rota da pilha do Diário que só o tour abre (sai sempre no fim). */
export const TUTORIAL_PREVIEW_ROUTE = 'DietMealPreview';
const TRACK_ROOT_ROUTE = 'TrackMain';

const TUTORIAL_SCREEN_NAVIGATORS = {
  Home: (ref: NavigationRef) => ref.navigate('AppFlow', { screen: 'Home' }),
  // CP-D2: o chat é uma aba do topo do Pulse AI; navegar até ela também tira
  // a pessoa da aba do Pantry (as âncoras do chat precisam estar visíveis).
  PulseAIChat: (ref: NavigationRef) =>
    ref.navigate('AppFlow', { screen: 'PulseAI', params: pulseAiChatRoute() }),
  Blend: (ref: NavigationRef) => ref.navigate('AppFlow', { screen: 'Blend' }),
  TrackMain: (ref: NavigationRef) =>
    // CP-N2.1: no segmento Dia (onde estão água e stack; os botões de
    // Progresso e Listas ficam sempre à vista no topo).
    ref.navigate('AppFlow', {
      screen: 'Track',
      params: { screen: 'TrackMain', params: { segment: 'day' }, pop: true },
    }),
  // CP-N3.5 — o Diário no segmento Listas (Minha dieta, Meus alimentos...).
  TrackLists: (ref: NavigationRef) =>
    ref.navigate('AppFlow', {
      screen: 'Track',
      params: { screen: 'TrackMain', params: { segment: 'lists' }, pop: true },
    }),
  DietPlan: (ref: NavigationRef) =>
    ref.navigate('AppFlow', { screen: 'Track', params: { screen: 'DietPlan', pop: true, initial: false } }),
  DietMealPreview: (ref: NavigationRef) =>
    ref.navigate('AppFlow', { screen: 'Track', params: { screen: TUTORIAL_PREVIEW_ROUTE, pop: true, initial: false } }),
  Me: (ref: NavigationRef) => ref.navigate('AppFlow', { screen: 'Me' }),
} as const;

export type TutorialScreenName = keyof typeof TUTORIAL_SCREEN_NAVIGATORS;

export const TUTORIAL_SCREEN_NAMES = Object.keys(TUTORIAL_SCREEN_NAVIGATORS) as TutorialScreenName[];

/**
 * CP-N3.5 — Telas da pilha do Diário e a rota que precisa estar em foco para
 * a âncora valer: TrackMain fica montada embaixo de Minha dieta, e a âncora
 * dela seria medida escondida atrás da outra tela.
 */
export const TUTORIAL_FOCUSED_ROUTE: Partial<Record<TutorialScreenName, string>> = {
  TrackMain: TRACK_ROOT_ROUTE,
  TrackLists: TRACK_ROOT_ROUTE,
  DietPlan: 'DietPlan',
  DietMealPreview: TUTORIAL_PREVIEW_ROUTE,
};

export function isTutorialScreen(name: string): name is TutorialScreenName {
  return Object.prototype.hasOwnProperty.call(TUTORIAL_SCREEN_NAVIGATORS, name);
}

/** Navega até a tela da etapa. false = rota que esta versão não conhece. */
export function navigateToTutorialScreen(ref: NavigationRef, screen: string): boolean {
  if (!isTutorialScreen(screen) || !ref.isReady()) {
    return false;
  }

  try {
    TUTORIAL_SCREEN_NAVIGATORS[screen](ref);
    return true;
  } catch {
    return false;
  }
}

// ─── Pilha do Diário: o que o tour empilhou sai no fim (CP-N3.5) ────────────

type AnyState = NavigationState | PartialState<NavigationState>;

function childState(state: AnyState | undefined, routeName: string): AnyState | undefined {
  return state?.routes.find((route) => route.name === routeName)?.state;
}

function findTrackStack(ref: NavigationRef): NavigationState | null {
  if (!ref.isReady()) return null;
  const track = childState(childState(ref.getRootState(), 'AppFlow'), 'Track');
  // Só estado montado (com key) pode receber reset.
  return track && typeof track.key === 'string' ? (track as NavigationState) : null;
}

export interface TutorialStackSnapshot {
  /** A pilha do Diário estava só na raiz (ou nunca abriu) quando o tour começou. */
  trackAtRoot: boolean;
}

export function snapshotTutorialStacks(ref: NavigationRef): TutorialStackSnapshot {
  const track = findTrackStack(ref);
  return { trackAtRoot: !track || track.routes.length <= 1 };
}

/**
 * Rotas que ficam na pilha do Diário depois do tour: a prévia nunca; o resto
 * só sai se a pessoa tinha deixado a pilha na raiz (o que ela abriu fica).
 */
export function tutorialStackRoutesToKeep<T extends { name: string }>(routes: readonly T[], snapshot: TutorialStackSnapshot): T[] {
  const withoutPreview = routes.filter((route) => route.name !== TUTORIAL_PREVIEW_ROUTE);
  if (!snapshot.trackAtRoot) return withoutPreview;
  const root = withoutPreview.find((route) => route.name === TRACK_ROOT_ROUTE);
  return root ? [root] : withoutPreview.slice(0, 1);
}

export function restoreTutorialStacks(ref: NavigationRef, snapshot: TutorialStackSnapshot): void {
  const track = findTrackStack(ref);
  if (!track) return;
  const routes = tutorialStackRoutesToKeep(track.routes, snapshot);
  if (routes.length === 0 || routes.length === track.routes.length) return;
  try {
    ref.dispatch({
      ...CommonActions.reset({ ...track, routes, index: routes.length - 1 }),
      target: track.key,
    });
  } catch {
    // Melhor esforço: a pilha fica como está.
  }
}
