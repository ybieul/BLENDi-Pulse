// apps/mobile/src/navigation/PulseAINavigator.tsx
// Pilha do Pulse AI. CP-D2: a primeira tela são as abas do topo ("Pulse AI" |
// "Pantry Scanner", PulseAITabNavigator); Favoritos e Histórico abrem por
// cima delas, como antes.
// CP-D2a: um fundo só atrás do navegador inteiro (seletor + telas); as
// duas telas e o seletor são transparentes.
// CP-R9 (decisão 2): a Aurora saiu; o fundo é o do tema com o brilho do kit
// (ScreenGlow), como nas outras telas. A Aurora fica só nos compartilháveis.

import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { PulseAIScreen } from '../screens/PulseAIScreen';
import { FavoritesListScreen as FavoritesScreen } from '../screens/FavoritesListScreen';
import { PantryScannerScreen } from '../screens/PantryScannerScreen';
import { ConversationHistoryScreen } from '../screens/ConversationHistoryScreen';
import { PulseAITabBar, type PulseAITabKey } from '../components/pulseAi/PulseAITabBar';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { useColors } from '../hooks/useColors';
import { usePantryScanStatus } from '../hooks/usePantryScanStatus';
import { createPulseAITabNavigator, type PulseAITabBarRenderProps } from './PulseAITabNavigator';
import type { PulseAIStackParamList, PulseAITabParamList } from './types';

const Stack = createNativeStackNavigator<PulseAIStackParamList>();
const Tabs = createPulseAITabNavigator<PulseAITabParamList>();

const TAB_ROUTES: Record<PulseAITabKey, keyof PulseAITabParamList> = {
  chat: 'PulseAIChat',
  pantry: 'PantryScanner',
};

function PulseAITabBarConnected({ focusedRouteName, onSelectRoute }: PulseAITabBarRenderProps) {
  const { remaining } = usePantryScanStatus();
  // Toque na aba do Pantry: a abertura entra no analytics com a origem 'tab'
  // (o Pantry registra pantry_scanner_opened ao ficar focado com `source`).
  const handleSelect = useCallback(
    (tab: PulseAITabKey) => {
      if (tab === 'pantry') {
        const params: PulseAITabParamList['PantryScanner'] = { source: 'tab' };
        onSelectRoute(TAB_ROUTES.pantry, params);
        return;
      }
      onSelectRoute(TAB_ROUTES.chat);
    },
    [onSelectRoute],
  );

  return (
    <PulseAITabBar
      activeTab={focusedRouteName === TAB_ROUTES.pantry ? 'pantry' : 'chat'}
      onSelect={handleSelect}
      pantryScansRemaining={remaining}
    />
  );
}

function renderTabBar(props: PulseAITabBarRenderProps) {
  return <PulseAITabBarConnected {...props} />;
}

function PulseAIBackground() {
  const colors = useColors();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background.primary }]}>
      <ScreenGlow />
    </View>
  );
}

function renderBackground() {
  return <PulseAIBackground />;
}

function PulseAITabs() {
  return (
    <Tabs.Navigator
      initialRouteName="PulseAIChat"
      renderTabBar={renderTabBar}
      renderBackground={renderBackground}
    >
      <Tabs.Screen name="PulseAIChat" component={PulseAIScreen} />
      <Tabs.Screen name="PantryScanner" component={PantryScannerScreen} />
    </Tabs.Navigator>
  );
}

export function PulseAINavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="PulseAITabs" component={PulseAITabs} />
      <Stack.Screen name="Favorites" component={FavoritesScreen} />
      <Stack.Screen name="ConversationHistory" component={ConversationHistoryScreen} />
    </Stack.Navigator>
  );
}
