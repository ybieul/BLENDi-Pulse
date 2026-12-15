// apps/mobile/src/navigation/navigationAncestors.ts
// CP-D2 — Navegadores acima da tela sem contar níveis.
//
// Antes, as telas do Pulse AI chegavam à raiz (Upgrade) e às abas do app
// (Blend) por cadeias fixas de getParent() ("pai do pai"). O CP-D2 pôs um
// nível a mais (abas Pulse AI | Pantry Scanner dentro da pilha) e cada cadeia
// fixa passaria a cair no navegador errado, em silêncio (o `?.` engole).
// Estes helpers procuram pelo nome da rota, então sobrevivem a qualquer
// aninhamento futuro.
import type { NavigationProp, ParamListBase } from '@react-navigation/native';

import type { AppTabParamList, RootStackParamList } from './types';

type AnyNavigation = Pick<NavigationProp<ParamListBase>, 'getParent'> & {
  getState?: () => { routeNames?: readonly string[] } | undefined;
};

// Pai do navegador; undefined no topo. Tolerante a objetos de navegação
// parciais (mocks de teste sem getParent no último nível).
function parentOf<T extends ParamListBase>(navigation: AnyNavigation): NavigationProp<T> | undefined {
  try {
    return navigation.getParent<NavigationProp<T>>();
  } catch {
    return undefined;
  }
}

function readRouteNames(navigation: AnyNavigation): readonly string[] | undefined {
  try {
    return navigation.getState?.()?.routeNames;
  } catch {
    return undefined;
  }
}

/**
 * Primeiro ancestral cujo navegador tem a rota `routeName` (a própria tela
 * não conta). undefined quando nenhum ancestral a declara.
 */
export function findAncestorWithRoute(
  navigation: AnyNavigation,
  routeName: string,
): NavigationProp<ParamListBase> | undefined {
  let current = parentOf<ParamListBase>(navigation);

  while (current) {
    if (readRouteNames(current)?.includes(routeName)) {
      return current;
    }
    current = parentOf<ParamListBase>(current);
  }

  return undefined;
}

/** Navegador mais alto (pilha raiz: Upgrade, NutritionGoals, Allergies...). */
export function getRootNavigation(
  navigation: AnyNavigation,
): NavigationProp<RootStackParamList> | undefined {
  let current = parentOf<RootStackParamList>(navigation);

  while (current) {
    const parent = parentOf<RootStackParamList>(current);
    if (!parent) {
      return current;
    }
    current = parent;
  }

  return undefined;
}

/**
 * Abas do app (Home, Pulse AI, Blend, Track, Me). CP-N2.2: o Blend não tem
 * mais botão na barra, mas continua sendo rota DESTE navegador.
 */
export function getAppTabsNavigation(
  navigation: AnyNavigation,
): NavigationProp<AppTabParamList> | undefined {
  // O NavigationProp genérico não sabe que este navegador é o das abas; o
  // nome da rota ('Blend') é a prova, conferida em findAncestorWithRoute.
  return findAncestorWithRoute(navigation, 'Blend') as NavigationProp<AppTabParamList> | undefined;
}
