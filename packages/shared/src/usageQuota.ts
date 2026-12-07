// packages/shared/src/usageQuota.ts
// CP-N0.4 — Cotas do contador de calorias (UsageCounter na API): lista
// FECHADA de chaves e o período de cada uma. Fonte única para a API (que
// conta de forma atômica) e para o app (que mostra "2 de 3" e a renovação).
//
// O período fica preso à chave: a mesma chave contada como 'day' num lugar e
// 'week' em outro viraria dois contadores diferentes e o limite real dobraria.
// A API recusa um período diferente do daqui (usageQuota.service.ts).
//
// Limite do plano grátis: das constantes de planLimits.ts. O teto do Pro
// (uso justo) é decidido no bloco 5 — por isso não está aqui: quem chama
// decide o limite (o serviço de cota não lê o plano).

import {
  FREE_CLOSE_DAY_SHAKES_PER_WEEK,
  FREE_DIET_IMPORTS_TOTAL,
  FREE_FOOD_AI_PER_DAY,
  FREE_PHOTO_AI_PER_WEEK,
  FREE_TEXT_AI_PER_DAY,
} from './planLimits';

/** day = dia local da conta; week = semana de segunda a domingo (local); lifetime = vida da conta. */
export const USAGE_QUOTA_PERIODS = ['day', 'week', 'lifetime'] as const;
export type UsageQuotaPeriod = (typeof USAGE_QUOTA_PERIODS)[number];

export const USAGE_QUOTA_KEYS = ['food_ai', 'text_ai', 'photo_ai', 'diet_import', 'close_day_shake'] as const;
export type UsageQuotaKey = (typeof USAGE_QUOTA_KEYS)[number];

export interface UsageQuotaDefinition {
  period: UsageQuotaPeriod;
  /** Limite do plano grátis (planLimits.ts). */
  freeLimit: number;
}

export const USAGE_QUOTAS: Readonly<Record<UsageQuotaKey, UsageQuotaDefinition>> = {
  food_ai: { period: 'day', freeLimit: FREE_FOOD_AI_PER_DAY },
  text_ai: { period: 'day', freeLimit: FREE_TEXT_AI_PER_DAY },
  photo_ai: { period: 'week', freeLimit: FREE_PHOTO_AI_PER_WEEK },
  diet_import: { period: 'lifetime', freeLimit: FREE_DIET_IMPORTS_TOTAL },
  close_day_shake: { period: 'week', freeLimit: FREE_CLOSE_DAY_SHAKES_PER_WEEK },
};

export function isUsageQuotaKey(value: unknown): value is UsageQuotaKey {
  return typeof value === 'string' && (USAGE_QUOTA_KEYS as readonly string[]).includes(value);
}

/** periodKey da cota vitalícia (as outras usam a LocalDate do dia ou da segunda-feira). */
export const LIFETIME_PERIOD_KEY = 'lifetime';
