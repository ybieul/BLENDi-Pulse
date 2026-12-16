// apps/mobile/src/navigation/useLeaveAppTab.ts
// CP-N2.3a — "Saiu da aba", e só isso.
//
// O Diário usava useFocusEffect: a limpeza roda em QUALQUER perda de foco —
// abrir uma tela da própria pilha (detalhe da lista, Gerenciar stack) ou uma
// tela por cima de tudo (Upgrade, Relatório semanal) também tira o foco. O
// segmento voltava para Dia sem a pessoa ter saído do Diário.
//
// Aqui o critério é o navegador das ABAS: o evento 'state' dele sai a cada
// mudança (com ou sem foco — vale também para uma troca de aba feita de
// dentro de uma tela por cima), e a aba selecionada deixou de ser `tabName`
// = a pessoa foi para outra aba. Pilha da aba e telas da raiz não mudam a aba
// selecionada, então não contam.
//
// Por que não o 'blur' da rota da aba: o React Navigation repassa o blur do
// pai aos filhos — abrir o Upgrade (pilha raiz) também dispara blur na aba.

import { useEffect, useRef } from 'react';
import type { NavigationProp, NavigationState, ParamListBase, PartialState } from '@react-navigation/native';

import { getAppTabsNavigation } from './navigationAncestors';
import type { AppTabParamList } from './types';

type AnyState = NavigationState | PartialState<NavigationState> | undefined;

function selectedRouteName(state: AnyState): string | undefined {
  if (!state || !Array.isArray(state.routes) || state.routes.length === 0) return undefined;
  const index = typeof state.index === 'number' ? state.index : 0;
  return state.routes[index]?.name;
}

export function useLeaveAppTab(
  navigation: Pick<NavigationProp<ParamListBase>, 'getParent'>,
  tabName: keyof AppTabParamList,
  onLeave: () => void,
): void {
  const onLeaveRef = useRef(onLeave);
  useEffect(() => {
    onLeaveRef.current = onLeave;
  });

  useEffect(() => {
    const tabs = getAppTabsNavigation(navigation);
    if (!tabs) return undefined;

    let selected = selectedRouteName(tabs.getState());
    return tabs.addListener('state', event => {
      const next = selectedRouteName(event.data.state);
      if (next === undefined) return;
      const left = selected === tabName && next !== tabName;
      selected = next;
      if (left) onLeaveRef.current();
    });
  }, [navigation, tabName]);
}
