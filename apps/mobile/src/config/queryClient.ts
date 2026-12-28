import axios from 'axios';
import {
  QueryClient,
  defaultShouldDehydrateQuery,
  type QueryKey,
} from '@tanstack/react-query';
import type {
  PersistedClient,
  PersistQueryClientOptions,
} from '@tanstack/query-persist-client-core';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

import {
  CACHE_CONFIG,
  CACHE_SCHEMA_VERSION,
  PERSISTABLE_QUERY_KEYS,
  PERSISTED_QUERY_MAX_AGES,
  QUERY_KEYS,
} from './cache.config';
import { addDays, isLocalDate, todayLocalDate } from '@blendi/shared';

import { dropInvalidPersistedQueries } from './persistedQueryValidation';
import { createAppStorage } from './storage';
import { reportAppError } from '../services/errorReporting';
import { isRecentProgressKey } from '../features/progress/progressQueryKeys';
import { isRecentWeeklyReportKey } from '../features/weeklyReport/weeklyReportQueryKeys';
import { DIET_DAY_SUBKEY } from '../utils/diaryInvalidation.utils';

const QUERY_CACHE_STORAGE_ID = 'blendi-pulse';
const QUERY_CACHE_STORAGE_KEY = 'blendi_query_cache';
const DEFAULT_STALE_TIME = 5 * 60 * 1000;
const MAX_PERSISTED_QUERY_AGE = CACHE_CONFIG.FAVORITES_TTL;

const queryCacheStorage = createAppStorage(QUERY_CACHE_STORAGE_ID);

type PersistableQueryRoot = keyof typeof QUERY_KEYS;

const persistableQueryRoots = new Set<PersistableQueryRoot>(PERSISTABLE_QUERY_KEYS);

function isPersistableQueryRoot(value: unknown): value is PersistableQueryRoot {
  return typeof value === 'string' && value in QUERY_KEYS;
}

function getQueryRoot(queryKey: QueryKey): PersistableQueryRoot | null {
  const [rootKey] = queryKey;
  return isPersistableQueryRoot(rootKey) ? rootKey : null;
}

function deviceToday(now: Date): string {
  try {
    return todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone, now);
  } catch {
    return todayLocalDate('UTC', now);
  }
}

/**
 * CP-N2.1 — Do Diário (['nutritionDay', localDate]) só se guardam os últimos
 * NUTRITION_DAY_PERSISTED_DAYS dias (o uso offline é abrir hoje e os dias
 * recentes); dia antigo navegado fica só em memória.
 */
export function isRecentNutritionDayKey(queryKey: QueryKey, now = new Date()): boolean {
  const [, localDate] = queryKey;
  if (typeof localDate !== 'string' || !isLocalDate(localDate)) return false;
  const today = deviceToday(now);
  if (!isLocalDate(today)) return false;
  const oldest = addDays(today, -(CACHE_CONFIG.NUTRITION_DAY_PERSISTED_DAYS - 1));
  return localDate >= oldest;
}

/**
 * CP-N2.3a — Do stack de suplementos (['supplementStack', localDate]) só se
 * guarda o de HOJE: o check e as doses da resposta valem para aquele dia, e
 * o de um dia que já passou nunca mais é lido (a tela pede a chave de hoje).
 * Sem data (formato de antes do CP-N2.3a) também não vai para o aparelho.
 */
export function isTodaySupplementStackKey(queryKey: QueryKey, now = new Date()): boolean {
  const [, localDate] = queryKey;
  return typeof localDate === 'string' && isLocalDate(localDate) && localDate === deviceToday(now);
}

/**
 * CP-N3.2 — Da dieta só se guarda a ATIVA (['dietPlan', 'active']): a de um
 * dia (?date=) é consulta pontual. Das listas de Meus alimentos e refeições
 * salvas só a contagem do índice (['userFoods'|'savedMeals', 'count']): as
 * páginas e buscas são de edição, que é online (decisão 5; risco D2).
 */
export const DIET_PERSISTED_SUBKEYS = {
  dietPlan: 'active',
  userFoods: 'count',
  savedMeals: 'count',
} as const;

/**
 * CP-N3.3 (M8) — Da dieta do dia (['dietPlan', 'day', localDate]) só se guarda
 * a de HOJE: é o que o card "Hoje" e o Diário leem para marcar sem internet.
 * A de outro dia (Diário navegado) fica só na memória.
 */
export function isTodayDietDayKey(queryKey: QueryKey, now = new Date()): boolean {
  const [, , localDate] = queryKey;
  return typeof localDate === 'string' && isLocalDate(localDate) && localDate === deviceToday(now);
}

export function shouldPersistQuery(queryKey: QueryKey, now = new Date()): boolean {
  const rootKey = getQueryRoot(queryKey);
  if (rootKey === null || !persistableQueryRoots.has(rootKey)) return false;
  if (rootKey === 'nutritionDay') return isRecentNutritionDayKey(queryKey, now);
  // CP-N4.1 — do histórico, só o Progresso recente.
  if (rootKey === 'nutritionHistory') {
    const today = deviceToday(now);
    return isLocalDate(today) && isRecentProgressKey(queryKey, today);
  }
  if (rootKey === 'supplementStack') return isTodaySupplementStackKey(queryKey, now);
  // CP-N4.4 — do relatório, só as semanas recentes e a lista de semanas.
  if (rootKey === 'weeklyReport' || rootKey === 'weeklyReportDates') {
    const today = deviceToday(now);
    return isLocalDate(today) && isRecentWeeklyReportKey(queryKey, today);
  }
  // CP-N3.3 (M8) — a dieta do dia de HOJE (card "Hoje" e marcar offline).
  if (rootKey === 'dietPlan' && queryKey[1] === DIET_DAY_SUBKEY) return isTodayDietDayKey(queryKey, now);
  if (rootKey === 'dietPlan' || rootKey === 'userFoods' || rootKey === 'savedMeals') {
    return queryKey[1] === DIET_PERSISTED_SUBKEYS[rootKey];
  }
  if (rootKey === 'userFood') return typeof queryKey[1] === 'string' && queryKey[1].length > 0;
  return true;
}

function getPersistedQueryMaxAge(queryKey: QueryKey): number {
  const rootKey = getQueryRoot(queryKey);

  if (rootKey === null) {
    return MAX_PERSISTED_QUERY_AGE;
  }

  return PERSISTED_QUERY_MAX_AGES[rootKey] ?? MAX_PERSISTED_QUERY_AGE;
}

function isWithinPersistedQueryMaxAge(
  queryKey: QueryKey,
  dataUpdatedAt: number,
  now = Date.now()
): boolean {
  if (!Number.isFinite(dataUpdatedAt) || dataUpdatedAt <= 0) {
    return true;
  }

  return now - dataUpdatedAt <= getPersistedQueryMaxAge(queryKey);
}

function pruneExpiredPersistedQueries(persistedClient: PersistedClient): PersistedClient {
  const queries = persistedClient.clientState?.queries;

  if (!queries) {
    return persistedClient;
  }

  const now = Date.now();

  return {
    ...persistedClient,
    clientState: {
      ...persistedClient.clientState,
      queries: queries.filter((query) =>
        isWithinPersistedQueryMaxAge(query.queryKey, query.state.dataUpdatedAt, now)
      ),
    },
  };
}

// 4xx é erro definitivo do cliente — um 401 já passou pelo interceptor de
// refresh de token (auth.store.ts) sem conseguir renovar, e um 400/403 nunca
// muda de resultado só por tentar de nervo com os mesmos dados. Retentar
// esses casos só soma até ~20s (2 tentativas extras, cada uma com o timeout
// cheio de 10s do Axios) antes do erro final aparecer na UI, sem chance real
// de sucesso — achado de Média do diagnóstico de resiliência (Tarefa 8).
// Qualquer outro erro (5xx, timeout, offline) é potencialmente transitório —
// mantém as 2 tentativas com backoff que já existiam.
function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;

  if (status !== undefined && status >= 400 && status < 500) {
    return false;
  }

  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: DEFAULT_STALE_TIME,
      gcTime: CACHE_CONFIG.FAVORITES_TTL,
      retry: shouldRetryQuery,
      retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30_000),
    },
  },
});

export function createMMKVPersister() {
  return createSyncStoragePersister({
    storage: {
      getItem: key => queryCacheStorage.getString(key) ?? null,
      setItem: (key, value) => {
        queryCacheStorage.set(key, value);
      },
      removeItem: key => {
        queryCacheStorage.delete(key);
      },
    },
    key: QUERY_CACHE_STORAGE_KEY,
    serialize: persistedClient => JSON.stringify(pruneExpiredPersistedQueries(persistedClient)),
    // CP-N0.1: cache persistido corrompido. O React Query já descarta o cache
    // e segue (comportamento de antes); agora o PostHog fica sabendo.
    // CP-N2.1: depois, cada query restaurada é conferida pelo schema do shared;
    // a de formato inválido sai sozinha (persistedQueryValidation.ts).
    deserialize: value => {
      let parsed: PersistedClient;
      try {
        parsed = pruneExpiredPersistedQueries(JSON.parse(value) as PersistedClient);
      } catch (error) {
        reportAppError(error, { area: 'storage', operation: 'query-cache-restore' });
        throw error;
      }
      return dropInvalidPersistedQueries(parsed);
    },
  });
}

export const queryPersister = createMMKVPersister();

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: queryPersister,
  maxAge: MAX_PERSISTED_QUERY_AGE,
  // CP-N0.3: cache gravado com outra versão é descartado ao restaurar
  // (ver CACHE_SCHEMA_VERSION em cache.config.ts).
  buster: String(CACHE_SCHEMA_VERSION),
  dehydrateOptions: {
    shouldDehydrateQuery: query =>
      defaultShouldDehydrateQuery(query)
      && shouldPersistQuery(query.queryKey)
      && isWithinPersistedQueryMaxAge(query.queryKey, query.state.dataUpdatedAt),
  },
};