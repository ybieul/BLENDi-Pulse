// apps/mobile/src/navigation/PulseAINavigator.tsx
// Pilha do Pulse AI. CP-D2: a primeira tela são as abas do topo ("Pulse AI" |
// "Pantry Scanner", PulseAITabNavigator); Favoritos e Histórico abrem por
// cima delas, como antes.
// CP-D2a: a Aurora fica atrás do navegador inteiro (seletor + telas); as
// duas telas e o seletor são transparentes.

import { useCallback } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { PulseAIScreen } from '../screens/PulseAIScreen';
import { FavoritesListScreen as FavoritesScreen } from '../screens/FavoritesListScreen';
import { PantryScannerScreen } from '../screens/PantryScannerScreen';
import { ConversationHistoryScreen } from '../screens/ConversationHistoryScreen';
import { PulseAITabBar, type PulseAITabKey } from '../components/pulseAi/PulseAITabBar';
import { AuroraBackground } from '../components/ui/AuroraBackground';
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

function renderBackground() {
  return <AuroraBackground intensity="reduced" />;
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
