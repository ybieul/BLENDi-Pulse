// CP-N3.2 — Cache da dieta no disco: só as chaves certas são persistidas
// (dieta ativa, alimento por id, contagens do índice), o formato é conferido
// pelo schema do shared na volta (dieta OU null = "sem dieta") e a leitura
// funciona offline (o restaurado já está no cache, sem rede).
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { persistQueryClientRestore, type PersistedClient } from '@tanstack/query-persist-client-core';
import { DIET_DEFAULT_DAY_TYPE_ID } from '@blendi/shared';

import { CACHE_SCHEMA_VERSION, PERSISTABLE_QUERY_KEYS, QUERY_KEYS } from './cache.config';
import { isDietPlanCacheData, isPersistedQueryDataValid } from './persistedQueryValidation';
import { DIET_PERSISTED_SUBKEYS, persistOptions, queryPersister, shouldPersistQuery } from './queryClient';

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
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 400, protein: 30, carbs: 40, fat: 12 };

const PLAN = {
  id: 'd'.repeat(24),
  version: 1,
  revision: 2,
  activeFrom: '2026-12-16',
  activeTo: null,
  status: 'active',
  author: 'self',
  source: 'manual',
  format: 'meal_totals',
  declaredTargets: null,
  dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [], declaredTargets: null }],
  meals: [
    {
      id: 'm1',
      name: 'Almoço',
      time: null,
      mealSlot: null,
      dayTypeIds: [],
      referenceOptionId: 'o1',
      options: [{ id: 'o1', label: 'a', items: null, declaredTotals: TOTALS, totals: TOTALS, totalsSource: 'totals' }],
      totals: TOTALS,
    },
  ],
  dayTotals: [],
  unresolvedItems: [],
  hasArchivedFood: false,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const FOOD = {
  id: 'a'.repeat(24),
  name: 'Arroz',
  brand: null,
  base: 'per_100g',
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
  unitWeightGrams: null,
  densityGPerMl: null,
  servings: [],
  state: 'cooked',
  origin: 'label',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const FOODS_COUNT = { userFoods: [FOOD], page: 1, limit: 1, total: 12, totalPages: 12 };
const MEALS_COUNT = { savedMeals: [], page: 1, limit: 1, total: 0, totalPages: 0 };

const clients: QueryClient[] = [];
function newClient(): QueryClient {
  const client = new QueryClient();
  clients.push(client);
  return client;
}

function writeCache(entries: Array<[unknown[], unknown]>): void {
  const source = newClient();
  for (const [key, data] of entries) source.setQueryData(key, data);
  const persisted: PersistedClient = {
    timestamp: Date.now(),
    buster: String(CACHE_SCHEMA_VERSION),
    clientState: dehydrate(source, { shouldDehydrateQuery: query => shouldPersistQuery(query.queryKey) }),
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

describe('CP-N3.2 — cache da dieta', () => {
  beforeEach(() => memory.clear());
  afterEach(() => {
    clients.splice(0).forEach(client => client.clear());
  });

  it('as quatro raízes da dieta são persistíveis', () => {
    for (const root of [QUERY_KEYS.dietPlan, QUERY_KEYS.userFood, QUERY_KEYS.userFoods, QUERY_KEYS.savedMeals]) {
      expect(PERSISTABLE_QUERY_KEYS).toContain(root[0]);
    }
  });

  it('persiste só a ativa, o alimento por id e as contagens (não as buscas nem as por data)', () => {
    expect(shouldPersistQuery(['dietPlan', DIET_PERSISTED_SUBKEYS.dietPlan])).toBe(true);
    expect(shouldPersistQuery(['dietPlan', 'date', '2026-12-01'])).toBe(false);
    expect(shouldPersistQuery(['userFood', FOOD.id])).toBe(true);
    expect(shouldPersistQuery(['userFood'])).toBe(false);
    expect(shouldPersistQuery(['userFoods', DIET_PERSISTED_SUBKEYS.userFoods])).toBe(true);
    expect(shouldPersistQuery(['userFoods', 'infinite', 'arroz'])).toBe(false);
    expect(shouldPersistQuery(['savedMeals', DIET_PERSISTED_SUBKEYS.savedMeals])).toBe(true);
    expect(shouldPersistQuery(['savedMeals', 'infinite', ''])).toBe(false);
    expect(shouldPersistQuery(['savedMeal', 'x'])).toBe(false);
  });

  it('dieta ativa: objeto válido OU null (sem dieta); formato velho não', () => {
    expect(isDietPlanCacheData(null)).toBe(true);
    expect(isDietPlanCacheData(PLAN)).toBe(true);
    expect(isDietPlanCacheData({ ...PLAN, revision: 'dois' })).toBe(false);
    expect(isPersistedQueryDataValid(['userFood', FOOD.id], { ...FOOD, calories: 'muito' })).toBe(false);
    expect(isPersistedQueryDataValid(['userFoods', 'count'], FOODS_COUNT)).toBe(true);
  });

  it('volta do disco (leitura offline): dieta, alimento e contagens; o inválido sai sozinho', async () => {
    writeCache([
      [['dietPlan', 'active'], PLAN],
      [['userFood', FOOD.id], FOOD],
      [['userFood', 'b'.repeat(24)], { ...FOOD, id: 'b'.repeat(24), base: 'por_colher' }],
      [['userFoods', 'count'], FOODS_COUNT],
      [['savedMeals', 'count'], MEALS_COUNT],
      [['userFoods', 'infinite', 'arroz'], { pages: [FOODS_COUNT], pageParams: [1] }],
    ]);

    const restored = await restore();

    expect(restored.getQueryData(['dietPlan', 'active'])).toEqual(PLAN);
    expect(restored.getQueryData(['userFood', FOOD.id])).toEqual(FOOD);
    expect(restored.getQueryData(['userFood', 'b'.repeat(24)])).toBeUndefined();
    expect(restored.getQueryData(['userFoods', 'count'])).toEqual(FOODS_COUNT);
    expect(restored.getQueryData(['savedMeals', 'count'])).toEqual(MEALS_COUNT);
    expect(restored.getQueryData(['userFoods', 'infinite', 'arroz'])).toBeUndefined();
  });

  it('"sem dieta" (null) também volta do disco: o estado vazio abre offline', async () => {
    writeCache([[['dietPlan', 'active'], null]]);
    const restored = await restore();
    const state = restored.getQueryState(['dietPlan', 'active']);
    expect(state?.status).toBe('success');
    expect(state?.data).toBeNull();
  });
});
