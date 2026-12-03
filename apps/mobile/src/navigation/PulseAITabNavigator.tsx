// apps/mobile/src/navigation/PulseAITabNavigator.tsx
// CP-D2 — Abas do topo do Pulse AI: "Pulse AI" (chat) | "Pantry Scanner".
//
// Por que um navegador (TabRouter do @react-navigation/native, já instalado)
// e não um seletor de estado dentro de uma tela:
// - cada aba continua sendo uma ROTA (PulseAIChat, PantryScanner): deep links,
//   notificações, Home e tutorial chegam na aba certa só pelo nome;
// - a aba tem foco/desfoque de verdade: o Pantry continua desligando a
//   câmera pelo blur (CP-C3), inclusive quando a aba Pulse AI inteira perde o
//   foco (o blur desce para a aba focada);
// - o voltar do Android na aba do Pantry volta para o chat (backBehavior
//   firstRoute) em vez de sair do Pulse AI.
// Sem biblioteca nova: o material-top-tabs pediria react-native-pager-view
// (módulo nativo) só para um seletor de duas posições.
//
// Estado preservado: a tela de uma aba monta na primeira vez que fica focada
// (o Pantry não liga nada antes de alguém abrir) e depois só é escondida
// (display none), nunca desmontada. Escondida, sai da árvore de
// acessibilidade.
//
// CP-D2a — Fundo e medidas:
// - `renderBackground` desenha UM fundo atrás do seletor e das duas telas
//   (o seletor e as telas são transparentes). Sem emenda de cor entre o
//   seletor e a tela, e a troca de aba não remonta o fundo (não pisca).
// - A altura do seletor vai para as telas por PulseAITabsSceneTopContext
//   (ver pulseAiTabsLayout.ts: KeyboardAvoidingView dentro de uma aba).
import { useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  createNavigatorFactory,
  TabActions,
  TabRouter,
  useNavigationBuilder,
  type DefaultNavigatorOptions,
  type NavigationProp,
  type NavigatorTypeBagBase,
  type ParamListBase,
  type StaticConfig,
  type TabActionHelpers,
  type TabNavigationState,
  type TabRouterOptions,
  type TypedNavigator,
} from '@react-navigation/native';

import { PulseAITabsSceneTopContext } from './pulseAiTabsLayout';

export type PulseAITabsNavigationOptions = Record<string, never>;

export type PulseAITabsEventMap = {
  tabPress: { data: undefined; canPreventDefault: true };
};

export type PulseAITabsNavigationProp<
  ParamList extends ParamListBase,
  RouteName extends keyof ParamList = keyof ParamList,
  NavigatorID extends string | undefined = undefined,
> = NavigationProp<
  ParamList,
  RouteName,
  NavigatorID,
  TabNavigationState<ParamList>,
  PulseAITabsNavigationOptions,
  PulseAITabsEventMap
> &
  TabActionHelpers<ParamList>;

export interface PulseAITabBarRenderProps {
  /** Nome da rota focada. */
  focusedRouteName: string;
  /**
   * Troca de aba (emite tabPress; não faz nada se a aba já está focada).
   * `params` vão para a rota da aba (ex.: a origem da abertura do Pantry).
   */
  onSelectRoute: (routeName: string, params?: object) => void;
}

type PulseAITabNavigatorProps = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  TabNavigationState<ParamListBase>,
  PulseAITabsNavigationOptions,
  PulseAITabsEventMap,
  PulseAITabsNavigationProp<ParamListBase>
> &
  TabRouterOptions & {
    renderTabBar: (props: PulseAITabBarRenderProps) => ReactNode;
    /** Fundo único atrás do seletor e das telas (posicionado em absoluteFill). */
    renderBackground?: () => ReactNode;
  };

function PulseAITabNavigatorView({
  id,
  initialRouteName,
  backBehavior = 'firstRoute',
  children,
  screenListeners,
  screenOptions,
  renderTabBar,
  renderBackground,
}: PulseAITabNavigatorProps) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    PulseAITabsNavigationOptions,
    PulseAITabsEventMap
  >(TabRouter, {
    id,
    initialRouteName,
    backBehavior,
    children,
    screenListeners,
    screenOptions,
  });

  const focusedRoute = state.routes[state.index];
  // Abas já abertas uma vez ficam montadas (estado preservado). Atualizado
  // no render (padrão "estado derivado" do React), sem efeito extra.
  const [loadedKeys, setLoadedKeys] = useState<string[]>([focusedRoute.key]);
  if (!loadedKeys.includes(focusedRoute.key)) {
    setLoadedKeys([...loadedKeys, focusedRoute.key]);
  }

  const [sceneTop, setSceneTop] = useState(0);
  const handleTabBarLayout = useCallback((event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    setSceneTop((current) => (current === height ? current : height));
  }, []);

  const handleSelectRoute = (routeName: string, params?: object) => {
    const route = state.routes.find((item) => item.name === routeName);
    if (!route || route.key === focusedRoute.key) {
      return;
    }

    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (event.defaultPrevented) {
      return;
    }

    navigation.dispatch({ ...TabActions.jumpTo(route.name, params), target: state.key });
  };

  return (
    <NavigationContent>
      <View style={styles.root}>
        {renderBackground ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="pulse-ai-tabs-background">
            {renderBackground()}
          </View>
        ) : null}
        <View onLayout={handleTabBarLayout} testID="pulse-ai-tab-bar-slot">
          {renderTabBar({ focusedRouteName: focusedRoute.name, onSelectRoute: handleSelectRoute })}
        </View>
        <PulseAITabsSceneTopContext.Provider value={sceneTop}>
          <View style={styles.scenes}>
            {state.routes.map((route) => {
              const isFocused = route.key === focusedRoute.key;
              if (!isFocused && !loadedKeys.includes(route.key)) {
                return null;
              }

              return (
                <View
                  key={route.key}
                  style={[StyleSheet.absoluteFill, !isFocused && styles.hidden]}
                  accessibilityElementsHidden={!isFocused}
                  importantForAccessibility={isFocused ? 'auto' : 'no-hide-descendants'}
                  pointerEvents={isFocused ? 'auto' : 'none'}
                  testID={`pulse-ai-tab-scene-${route.name}`}
                >
                  {descriptors[route.key].render()}
                </View>
              );
            })}
          </View>
        </PulseAITabsSceneTopContext.Provider>
      </View>
    </NavigationContent>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scenes: { flex: 1 },
  hidden: { display: 'none' },
});

export function createPulseAITabNavigator<
  const ParamList extends ParamListBase,
  const NavigatorID extends string | undefined = string | undefined,
  const TypeBag extends NavigatorTypeBagBase = {
    ParamList: ParamList;
    NavigatorID: NavigatorID;
    State: TabNavigationState<ParamList>;
    ScreenOptions: PulseAITabsNavigationOptions;
    EventMap: PulseAITabsEventMap;
    NavigationList: {
      [RouteName in keyof ParamList]: PulseAITabsNavigationProp<ParamList, RouteName, NavigatorID>;
    };
    Navigator: typeof PulseAITabNavigatorView;
  },
  const Config extends StaticConfig<TypeBag> = StaticConfig<TypeBag>,
>(config?: Config): TypedNavigator<TypeBag, Config> {
  // Mesmo padrão do createBottomTabNavigator; o factory não carrega o TypeBag.
  return createNavigatorFactory(PulseAITabNavigatorView)(config) as TypedNavigator<TypeBag, Config>;
}
