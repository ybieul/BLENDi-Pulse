// CP-D2 — Abas do topo do Pulse AI ("Pulse AI" | "Pantry Scanner") com o
// navegador real (TabRouter) dentro da mesma árvore do app: aba do app →
// pilha do Pulse AI → abas do topo. Telas de teste no lugar do chat e do
// Pantry para provar o que o navegador garante:
//   - alternar abas não perde o estado de nenhuma das duas;
//   - o Pantry só monta na primeira abertura;
//   - foco/desfoque: o Pantry recebe blur ao trocar de aba E ao sair da aba
//     Pulse AI do app (é o que desliga a câmera, CP-C3);
//   - os caminhos de pulseAiRoutes (Home, notificações, tutorial) chegam na
//     aba certa, com a origem da abertura nos params;
//   - Favoritos/Histórico continuam abrindo por cima das abas.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  createNavigationContainerRef,
  NavigationContainer,
  type NavigationProp,
  type ParamListBase,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { createPulseAITabNavigator, type PulseAITabBarRenderProps } from './PulseAITabNavigator';
import { pantryScannerRoute, pulseAiChatRoute } from './pulseAiRoutes';
import { buildScreenViewedProperties, readPantryOpenSource } from './screenViewTracking';
import { getAppTabsNavigation, getRootNavigation } from './navigationAncestors';
import { usePulseAITabsSceneTop } from './pulseAiTabsLayout';
import type { AppTabParamList, PulseAIStackParamList, PulseAITabParamList } from './types';

const AppTabs = createBottomTabNavigator<AppTabParamList>();
const Stack = createNativeStackNavigator<PulseAIStackParamList>();
const Tabs = createPulseAITabNavigator<PulseAITabParamList>();

const pantryEvents: string[] = [];
let pantryMounts = 0;
let backgroundMounts = 0;

// CP-D2a: fundo único do navegador (no app, o fundo do tema — CP-R9).
function TestBackground() {
  useEffect(() => {
    backgroundMounts += 1;
  }, []);
  return <View testID="test-background" />;
}

function renderTestBackground() {
  return <TestBackground />;
}

function ChatTestScreen({ navigation }: { navigation: NavigationProp<ParamListBase> }) {
  const [draft, setDraft] = useState(0);
  const sceneTop = usePulseAITabsSceneTop();
  return (
    <View>
      <Text testID="chat-draft">{`draft:${draft}`}</Text>
      <Text testID="chat-scene-top">{`sceneTop:${sceneTop}`}</Text>
      <Pressable accessibilityRole="button" onPress={() => setDraft((value) => value + 1)}>
        <Text>type</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Favorites')}>
        <Text>favorites</Text>
      </Pressable>
    </View>
  );
}

function PantryTestScreen({ navigation }: { navigation: NavigationProp<ParamListBase> }) {
  const [step, setStep] = useState('capture');
  const [focused, setFocused] = useState(() => navigation.isFocused());

  useEffect(() => {
    pantryMounts += 1;
  }, []);

  useEffect(() => {
    const offFocus = navigation.addListener('focus', () => {
      pantryEvents.push('focus');
      setFocused(true);
    });
    const offBlur = navigation.addListener('blur', () => {
      pantryEvents.push('blur');
      setFocused(false);
    });
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);

  return (
    <View>
      <Text testID="pantry-step">{`step:${step}`}</Text>
      <Text testID="pantry-camera">{focused ? 'camera:on' : 'camera:off'}</Text>
      <Pressable accessibilityRole="button" onPress={() => setStep('ingredients')}>
        <Text>confirm</Text>
      </Pressable>
    </View>
  );
}

function TestTabBar({ focusedRouteName, onSelectRoute }: PulseAITabBarRenderProps) {
  return (
    <View accessibilityRole="tablist">
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: focusedRouteName === 'PulseAIChat' }}
        onPress={() => onSelectRoute('PulseAIChat')}
      >
        <Text>tab-chat</Text>
      </Pressable>
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: focusedRouteName === 'PantryScanner' }}
        onPress={() => onSelectRoute('PantryScanner', { source: 'tab' })}
      >
        <Text>tab-pantry</Text>
      </Pressable>
    </View>
  );
}

function PulseAITabsTest() {
  return (
    <Tabs.Navigator
      initialRouteName="PulseAIChat"
      renderTabBar={(props) => <TestTabBar {...props} />}
      renderBackground={renderTestBackground}
    >
      <Tabs.Screen name="PulseAIChat" component={ChatTestScreen} />
      <Tabs.Screen name="PantryScanner" component={PantryTestScreen} />
    </Tabs.Navigator>
  );
}

function FavoritesTestScreen() {
  return <View testID="favorites-screen" />;
}

function PulseAIStackTest() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="PulseAITabs" component={PulseAITabsTest} />
      <Stack.Screen name="Favorites" component={FavoritesTestScreen} />
      <Stack.Screen name="ConversationHistory" component={FavoritesTestScreen} />
    </Stack.Navigator>
  );
}

function HomeTestScreen() {
  return <View testID="home-screen" />;
}

function renderApp() {
  const ref = createNavigationContainerRef<AppTabParamList>();
  render(
    <NavigationContainer ref={ref}>
      <AppTabs.Navigator screenOptions={{ headerShown: false }}>
        <AppTabs.Screen name="Home" component={HomeTestScreen} />
        <AppTabs.Screen name="PulseAI" component={PulseAIStackTest} />
        <AppTabs.Screen name="Blend" component={HomeTestScreen} />
      </AppTabs.Navigator>
    </NavigationContainer>,
  );
  return ref;
}

beforeEach(() => {
  pantryEvents.length = 0;
  pantryMounts = 0;
  backgroundMounts = 0;
});

describe('CP-D2 — abas do topo do Pulse AI', () => {
  it('alternar abas preserva o estado do chat e do Pantry; o Pantry só monta na primeira abertura', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pulseAiChatRoute()));

    expect(pantryMounts).toBe(0);
    fireEvent.press(screen.getByText('type'));
    fireEvent.press(screen.getByText('type'));
    expect(screen.getByTestId('chat-draft')).toHaveTextContent('draft:2');

    fireEvent.press(screen.getByText('tab-pantry'));
    expect(pantryMounts).toBe(1);
    fireEvent.press(screen.getByText('confirm'));
    expect(screen.getByTestId('pantry-step')).toHaveTextContent('step:ingredients');

    fireEvent.press(screen.getByText('tab-chat'));
    expect(screen.getByTestId('chat-draft', { includeHiddenElements: true })).toHaveTextContent('draft:2');

    fireEvent.press(screen.getByText('tab-pantry'));
    expect(screen.getByTestId('pantry-step')).toHaveTextContent('step:ingredients');
    expect(pantryMounts).toBe(1);
  });

  it('aba escondida sai da árvore de acessibilidade; a aba focada fica selecionada', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pulseAiChatRoute()));
    act(() => ref.navigate('PulseAI', pantryScannerRoute('home_card')));

    expect(screen.getByRole('tab', { name: 'tab-pantry' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'tab-chat' })).not.toBeSelected();
    // O chat continua montado, mas escondido do leitor de tela.
    expect(screen.queryByTestId('chat-draft')).toBeNull();
    expect(screen.getByTestId('chat-draft', { includeHiddenElements: true })).toBeTruthy();
  });

  it('câmera só ativa com a aba do Pantry visível: blur ao trocar de aba e ao sair da aba Pulse AI do app', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pantryScannerRoute('home_card')));
    expect(screen.getByTestId('pantry-camera')).toHaveTextContent('camera:on');

    fireEvent.press(screen.getByText('tab-chat'));
    expect(pantryEvents.at(-1)).toBe('blur');
    expect(screen.getByTestId('pantry-camera', { includeHiddenElements: true })).toHaveTextContent('camera:off');

    fireEvent.press(screen.getByText('tab-pantry'));
    expect(screen.getByTestId('pantry-camera')).toHaveTextContent('camera:on');

    act(() => ref.navigate('Home'));
    expect(pantryEvents.at(-1)).toBe('blur');
    expect(screen.getByTestId('pantry-camera', { includeHiddenElements: true })).toHaveTextContent('camera:off');

    act(() => ref.navigate('PulseAI'));
    expect(screen.getByTestId('pantry-camera')).toHaveTextContent('camera:on');
  });

  it('caminhos antigos chegam na aba certa: Home/notificação → Pantry (com origem), tutorial → chat', () => {
    const ref = renderApp();

    act(() => ref.navigate('PulseAI', pantryScannerRoute('deep_link')));
    let route = ref.getCurrentRoute();
    expect(route?.name).toBe('PantryScanner');
    expect(readPantryOpenSource(route)).toBe('deep_link');
    expect(route && buildScreenViewedProperties(route)).toEqual({ screen_name: 'PantryScanner', source: 'deep_link' });

    act(() => ref.navigate('PulseAI', pulseAiChatRoute({ prefilledMessage: 'oi' })));
    route = ref.getCurrentRoute();
    expect(route?.name).toBe('PulseAIChat');
    expect(route?.params).toEqual({ prefilledMessage: 'oi' });

    act(() => ref.navigate('PulseAI', pantryScannerRoute('daily_recipe')));
    expect(readPantryOpenSource(ref.getCurrentRoute())).toBe('daily_recipe');
  });

  it('toque na aba do Pantry leva a origem "tab"; Favoritos abre por cima das abas', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pulseAiChatRoute()));

    fireEvent.press(screen.getByText('tab-pantry'));
    expect(readPantryOpenSource(ref.getCurrentRoute())).toBe('tab');

    fireEvent.press(screen.getByText('tab-chat'));
    fireEvent.press(screen.getByText('favorites'));
    expect(ref.getCurrentRoute()?.name).toBe('Favorites');
    expect(screen.getByTestId('favorites-screen')).toBeTruthy();
  });

  it('toque na aba já focada não faz nada (nem repete a origem)', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pantryScannerRoute('home_card')));
    const before = pantryEvents.length;

    fireEvent.press(screen.getByText('tab-pantry'));
    expect(pantryEvents).toHaveLength(before);
    expect(readPantryOpenSource(ref.getCurrentRoute())).toBe('home_card');
  });
});

describe('CP-D2a — fundo único e medida do seletor', () => {
  it('um fundo só atrás do seletor e das telas: não remonta na troca de aba (não pisca) e não recebe toque', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pulseAiChatRoute()));
    expect(backgroundMounts).toBe(1);

    fireEvent.press(screen.getByText('tab-pantry'));
    fireEvent.press(screen.getByText('tab-chat'));
    fireEvent.press(screen.getByText('tab-pantry'));
    expect(backgroundMounts).toBe(1);
    expect(screen.getAllByTestId('test-background')).toHaveLength(1);

    const layer = screen.getByTestId('pulse-ai-tabs-background');
    expect(layer.props.pointerEvents).toBe('none');
  });

  it('as telas recebem a altura do seletor (offset do KeyboardAvoidingView); 0 antes da medida', () => {
    const ref = renderApp();
    act(() => ref.navigate('PulseAI', pulseAiChatRoute()));
    expect(screen.getByTestId('chat-scene-top')).toHaveTextContent('sceneTop:0');

    fireEvent(screen.getByTestId('pulse-ai-tab-bar-slot'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 117 } },
    });
    expect(screen.getByTestId('chat-scene-top')).toHaveTextContent('sceneTop:117');
  });
});

describe('CP-D2 — navegadores acima da tela sem contar níveis', () => {
  it('raiz = o navegador mais alto; abas do app = o ancestral que tem a rota Blend', () => {
    const root = { getParent: () => undefined, navigate: jest.fn(), getState: () => ({ routeNames: ['AppFlow', 'Upgrade'] }) };
    const appTabs = { getParent: () => root, navigate: jest.fn(), getState: () => ({ routeNames: ['Home', 'PulseAI', 'Blend'] }) };
    const stack = { getParent: () => appTabs, getState: () => ({ routeNames: ['PulseAITabs', 'Favorites'] }) };
    const tabs = { getParent: () => stack, getState: () => ({ routeNames: ['PulseAIChat', 'PantryScanner'] }) };
    const screenNavigation = { getParent: () => tabs };

    // Objetos parciais: só o que os helpers leem.
    expect(getRootNavigation(screenNavigation as never)).toBe(root);
    expect(getAppTabsNavigation(screenNavigation as never)).toBe(appTabs);
    expect(getAppTabsNavigation({ getParent: () => undefined } as never)).toBeUndefined();
  });
});
