// CP-N2.1 — Cache restaurado conferido pelo schema do shared: dado de formato
// velho sai sozinho (só aquela query), o válido fica, e o aviso ao PostHog
// leva só a raiz da chave — nunca os dados.
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { persistQueryClientRestore, type PersistedClient } from '@tanstack/query-persist-client-core';

import { CACHE_SCHEMA_VERSION, PERSISTABLE_QUERY_KEYS } from './cache.config';
import { PERSISTED_QUERY_SCHEMAS, isPersistedQueryDataValid } from './persistedQueryValidation';
import {
  isRecentNutritionDayKey,
  isTodaySupplementStackKey,
  persistOptions,
  queryPersister,
  shouldPersistQuery,
} from './queryClient';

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

const VALID_PROFILE = {
  success: true,
  data: {
    user: {
      id: 'u1', email: 'a@test.local', name: 'Ana',
      blendiModel: 'ProPlus', blendiOwnership: 'blendi', otherBlenderModel: null, dietaryPreferences: [],
      goal: 'Muscle', preferredLanguage: 'pt-BR', unitSystem: 'metric', timezone: 'America/Sao_Paulo',
      notificationPreferences: {}, dailyPulseTime: { hour: 7, minute: 0 },
      dailyProteinTarget: 150, dailyCarbTarget: 200, dailyCalorieTarget: 2000, dailyFatTarget: 60,
      dailyHydrationTarget: 2500, isPro: false, currentStreak: 0, streakDays: 0, longestStreak: 0,
      totalXP: 0, currentLevel: 1, levelProgress: 0,
    },
  },
};
const VALID_MISSIONS = {
  missionDate: '2026-12-10',
  missions: [{
    missionId: 'm1', type: 'makeBlend', titleKey: 't', descriptionKey: 'd',
    requirement: 1, progress: 0, completed: false, xpReward: 20,
  }],
  bonusAwarded: false, xpAvailable: 70, completedCount: 0,
};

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
    // Dia do diário de formato antigo (sem targets/hydration) + perfil válido.
    writeCache([
      [['nutritionDay', '2026-12-09'], { localDate: '2026-12-09', logs: [], kcal: 100 }],
      [['nutritionDay', '2026-12-10'], VALID_DAY],
      [['userProfile'], VALID_PROFILE],
      [['user'], { name: 'Ana' }],
    ]);

    const restored = await restore();

    expect(restored.getQueryData(['nutritionDay', '2026-12-09'])).toBeUndefined();
    expect(restored.getQueryData(['nutritionDay', '2026-12-10'])).toEqual(VALID_DAY);
    expect(restored.getQueryData(['userProfile'])).toEqual(VALID_PROFILE);
    expect(restored.getQueryData(['user'])).toEqual({ name: 'Ana' });
  });

  it('avisa o PostHog com contexto fechado: raiz da chave, sem dados', async () => {
    writeCache([[['hydrationHistory', '2026-12-10', '7days'], { summary: { totalMl: 'muito' } }]]);

    await restore();

    expect(reportAppError).toHaveBeenCalledTimes(1);
    const [error, context] = reportAppError.mock.calls[0] as [Error, Record<string, unknown>];
    expect(context).toEqual({ area: 'storage', operation: 'query-cache-validate', code: 'hydrationHistory' });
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

  it('CP-N2.2 — perfil (no envelope) e missões: o atual passa, o quebrado sai', () => {
    expect(isPersistedQueryDataValid(['userProfile'], VALID_PROFILE)).toBe(true);
    expect(isPersistedQueryDataValid(['userProfile'], VALID_PROFILE.data)).toBe(false);
    expect(
      isPersistedQueryDataValid(['userProfile'], {
        success: true,
        data: { user: { ...VALID_PROFILE.data.user, dailyCalorieTarget: null } },
      }),
    ).toBe(false);
    expect(isPersistedQueryDataValid(['dailyMissions'], VALID_MISSIONS)).toBe(true);
    expect(isPersistedQueryDataValid(['dailyMissions'], { ...VALID_MISSIONS, missions: null })).toBe(false);
  });

  it('chave sem schema no shared é restaurada como antes', () => {
    expect(isPersistedQueryDataValid(['favorites'], { qualquer: 'formato' })).toBe(true);
  });

  it('só os dias recentes do diário são gravados no aparelho', () => {
    // CP-N2.2a: meio-dia NO FUSO do aparelho que roda o teste — dia 11 em
    // qualquer fuso (com 15:00 UTC fixo, em Tóquio já era dia 12 e o dia 05
    // saía da janela).
    const now = new Date(2026, 11, 11, 12);
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-12-11'], now)).toBe(true);
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-12-05'], now)).toBe(true);
    expect(isRecentNutritionDayKey(['nutritionDay', '2026-11-20'], now)).toBe(false);
    expect(isRecentNutritionDayKey(['nutritionDay', 'lixo'], now)).toBe(false);
    expect(shouldPersistQuery(['nutritionHistory', '2026-12-01', '2026-12-11'], now)).toBe(false);
    // CP-N4.1 — do histórico, só o Progresso de hoje e de ontem.
    expect(shouldPersistQuery(['nutritionHistory', 'progress', 30, 'free', '2026-12-11'], now)).toBe(true);
    expect(shouldPersistQuery(['nutritionHistory', 'progress', 30, 'free', '2026-12-10'], now)).toBe(true);
    expect(shouldPersistQuery(['nutritionHistory', 'progress', 30, 'free', '2026-12-09'], now)).toBe(false);
    expect(isPersistedQueryDataValid(['nutritionHistory', 'progress', 30, 'free', '2026-12-11'], { days: 'lixo' })).toBe(false);
    expect(shouldPersistQuery(['user'], now)).toBe(true);
  });

  it('CP-N2.3a — do stack de suplementos só o de HOJE vai para o aparelho', () => {
    const now = new Date(2026, 11, 16, 12);
    expect(isTodaySupplementStackKey(['supplementStack', '2026-12-16'], now)).toBe(true);
    expect(shouldPersistQuery(['supplementStack', '2026-12-16'], now)).toBe(true);
    // Ontem: o check é de outro dia e nenhuma tela lê essa chave.
    expect(shouldPersistQuery(['supplementStack', '2026-12-15'], now)).toBe(false);
    // Chave sem data (formato de antes do CP-N2.3a): nunca.
    expect(shouldPersistQuery(['supplementStack'], now)).toBe(false);
    expect(shouldPersistQuery(['supplementStack', 'lixo'], now)).toBe(false);
  });

  it('CP-N2.3a — stack de suplementos guardado é conferido campo a campo', () => {
    const item = {
      supplementId: 's1', name: 'Creatina', dosage: '5 g', timing: 'morning', isActive: true, order: 0,
      dailyTargetCount: 1, consumedTodayCount: 1, checkedToday: true, checkedAt: '2026-12-16T10:00:00.000Z',
    };
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], [item])).toBe(true);
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], [])).toBe(true);
    // Campos opcionais ausentes (stack antigo, sem doses) ainda é o formato atual.
    const minimal = { supplementId: 's1', name: 'Creatina', dosage: '5 g', timing: 'morning', isActive: true, order: 0 };
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], [minimal])).toBe(true);
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], { stack: [item] })).toBe(false);
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], [{ ...item, timing: 'noon' }])).toBe(false);
    expect(isPersistedQueryDataValid(['supplementStack', '2026-12-16'], [{ ...item, consumedTodayCount: '1' }])).toBe(false);
  });
});
