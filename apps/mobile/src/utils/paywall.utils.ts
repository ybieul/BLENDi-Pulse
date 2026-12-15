// CP-N2.3 — Abrir o paywall com a ORIGEM (gatilho do catálogo): a tela
// Upgrade manda paywall_viewed { trigger } uma vez ao abrir. Quem ainda
// navega sem gatilho (telas de antes) não manda o evento.

import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import { PLAN_PRO_REQUIRED_CODE, type PaywallTrigger } from '@blendi/shared';

import { getRootNavigation } from '../navigation/navigationAncestors';

export function openPaywall(navigation: NavigationProp<ParamListBase>, trigger: PaywallTrigger): void {
  getRootNavigation(navigation)?.navigate('Upgrade', { trigger });
}

/** O erro é o 403 de recurso só do Pro (assinatura venceu, por ex.)? */
export function isProRequiredError(error: unknown): boolean {
  const code = (error as { apiCode?: unknown } | null)?.apiCode;
  return typeof code === 'string' && code.trim().toLowerCase() === PLAN_PRO_REQUIRED_CODE;
}
