// apps/mobile/src/features/targets/model/targetsSaveError.ts
// CP-N3.4 — O que a tela Metas faz com cada resposta de erro do PUT
// /users/me/targets (decisões 6, 7, 8 e 9). Puro: recebe o erro do serviço.
//
//   409 targets/floor-confirmation-required → pergunta "Quer manter?" com o
//       piso (data.floorKcal) e reenvia com confirmFloor: true;
//   400 targets/minor-deficit-blocked       → explicação simples (menor de 18);
//   409 targets/diet-unavailable            → explicação pelo data.reason;
//   403 consent/health-data-declined        → só o modo app, com explicação;
//   sem rede / tempo esgotado               → mensagem própria (nada foi trocado);
//   o resto                                 → a chave i18n do erro.

import { TARGETS_ERROR_CODES } from '@blendi/shared';

import type { TranslationKey } from '../../../locales/i18n';
import { isDietServiceError } from '../../diet/api/dietServiceError';

/** Motivos do 409 diet-unavailable que a tela explica (o resto: texto genérico). */
export const DIET_UNAVAILABLE_REASONS = ['dietMissing', 'dietIncomplete', 'dietAboveCap'] as const;
export type DietUnavailableReason = (typeof DIET_UNAVAILABLE_REASONS)[number];

export type TargetsSaveError =
  | { kind: 'floorConfirmation'; floorKcal: number | null; calories: number | null }
  | { kind: 'minorBlocked' }
  | { kind: 'dietUnavailable'; reason: DietUnavailableReason | null }
  | { kind: 'consentDeclined' }
  | { kind: 'offline' }
  | { kind: 'timeout' }
  | { kind: 'other'; translationKey: TranslationKey };

function readNumber(data: unknown, key: string): number | null {
  const value = (data as Record<string, unknown> | null | undefined)?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readReason(data: unknown): DietUnavailableReason | null {
  const value = (data as Record<string, unknown> | null | undefined)?.reason;
  return DIET_UNAVAILABLE_REASONS.find(reason => reason === value) ?? null;
}

export function readTargetsSaveError(error: unknown): TargetsSaveError {
  if (!isDietServiceError(error)) return { kind: 'other', translationKey: 'errors.network_internal_server_error' };
  if (error.timedOut) return { kind: 'timeout' };
  if (error.isNetwork) return { kind: 'offline' };
  if (error.hasCode(TARGETS_ERROR_CODES.floorConfirmationRequired)) {
    return { kind: 'floorConfirmation', floorKcal: readNumber(error.data, 'floorKcal'), calories: readNumber(error.data, 'calories') };
  }
  if (error.hasCode(TARGETS_ERROR_CODES.minorDeficitBlocked)) return { kind: 'minorBlocked' };
  if (error.hasCode(TARGETS_ERROR_CODES.dietUnavailable)) return { kind: 'dietUnavailable', reason: readReason(error.data) };
  if (error.hasCode(TARGETS_ERROR_CODES.healthDataConsentDeclined)) return { kind: 'consentDeclined' };
  return { kind: 'other', translationKey: error.translationKey };
}

/** Texto do erro (o piso tem a própria confirmação e não passa por aqui). */
export function targetsSaveErrorKey(error: Exclude<TargetsSaveError, { kind: 'floorConfirmation' }>): TranslationKey {
  switch (error.kind) {
    case 'minorBlocked':
      return 'targets.errors.minorBlocked';
    case 'dietUnavailable':
      if (error.reason === 'dietMissing') return 'targets.errors.dietMissing';
      if (error.reason === 'dietIncomplete') return 'targets.errors.dietIncomplete';
      if (error.reason === 'dietAboveCap') return 'targets.errors.dietAboveCap';
      return 'targets.errors.dietUnavailable';
    case 'consentDeclined':
      return 'targets.errors.consentDeclined';
    case 'offline':
      return 'targets.errors.offline';
    case 'timeout':
      return 'targets.errors.timeout';
    case 'other':
      return error.translationKey;
  }
}
