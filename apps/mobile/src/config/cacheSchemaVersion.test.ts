// CP-N0.3 — Versão do cache guardado no aparelho (CACHE_SCHEMA_VERSION como
// `buster` do React Query).
// 1) Guarda: a lista de queries persistidas e os prazos ficam registrados
//    aqui junto com a versão; mudou a lista sem subir a versão, falha.
// 2) Restauração real (persister do app sobre armazenamento em memória):
//    cache de outra versão é descartado; da mesma versão, é restaurado.
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { persistQueryClientRestore, type PersistedClient } from '@tanstack/query-persist-client-core';

import {
  CACHE_SCHEMA_VERSION,
  PERSISTABLE_QUERY_KEYS,
  PERSISTED_QUERY_MAX_AGES,
} from './cache.config';
import { persistOptions, queryPersister } from './queryClient';

jest.mock('./storage', () => {
  const memory = new Map<string, string>();
  return {
    __memory: memory,
    createAppStorage: () => ({
      getString: (key: string) => memory.get(key),
      set: (key: string, value: string | number | boolean) => {
        memory.set(key, String(value));
      },
      delete: (key: string) => {
        memory.delete(key);
      },
    }),
  };
});

jest.mock('../services/errorReporting', () => ({ reportAppError: jest.fn() }));

const { __memory: memory } = jest.requireMock<{ __memory: Map<string, string> }>('./storage');
const STORAGE_KEY = 'blendi_query_cache';

// QueryClients criados no teste: limpos no fim de cada caso para não deixar
// temporizadores de coleta (gcTime) segurando o Jest aberto.
const clients: QueryClient[] = [];

function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

/**
 * Retrato do que está guardado no aparelho NA VERSÃO ABAIXO. Ao mudar
 * PERSISTABLE_QUERY_KEYS ou PERSISTED_QUERY_MAX_AGES: suba
 * CACHE_SCHEMA_VERSION em cache.config.ts e atualize este retrato.
 */
const PERSISTED_CACHE_SNAPSHOT = {
  version: 9,
  persistableQueryKeys: [
    'user',
    'userProfile',
    'dailyMissions',
    'blendHistory',
    'favorites',
    'hydrationHistory',
    'shoppingLists',
    'shoppingListDetail',
    'supplementStack',
    'supplementHistory',
    'pulseAiHistory',
    'nutritionDay',
    'dietPlan',
    'userFood',
    'userFoods',
    'savedMeals',
    'nutritionHistory',
    'weeklyReport',
    'weeklyReportDates',
  ],
  persistedQueryMaxAges: {
    shoppingLists: 7 * 24 * 60 * 60 * 1000,
    shoppingListDetail: 7 * 24 * 60 * 60 * 1000,
    nutritionDay: 7 * 24 * 60 * 60 * 1000,
    supplementStack: 7 * 24 * 60 * 60 * 1000,
    dietPlan: 30 * 24 * 60 * 60 * 1000,
    userFood: 30 * 24 * 60 * 60 * 1000,
    userFoods: 30 * 24 * 60 * 60 * 1000,
    savedMeals: 30 * 24 * 60 * 60 * 1000,
    nutritionHistory: 7 * 24 * 60 * 60 * 1000,
    weeklyReport: 14 * 24 * 60 * 60 * 1000,
    weeklyReportDates: 14 * 24 * 60 * 60 * 1000,
  },
};

function writePersistedClient(buster: string, userName: string): void {
  const source = newClient();
  source.setQueryData(['user'], { name: userName });
  const persisted: PersistedClient = {
    timestamp: Date.now(),
    buster,
    clientState: dehydrate(source),
  };
  memory.set(STORAGE_KEY, JSON.stringify(persisted));
}

async function restore(): Promise<QueryClient> {
  const target = newClient();
  await persistQueryClientRestore({
    queryClient: target,
    persister: queryPersister,
    maxAge: persistOptions.maxAge,
    buster: persistOptions.buster,
  });
  return target;
}

describe('CP-N0.3 — versão do cache no aparelho', () => {
  beforeEach(() => {
    memory.clear();
  });

  afterEach(() => {
    clients.splice(0).forEach(client => client.clear());
  });

  it('a lista de queries persistidas não mudou sem subir CACHE_SCHEMA_VERSION', () => {
    const current = {
      version: CACHE_SCHEMA_VERSION,
      persistableQueryKeys: [...PERSISTABLE_QUERY_KEYS],
      persistedQueryMaxAges: { ...PERSISTED_QUERY_MAX_AGES },
    };
    const listChanged =
      JSON.stringify(current.persistableQueryKeys) !== JSON.stringify(PERSISTED_CACHE_SNAPSHOT.persistableQueryKeys)
      || JSON.stringify(current.persistedQueryMaxAges) !== JSON.stringify(PERSISTED_CACHE_SNAPSHOT.persistedQueryMaxAges);

    if (listChanged || current.version !== PERSISTED_CACHE_SNAPSHOT.version) {
      throw new Error(
        [
          'O cache guardado no aparelho mudou (PERSISTABLE_QUERY_KEYS / PERSISTED_QUERY_MAX_AGES)',
          `ou a versão não bate com o retrato do teste (código: ${current.version}, teste: ${PERSISTED_CACHE_SNAPSHOT.version}).`,
          'Suba CACHE_SCHEMA_VERSION em cache.config.ts e atualize a lista do teste',
          '(PERSISTED_CACHE_SNAPSHOT em cacheSchemaVersion.test.ts) com a nova versão.',
        ].join(' ')
      );
    }

    expect(Number.isInteger(CACHE_SCHEMA_VERSION) && CACHE_SCHEMA_VERSION >= 1).toBe(true);
  });

  it('persistOptions usa a versão como buster', () => {
    expect(persistOptions.buster).toBe(String(CACHE_SCHEMA_VERSION));
  });

  it('cache gravado sem versão (builds atuais, buster "") é descartado ao restaurar', async () => {
    writePersistedClient('', 'Antigo');

    const restored = await restore();

    expect(restored.getQueryData(['user'])).toBeUndefined();
    expect(memory.has(STORAGE_KEY)).toBe(false);
  });

  it('cache gravado com outra versão é descartado ao restaurar', async () => {
    writePersistedClient(String(CACHE_SCHEMA_VERSION + 1), 'Outra versão');

    const restored = await restore();

    expect(restored.getQueryData(['user'])).toBeUndefined();
    expect(memory.has(STORAGE_KEY)).toBe(false);
  });

  it('cache gravado com a mesma versão é restaurado', async () => {
    writePersistedClient(String(CACHE_SCHEMA_VERSION), 'Atual');

    const restored = await restore();

    expect(restored.getQueryData(['user'])).toEqual({ name: 'Atual' });
    expect(memory.has(STORAGE_KEY)).toBe(true);
  });
});
