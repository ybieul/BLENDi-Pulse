// apps/mobile/src/navigation/screenViewTracking.ts
// CP-D2 — Propriedades do screen_viewed (listener central em App.tsx).
//
// A abertura do Pantry Scanner continua sendo o mesmo evento de sempre
// (screen_viewed com screen_name 'PantryScanner'); o CP-D2 só acrescenta a
// origem (`source`), que vem no param da rota (tab, home_card, daily_recipe,
// deep_link). O param é de uso único: o App.tsx limpa depois de registrar,
// para a próxima volta à aba (ex.: sair para a Home e voltar) não repetir a
// origem antiga. Nenhum dado pessoal.
import { isAnalyticsScreenName, type AnalyticsEventProperties } from '@blendi/shared';

import type { PantryScannerOpenSource } from './types';

const PANTRY_OPEN_SOURCES: ReadonlySet<string> = new Set<PantryScannerOpenSource>([
  'tab',
  'home_card',
  'daily_recipe',
  'deep_link',
]);

export function isPantryScannerOpenSource(value: unknown): value is PantryScannerOpenSource {
  return typeof value === 'string' && PANTRY_OPEN_SOURCES.has(value);
}

interface TrackedRoute {
  name: string;
  params?: object;
}

/** Origem pendente da abertura do Pantry (param `source` da rota), se houver. */
export function readPantryOpenSource(route: TrackedRoute | undefined): PantryScannerOpenSource | undefined {
  if (route?.name !== 'PantryScanner' || !route.params) {
    return undefined;
  }

  const source: unknown = (route.params as { source?: unknown }).source;
  return isPantryScannerOpenSource(source) ? source : undefined;
}

/**
 * Propriedades do screen_viewed. CP-N0.4: null se a tela não está no
 * catálogo de eventos do shared (ANALYTICS_SCREEN_NAMES) — o evento sairia
 * sem screen_name.
 */
export function buildScreenViewedProperties(
  route: TrackedRoute,
): AnalyticsEventProperties<'screen_viewed'> | null {
  if (!isAnalyticsScreenName(route.name)) {
    return null;
  }

  const source = readPantryOpenSource(route);
  return source ? { screen_name: route.name, source } : { screen_name: route.name };
}
