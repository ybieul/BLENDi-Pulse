// CP-N2.3a — Bug 2 do teste do bloco 2 no aparelho (16/12): criar/abrir lista
// de compras voltava para o segmento Dia. Com os navegadores REAIS (pilha
// raiz → abas do app → pilha do Diário), o DiaryScreen real e as telas dos
// segmentos no lugar (só botões que navegam como as de verdade):
//   - abrir uma tela da pilha do Diário (lista, Gerenciar stack) ou por cima
//     (Relatório, Upgrade) e voltar mantém o segmento;
//   - só trocar de ABA volta para Dia e confirma o apagar pendente.
// CP-N3.2: o segmento Listas virou índice (Minha dieta, Meus alimentos,
// Refeições salvas + as listas de compras logo abaixo). As entradas abrem
// rotas da pilha do Diário — voltar delas também mantém Listas.
import { Pressable, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import {
  createNavigationContainerRef,
  NavigationContainer,
  type NavigationProp,
  type ParamListBase,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

jest.mock('../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));
jest.mock('../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const React = require('react') as typeof import('react');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const frame = { x: 0, y: 0, width: 390, height: 844 };
  return {
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaInsetsContext: React.createContext(insets),
    SafeAreaFrameContext: React.createContext(frame),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: { insets, frame },
  };
});
jest.mock('../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
// Ícones carregam a fonte fora do act (só ruído no console).
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../features/tutorial/TutorialAnchor', () => ({
  TutorialAnchor: ({ children }: { children: import('react').ReactNode }) => children,
}));
const mockFlush = jest.fn(() => Promise.resolve());
jest.mock('../features/diary/diaryUndo', () => ({
  bindDiaryUndoQueryClient: jest.fn(),
  flushDiaryDeletions: () => mockFlush(),
}));
// Telas dos segmentos: só os caminhos de navegação de verdade.
jest.mock('../components/diary/DiaryDayView', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  return {
    DiaryDayView: ({ onManageStack, onOpenPaywall }: { onManageStack: () => void; onOpenPaywall: () => void }) => (
      <RN.View testID="day-view">
        <RN.Pressable testID="open-manage-stack" onPress={onManageStack} />
        <RN.Pressable testID="open-copy-paywall" onPress={onOpenPaywall} />
      </RN.View>
    ),
  };
});
jest.mock('./HistoryScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  return { HistoryScreen: ({ header }: { header: import('react').ReactNode }) => <RN.View testID="progress-view">{header}</RN.View> };
});
// CP-N3.2 — dados do índice de Listas (sem rede).
jest.mock('../hooks/useIsPro', () => ({ useIsPro: () => false }));
jest.mock('../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatShortDate: (date: string) => date }) }));
jest.mock('../features/diet/hooks/useDietPlan', () => ({ useDietPlan: () => ({ data: null }) }));
jest.mock('../features/diet/hooks/useUserFoods', () => ({ useUserFoodsCount: () => ({ data: 3 }) }));
jest.mock('../features/diet/hooks/useSavedMeals', () => ({ useSavedMealsCount: () => ({ data: 1 }) }));
jest.mock('./ShoppingListsScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- idem
  const { getRootNavigation } = require('../navigation/navigationAncestors') as typeof import('../navigation/navigationAncestors');
  return {
    // Como a tela real: abrir/criar → ShoppingListDetail na pilha do Diário;
    // limite do plano grátis → Upgrade na raiz.
    ShoppingListsScreen: ({ navigation }: { navigation: import('@react-navigation/native').NavigationProp<import('@react-navigation/native').ParamListBase> }) => (
      <RN.View testID="lists-view">
        <RN.Pressable testID="open-list" onPress={() => navigation.navigate('ShoppingListDetail', { listId: 'l1' })} />
        <RN.Pressable testID="create-list" onPress={() => navigation.navigate('ShoppingListDetail', { listId: 'nova' })} />
        <RN.Pressable testID="lists-upgrade" onPress={() => getRootNavigation(navigation)?.navigate('Upgrade', { trigger: 'quota_exhausted' })} />
      </RN.View>
    ),
  };
});

import { DiaryScreen } from './DiaryScreen';

// O React Query avisa os componentes num setTimeout(0) — fora do act() (aviso
// "not wrapped in act" intermitente). Aqui, avisa na hora.
notifyManager.setScheduler(callback => callback());

function BackScreen({ navigation, testID }: { navigation: NavigationProp<ParamListBase>; testID: string }) {
  return (
    <View testID={testID}>
      <Pressable testID={`${testID}-back`} onPress={() => navigation.goBack()}>
        <Text>voltar</Text>
      </Pressable>
    </View>
  );
}

const Root = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();
const Track = createNativeStackNavigator();

function TrackStack() {
  return (
    <Track.Navigator screenOptions={{ headerShown: false }}>
      <Track.Screen name="TrackMain" component={DiaryScreen as never} />
      <Track.Screen name="ShoppingListDetail">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="list-detail" />}</Track.Screen>
      <Track.Screen name="ManageStack">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="manage-stack" />}</Track.Screen>
      {/* CP-N3.2 — rotas da dieta abertas pelo índice. */}
      <Track.Screen name="DietPlan">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="diet-plan" />}</Track.Screen>
      <Track.Screen name="UserFoods">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="user-foods" />}</Track.Screen>
      <Track.Screen name="SavedMeals">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="saved-meals" />}</Track.Screen>
    </Track.Navigator>
  );
}

function AppTabs() {
  return (
    // Sem a barra (só os ícones dela, que carregam a fonte fora do act).
    <Tabs.Navigator screenOptions={{ headerShown: false }} initialRouteName="Track" tabBar={() => null}>
      <Tabs.Screen name="Home">{() => <View testID="home-tab" />}</Tabs.Screen>
      <Tabs.Screen name="Blend">{() => <View testID="blend-tab" />}</Tabs.Screen>
      <Tabs.Screen name="Track" component={TrackStack} />
    </Tabs.Navigator>
  );
}

const navigationRef = createNavigationContainerRef<ParamListBase>();

function renderApp() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <NavigationContainer ref={navigationRef}>
        <Root.Navigator screenOptions={{ headerShown: false }}>
          <Root.Screen name="AppFlow" component={AppTabs} />
          <Root.Screen name="Upgrade">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="upgrade" />}</Root.Screen>
          <Root.Screen name="WeeklyReport">{(props: { navigation: NavigationProp<ParamListBase> }) => <BackScreen navigation={props.navigation} testID="weekly-report" />}</Root.Screen>
        </Root.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const selected = (segment: 'day' | 'progress' | 'lists') =>
  (screen.getByTestId(`diary-segment-${segment}`, { includeHiddenElements: true }).props as { accessibilityState?: { selected?: boolean } })
    .accessibilityState?.selected;

function goToTab(name: 'Home' | 'Blend' | 'Track') {
  act(() => {
    navigationRef.navigate('AppFlow', { screen: name });
  });
}

beforeEach(() => {
  mockFlush.mockClear();
});

describe('CP-N2.3a — segmento do Diário só volta para Dia ao trocar de aba', () => {
  it('Listas → abrir lista → voltar = continua em Listas (sem confirmar o apagar)', () => {
    renderApp();
    press('diary-segment-lists');
    press('open-list');
    expect(screen.getByTestId('list-detail')).toBeTruthy();

    press('list-detail-back');

    expect(selected('lists')).toBe(true);
    expect(screen.getByTestId('lists-view')).toBeTruthy();
    expect(mockFlush).not.toHaveBeenCalled();
  });

  it('Listas → criar lista → voltar = Listas', () => {
    renderApp();
    press('diary-segment-lists');
    press('create-list');
    press('list-detail-back');
    expect(selected('lists')).toBe(true);
  });

  it('Listas → Upgrade (limite) → voltar = Listas', () => {
    renderApp();
    press('diary-segment-lists');
    press('lists-upgrade');
    expect(screen.getByTestId('upgrade')).toBeTruthy();
    press('upgrade-back');
    expect(selected('lists')).toBe(true);
  });

  it('Dia → Gerenciar stack → voltar = Dia; Dia → cadeado de copiar (Upgrade) → voltar = Dia', () => {
    renderApp();
    press('open-manage-stack');
    expect(screen.getByTestId('manage-stack')).toBeTruthy();
    press('manage-stack-back');
    expect(selected('day')).toBe(true);
    press('open-copy-paywall');
    press('upgrade-back');
    expect(selected('day')).toBe(true);
  });

  it('Progresso → Relatório semanal → voltar = Progresso', () => {
    renderApp();
    press('diary-segment-progress');
    press('diary-weekly-report');
    expect(screen.getByTestId('weekly-report')).toBeTruthy();
    press('weekly-report-back');
    expect(selected('progress')).toBe(true);
  });

  it('Listas → aba Home → voltar ao Diário = Dia, e o apagar pendente é confirmado', () => {
    renderApp();
    press('diary-segment-lists');

    goToTab('Home');
    expect(mockFlush).toHaveBeenCalledTimes(1);
    goToTab('Track');

    expect(selected('day')).toBe(true);
  });

  it('trocar de aba com o detalhe da lista aberto: confirma o apagar; na volta, o detalhe e depois Listas', () => {
    renderApp();
    press('diary-segment-lists');
    press('open-list');

    goToTab('Blend');
    expect(mockFlush).toHaveBeenCalledTimes(1);
    goToTab('Track');

    expect(screen.getByTestId('list-detail')).toBeTruthy();
    press('list-detail-back');
    expect(selected('lists')).toBe(true);
  });

  it('CP-N3.2 — Listas → Minha dieta / Meus alimentos / Refeições salvas → voltar = Listas', () => {
    renderApp();
    press('diary-segment-lists');
    expect(screen.getByTestId('lists-index')).toBeTruthy();
    expect(screen.getByTestId('lists-view')).toBeTruthy();

    for (const [entry, target] of [
      ['lists-entry-diet', 'diet-plan'],
      ['lists-entry-user-foods', 'user-foods'],
      ['lists-entry-saved-meals', 'saved-meals'],
    ] as const) {
      press(entry);
      expect(screen.getByTestId(target)).toBeTruthy();
      press(`${target}-back`);
      expect(selected('lists')).toBe(true);
      expect(screen.getByTestId('lists-index')).toBeTruthy();
    }
    expect(mockFlush).not.toHaveBeenCalled();
  });

  it('CP-N3.2 — trocar de aba com a Minha dieta aberta: na volta, a Minha dieta e depois Listas', () => {
    renderApp();
    press('diary-segment-lists');
    press('lists-entry-diet');

    goToTab('Home');
    goToTab('Track');

    expect(screen.getByTestId('diet-plan')).toBeTruthy();
    press('diet-plan-back');
    expect(selected('lists')).toBe(true);
  });
});
