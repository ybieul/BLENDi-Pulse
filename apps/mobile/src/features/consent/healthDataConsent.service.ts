// apps/mobile/src/features/consent/healthDataConsent.service.ts
// CP-N3.4 (decisão 8) — Consentimento de dados de saúde: POST
// /users/me/consents/health-data {status, version} → {healthDataConsent,
// cleared}. A versão é SEMPRE a do shared (HEALTH_DATA_CONSENT_VERSION): o
// texto da tela é o daquela versão.
//
// Depois do aceite do servidor: o perfil em memória ganha a resposta (e
// healthDataConsentRequired false — o ramo do RootNavigator some), e as
// queries são refeitas: a recusa limpa o corpo e volta as metas ao padrão
// no servidor, e todas as telas de metas/dia/histórico precisam reler.
// Nada aqui vai para log nem analytics além do status (nunca valores).

import {
  HEALTH_DATA_CONSENT_VERSION,
  healthDataConsentResponseSchema,
  type HealthDataConsentState,
  type HealthDataConsentStatus,
} from '@blendi/shared';

import { api } from '../../config/api';
import { queryClient } from '../../config/queryClient';
import { trackEvent } from '../../services/analytics.service';
import { mapCurrentUserProfile, type CurrentUserProfileResponse } from '../../services/auth.service';
import { useAuthStore } from '../../store/auth.store';

export const HEALTH_DATA_CONSENT_ROUTE = '/users/me/consents/health-data';

export interface HealthDataConsentResult {
  healthDataConsent: HealthDataConsentState;
  /** Nomes dos campos limpos pela recusa (nunca valores). */
  cleared: string[];
}

/** Só o POST (sem efeito no app). Lança o erro do axios. */
export async function postHealthDataConsent(status: HealthDataConsentStatus): Promise<HealthDataConsentResult> {
  const response = await api.post<{ success: true; data: unknown }>(HEALTH_DATA_CONSENT_ROUTE, {
    status,
    version: HEALTH_DATA_CONSENT_VERSION,
  });
  const parsed = healthDataConsentResponseSchema.safeParse(response.data?.data);
  if (parsed.success) return parsed.data;
  // Resposta fora do formato (API diferente): o servidor aceitou; o app
  // guarda o que mandou, sem inventar o resto.
  const now = new Date().toISOString();
  return {
    healthDataConsent: { status, version: HEALTH_DATA_CONSENT_VERSION, at: now, changedAt: null, previousStatus: null },
    cleared: [],
  };
}

/** Perfil em memória com a resposta e queries refeitas (melhor esforço). */
export async function applyHealthDataConsentResult(result: HealthDataConsentResult): Promise<void> {
  const store = useAuthStore.getState();
  store.updateUserProfile({ healthDataConsent: result.healthDataConsent, healthDataConsentRequired: false });

  // As metas e o corpo mudaram no servidor (recusa) ou podem mudar (aceite):
  // tudo que depende do perfil é relido.
  try {
    await queryClient.invalidateQueries();
  } catch {
    // Melhor esforço: as telas releem na próxima abertura.
  }

  if (result.healthDataConsent.status === 'declined') {
    try {
      const response = await api.get<CurrentUserProfileResponse>('/users/me');
      const user = mapCurrentUserProfile(response.data.data.user);
      if (useAuthStore.getState().user?.id === user.id) useAuthStore.getState().updateUserProfile(user);
    } catch {
      // O perfil volta no próximo GET /users/me.
    }
  }
}

/** POST + efeitos no app. Lança se o POST falhar (a tela mostra o erro). */
export async function submitHealthDataConsent(status: HealthDataConsentStatus): Promise<HealthDataConsentResult> {
  const result = await postHealthDataConsent(status);
  // PostHog (portão e Perfil → Privacidade): só depois de gravar, só o status.
  trackEvent('health_data_consent_answered', { status });
  await applyHealthDataConsentResult(result);
  return result;
}
