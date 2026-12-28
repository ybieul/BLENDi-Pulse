// CP-N2.1 — Conferência do cache restaurado do aparelho.
//
// Ao reabrir o app, cada query guardada (PERSISTABLE_QUERY_KEYS) é conferida
// pelo schema do shared da resposta que ela guarda. Dado de formato velho ou
// quebrado é descartado SÓ naquela query (o resto do cache fica) e o PostHog
// fica sabendo com contexto fechado: a raiz da chave — nunca os dados, nem a
// chave inteira (que pode ter data).
//
// `null` = a resposta ainda não tem schema no shared; a query é restaurada
// como antes (protegida só pela versão, CACHE_SCHEMA_VERSION). O teste
// persistedQueryValidation.test.ts obriga toda chave persistida a estar aqui.

import type { PersistedClient } from '@tanstack/query-persist-client-core';
import {
  blendHistorySchema,
  dailyMissionSchema,
  dietDaySchema,
  dietPlanSchema,
  savedMealListResponseSchema,
  userFoodListResponseSchema,
  userFoodSchema,
  hydrationHistorySchema,
  nutritionDaySchema,
  nutritionHistorySchema,
  supplementHistorySchema,
  userProfileResponseSchema,
  weeklyReportDatesSchema,
  weeklyReportResponseSchema,
} from '@blendi/shared';

import type { PERSISTABLE_QUERY_KEYS } from './cache.config';
import { reportAppError } from '../services/errorReporting';

type PersistableRoot = (typeof PERSISTABLE_QUERY_KEYS)[number];

/** Confere o dado guardado; true = formato atual. */
type PersistedDataCheck = (data: unknown) => boolean;

interface SafeParser {
  safeParse: (data: unknown) => { success: boolean };
}

function matches(schema: SafeParser): PersistedDataCheck {
  return data => schema.safeParse(data).success;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A mesma raiz guarda a resposta simples ou a paginada de useInfiniteQuery
 * ({ pages: T[], pageParams: unknown[] }, chave terminando em 'infinite').
 */
function pageOrInfinite(schema: SafeParser): PersistedDataCheck {
  return data => {
    if (isRecord(data) && Array.isArray(data.pages) && Array.isArray(data.pageParams)) {
      return data.pages.every(page => schema.safeParse(page).success);
    }
    return schema.safeParse(data).success;
  };
}

/** A query do perfil guarda o envelope inteiro ({ success: true, data }). */
function envelopeOf(schema: SafeParser): PersistedDataCheck {
  return data => isRecord(data) && data.success === true && schema.safeParse(data.data).success;
}

const SUPPLEMENT_TIMINGS = new Set(['morning', 'preWorkout', 'postWorkout', 'evening', 'withMeal']);

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * CP-N2.3a — Stack de suplementos (GET /supplement-stack → data.stack). O
 * shared ainda não tem o schema da RESPOSTA (só o da entrada do PUT): a
 * conferência é a do tipo SupplementStackItem do app, campo a campo. Se o
 * shared ganhar o schema, troque por matches(...).
 */
export function isSupplementStackData(data: unknown): boolean {
  return (
    Array.isArray(data)
    && data.every(
      item =>
        isRecord(item)
        && typeof item.supplementId === 'string'
        && typeof item.name === 'string'
        && typeof item.dosage === 'string'
        && typeof item.timing === 'string'
        && SUPPLEMENT_TIMINGS.has(item.timing)
        && typeof item.isActive === 'boolean'
        && typeof item.order === 'number'
        && isOptionalNumber(item.dailyTargetCount)
        && isOptionalNumber(item.consumedTodayCount)
        && (item.checkedToday === undefined || typeof item.checkedToday === 'boolean')
        && (item.checkedAt === undefined || item.checkedAt === null || typeof item.checkedAt === 'string'),
    )
  );
}

/**
 * CP-N3.2 — A dieta ativa guarda o objeto da dieta (DietPlanResponse) ou
 * `null` = "sem dieta" (404 dietPlan/not-found virou sucesso no queryFn — D1):
 * o estado vazio também abre offline.
 */
export function isDietPlanCacheData(data: unknown): boolean {
  // CP-N3.3 (M8): a mesma raiz guarda a dieta do dia de hoje (GET /diet-plan/day).
  return data === null || dietPlanSchema.safeParse(data).success || dietDaySchema.safeParse(data).success;
}

export const PERSISTED_QUERY_SCHEMAS: Record<PersistableRoot, PersistedDataCheck | null> = {
  nutritionDay: matches(nutritionDaySchema),
  blendHistory: pageOrInfinite(blendHistorySchema),
  hydrationHistory: matches(hydrationHistorySchema),
  supplementHistory: matches(supplementHistorySchema),
  // CP-N2.2
  userProfile: envelopeOf(userProfileResponseSchema),
  dailyMissions: matches(dailyMissionSchema),
  // CP-N2.3a — conferência do app (o shared não tem o schema da resposta).
  supplementStack: isSupplementStackData,
  // CP-N3.2 — dieta ativa (ou null), alimento por id e contagens do índice.
  dietPlan: isDietPlanCacheData,
  userFood: matches(userFoodSchema),
  userFoods: pageOrInfinite(userFoodListResponseSchema),
  savedMeals: pageOrInfinite(savedMealListResponseSchema),
  // CP-N4.1 — o Progresso de hoje e de ontem.
  nutritionHistory: matches(nutritionHistorySchema),
  // CP-N4.4 — o relatório de uma semana e a lista de semanas (só as datas).
  weeklyReport: matches(weeklyReportResponseSchema),
  weeklyReportDates: matches(weeklyReportDatesSchema.shape.dates),
  // Sem schema de resposta no shared (ainda): só a versão protege.
  user: null,
  favorites: null,
  shoppingLists: null,
  shoppingListDetail: null,
  pulseAiHistory: null,
};

function rootOf(queryKey: readonly unknown[]): string | null {
  const [root] = queryKey;
  return typeof root === 'string' ? root : null;
}

/** true = pode restaurar. Query sem dado (erro/pendente) passa: não há o que conferir. */
export function isPersistedQueryDataValid(queryKey: readonly unknown[], data: unknown): boolean {
  const root = rootOf(queryKey);
  if (root === null || !(root in PERSISTED_QUERY_SCHEMAS)) return true;
  const check = PERSISTED_QUERY_SCHEMAS[root as PersistableRoot];
  if (check === null || data === undefined) return true;
  try {
    return check(data);
  } catch {
    return false;
  }
}

export class PersistedQueryShapeError extends Error {
  constructor() {
    super('Persisted query data does not match the current schema.');
    this.name = 'PersistedQueryShapeError';
  }
}

/** Tira do cache restaurado só as queries de formato inválido (e avisa, sem dados). */
export function dropInvalidPersistedQueries(persistedClient: PersistedClient): PersistedClient {
  const queries = persistedClient.clientState?.queries;
  if (!queries) return persistedClient;

  const dropped = new Set<string>();
  const kept = queries.filter(query => {
    if (isPersistedQueryDataValid(query.queryKey, query.state.data)) return true;
    dropped.add(rootOf(query.queryKey) ?? 'unknown');
    return false;
  });

  if (dropped.size === 0) return persistedClient;

  for (const root of dropped) {
    reportAppError(new PersistedQueryShapeError(), {
      area: 'storage',
      operation: 'query-cache-validate',
      code: root,
    });
  }

  return {
    ...persistedClient,
    clientState: { ...persistedClient.clientState, queries: kept },
  };
}
