// CP-N2.1 — Cache restaurado conferido pelo schema do shared: dado de formato
// velho sai sozinho (só aquela query), o válido fica, e o aviso ao PostHog
// leva só a raiz da chave — nunca os dados.
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { persistQueryClientRestore, type PersistedClient } from '@tanstack/query-persist-client-core';

import { CACHE_SCHEMA_VERSION, PERSISTABLE_QUERY_KEYS } from './cache.config';
import { PERSISTED_QUERY_SCHEMAS, isPersistedQueryDataValid } from './persistedQueryValidation';
import { isRecentNutritionDayKey, persistOptions, queryPersister, shouldPersistQuery } from './queryClient';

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
const { reportAppError } = jest.requireMock<{ reportAppError: jest.Mock }>('../services/errorReporting');
const STORAGE_KEY = 'blendi_query_cache';

const clients: QueryClient[] = [];
function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

const TARGETS = {
  localDate: '2026-12-10', calories: 2000, protein: 150, carbs: 200, fat: 67, hydrationMl: 2500,
  goal: 'Wellness', source: 'user_profile', resolution: 'current',
};

const VALID_DAY = {
  localDate: '2026-12-10',
  logs: [],
  totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  targets: TARGETS,
  remaining: { calories: 2000, protein: 150, carbs: 200, fat: 67 },
  calorieGoal: { hit: false, range: { min: 1800, max: 2200 } },
  hydration: { totalMl: 0, targetMl: 2500, remainingMl: 2500, goalHit: false },
  supplements: { taken: 0, planned: 0 },
};

const VALID_HYDRATION_TODAY = { success: true, data: { totalMl: 250, goalMl: 2500, logs: [] } };

function writeCache(entries: Array<[unknown[], unknown]>): void {
  const source = newClient();
  for (const [key, data] of entries) source.setQueryData(key, data);
  const persisted: PersistedClient = {
    timestamp: Date.now(),
    buster: String(CACHE_SCHEMA_VERSION),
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

describe('CP-N2.1 — cache restaurado conferido pelo schema', () => {
  beforeEach(() => {
    memory.clear();
    reportAppError.mockClear();
  });

  afterEach(() => {
    clients.splice(0).forEach(client => client.clear());
  });

  it('toda chave persistida tem entrada no registro de validação', () => {
    expect(Object.keys(PERSISTED_QUERY_SCHEMAS).sort()).toEqual([...PERSISTABLE_QUERY_KEYS].sort());
  });

  it('formato velho é descartado só naquela query; o válido fica', async () => {
    // Dia do diário de formato antigo (sem targets/hydration) + água válida.
    writeCache([
      [['nutritionDay', '2026-12-09'], { localDate: '2026-12-09', logs: [], kcal: 100 }],
      [['nutritionDay', '2026-12-10'], VALID_DAY],
      [['hydrationToday'], VALID_HYDRATION_TODAY],
      [['user'], { name: 'Ana' }],
    ]);

    const restored = await restore();

    expect(restored.getQueryData(['nutritionDay', '2026-12-09'])).toBeUndefined();
    expect(restored.getQueryData(['nutritionDay', '2026-12-10'])).toEqual(VALID_DAY);
    expect(restored.getQueryData(['hydrationToday'])).toEqual(VALID_HYDRATION_TODAY);
    expect(restored.getQueryData(['user'])).toEqual({ name: 'Ana' });
  });

  it('avisa o PostHog com contexto fechado: raiz da chave, sem dados', async () => {
    writeCache([[['hydrationToday'], { success: true, data: { totalMl: 'muito' } }]]);

    await restore();

    expect(reportAppError).toHaveBeenCalledTimes(1);
    const [error, context] = reportAppError.mock.calls[0] as [Error, Record<string, unknown>];
    expect(context).toEqual({ area: 'storage', operation: 'query-cache-validate', code: 'hydrationToday' });
    expect(JSON.stringify(context)).not.toContain('muito');
    expect(error.message).not.toContain('muito');
  });

  it('histórico paginado (useInfiniteQuery) é conferido página por página', () => {
    const page = {
      logs: [], dailyBreakdown: [], total: 0, page: 1, totalPages: 0,
      summary: {
        totalProtein: 0, totalCarbs: 0, totalFat: 0, totalCalories: 0,
        blendCount: 0, averageDailyProtein: 0, averageDailyCalories: 0,
      },
    };
    expect(isPersistedQueryDataValid(['blendHistory', '2026-12-10', 7, 'infinite'], { pages: [page], pageParams: [1] })).toBe(true);
    expect(isPersistedQueryDataValid(['blendHistory', '2026-12-10', 7, 'infinite'], { pages: [{ logs: 'x' }], pageParams: [1] })).toBe(false);
    expect(isPersistedQueryDataValid(['blendHistory', '2026-12-10', 7], page)).toBe(true);
  });

  it('chave sem schema no shared é restaurada como antes', () => {
    expect(isPersistedQueryDataValid(['favorites'], { qualquer: 'formato' })).toBe(true);
  });

  it('só os dias recentes do diário são gravados no aparelho', () => {
    const now = new Date('2026-12-11T15:00:00Z');
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-12-11'], now)).toBe(true);
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-12-05'], now)).toBe(true);
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-11-20'], now)).toBe(false);
    expect(isRecentNutritionDayKey(['nutritionDay', 'lixo'], now)).toBe(false);
    expect(shouldPersistQuery(['nutritionHistory', '2026-12-01', '2026-12-11'], now)).toBe(false);
    expect(shouldPersistQuery(['user'], now)).toBe(true);
  });
});
