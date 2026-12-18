// apps/api/src/utils/targetProfile.utils.ts
// CP-N3.4 — Campos novos do usuário (modo de meta, onboarding no servidor,
// consentimento de dados de saúde, aviso único) num lugar SÓ, espalhados em
// TODOS os serializadores do usuário (C8): GET /users/me
// (serializeUserProfile), resposta do PATCH /users/me, auth
// (register/login/refresh), Google, Apple e compra. Formato:
// userProfileTargetsFieldsSchema do shared (todos opcionais — builds antigos
// e o cache guardado continuam válidos).
//
// onboardingStatus (decisão 10):
// • completed — onboardingCompletedAt gravado;
// • pending — null EXPLÍCITO (conta criada pelo servidor depois do CP-N3.4,
//   ainda sem concluir);
// • unknown — campo AUSENTE (conta antiga): o app NUNCA manda para o
//   onboarding por isso (usa a marca do aparelho).
//
// healthDataConsentRequired: sem resposta OU versão anterior à atual
// (HEALTH_DATA_CONSENT_VERSION) → o app mostra a tela.
//
// Nada daqui vai para log.

import {
  DEFAULT_DIET_TARGETS_BASIS,
  DEFAULT_TARGET_MODE,
  HEALTH_DATA_CONSENT_VERSION,
  isRealBirthDate,
  type HealthDataConsentState,
  type OnboardingStatus,
  type UserProfileTargetsFields,
} from '@blendi/shared';

import type { IUserHealthDataConsent, IUserTargetNotice } from '../models/User';

export interface TargetProfileSource {
  targetMode?: UserProfileTargetsFields['targetMode'] | null;
  dietTargetsBasis?: UserProfileTargetsFields['dietTargetsBasis'] | null;
  planFollowing?: UserProfileTargetsFields['planFollowing'];
  onboardingCompletedAt?: Date | string | null;
  healthDataConsent?: IUserHealthDataConsent | null;
  targetNotice?: IUserTargetNotice | null;
  hasRealBodyProfile?: boolean | null;
  birthDateSetAt?: Date | string | null;
}

const iso = (value: Date | string) => new Date(value).toISOString();

export function onboardingStatusOf(user: Pick<TargetProfileSource, 'onboardingCompletedAt'>): OnboardingStatus {
  if (user.onboardingCompletedAt === undefined) return 'unknown';
  if (user.onboardingCompletedAt === null) return 'pending';
  return 'completed';
}

export function serializeHealthDataConsent(consent: IUserHealthDataConsent | null | undefined): HealthDataConsentState | null {
  if (!consent) return null;
  return {
    status: consent.status,
    version: consent.version,
    at: iso(consent.at),
    changedAt: consent.changedAt ? iso(consent.changedAt) : null,
    previousStatus: consent.previousStatus ?? null,
  };
}

export function isHealthDataConsentRequired(consent: IUserHealthDataConsent | null | undefined): boolean {
  return !consent || consent.version < HEALTH_DATA_CONSENT_VERSION;
}

/** Os campos do CP-N3.4 de qualquer resposta com o usuário. */
export function serializeTargetProfileFields(user: TargetProfileSource): UserProfileTargetsFields {
  const status = onboardingStatusOf(user);
  return {
    targetMode: user.targetMode ?? DEFAULT_TARGET_MODE,
    dietTargetsBasis: user.dietTargetsBasis ?? DEFAULT_DIET_TARGETS_BASIS,
    planFollowing: user.planFollowing ?? null,
    onboardingStatus: status,
    onboardingCompletedAt: status === 'completed' ? iso(user.onboardingCompletedAt as Date | string) : null,
    healthDataConsent: serializeHealthDataConsent(user.healthDataConsent),
    healthDataConsentRequired: isHealthDataConsentRequired(user.healthDataConsent),
    targetNotice: user.targetNotice?.code ?? null,
    birthDateIsReal: isRealBirthDate(user),
  };
}
