// apps/mobile/src/navigation/pulseAiRoutes.ts
// CP-D2 — Caminho até cada aba do Pulse AI (aba do app → pilha → abas do topo).
//
// Um lugar só para montar o caminho aninhado: Home, notificações e tutorial
// usam estes helpers, então um nível novo no futuro muda só aqui.
import type { NavigatorScreenParams } from '@react-navigation/native';

import type { PantryScannerOpenSource, PulseAIStackParamList, PulseAITabParamList } from './types';

export type PulseAIRouteParams = NavigatorScreenParams<PulseAIStackParamList>;

/** Aba do chat ("Pulse AI"), com os params de hoje (mensagem pronta, conversa). */
export function pulseAiChatRoute(params?: PulseAITabParamList['PulseAIChat']): PulseAIRouteParams {
  return {
    screen: 'PulseAITabs',
    params: params ? { screen: 'PulseAIChat', params } : { screen: 'PulseAIChat' },
  };
}

/** Aba do Pantry Scanner; `source` vai para o evento pantry_scanner_opened. */
export function pantryScannerRoute(source: PantryScannerOpenSource): PulseAIRouteParams {
  return {
    screen: 'PulseAITabs',
    params: { screen: 'PantryScanner', params: { source } },
  };
}
