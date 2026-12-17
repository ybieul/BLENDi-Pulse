// CP-N3.3 (revisão, item 2) — marcação da dieta desmarcada enquanto o envio
// da fila estava no ar e que CHEGOU ao servidor: apaga só a marcação QUE
// ESTE envio gravou — nunca uma mais nova. 'unchanged' não apaga; marcação
// mais nova da mesma refeição/dia na fila não apaga; registro do servidor
// que mudou depois (updatedAt) não apaga.

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN33LateStores?: MockStores };
  holder.__cpN33LateStores ??= new Map();
  return holder.__cpN33LateStores;
}

jest.mock('../config/storage', () => ({
  createAppStorage: (namespace: string) => {
    const store = () => {
      const stores = mockAllStores();
      if (!stores.has(namespace)) stores.set(namespace, new Map());
      return stores.get(namespace) as Map<string, string>;
    };
    return {
      getString: (key: string) => store().get(key),
      set: (key: string, value: string | number | boolean) => {
        store().set(key, String(value));
      },
      delete: (key: string) => {
        store().delete(key);
      },
    };
  },
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('../services/analytics.service', () => ({ trackEvent: jest.fn() }));
jest.mock('../utils/xp.utils', () => ({ handleXPResponse: jest.fn(), handleMissionResponse: jest.fn() }));
jest.mock('../locales/i18n', () => ({
  __esModule: true,
  default: { language: 'pt-BR', t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key) },
}));
jest.mock('./toast.events', () => ({ showToast: jest.fn(), showPersistentToast: jest.fn() }));
jest.mock('../store/auth.store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const { create } = require('zustand') as typeof import('zustand');
  return { useAuthStore: create(() => ({ user: null as { id: string } | null })) };
});


import { AxiosError, type AxiosAdapter } from 'axios';
import { QueryClient } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

import { api } from '../config/api';
import { useAuthStore } from '../store/auth.store';
import { generateClientRequestId } from './clientRequestId.utils';
import {
  removePendingLogByClientRequestId,
  setPendingLogOwnerResolver,
  upsertPendingDietMeal,
} from './pendingBlends.utils';
import { setQueueSleepForTests, triggerReconnectSync } from './reconnectSync.utils';

const DAY = '2026-12-14' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };
const LOG_ID = 'l'.repeat(24);
const STAMP = '2026-12-14T12:00:00.000Z';

function mark(markedAt: string) {
  return upsertPendingDietMeal(
    {
      mealId: 'm1',
      mealSlot: 'lunch',
      body: { localDate: DAY, status: 'eaten', optionId: 'o1', portionFraction: 1, clientRequestId: generateClientRequestId(), clientMarkedAt: markedAt },
      preview: { name: 'Almoço', totals: TOTALS, status: 'eaten', optionId: 'o1', portionFraction: 1 },
    },
    new Date(markedAt),
  ).item;
}

let outcome: 'created' | 'replaced' | 'unchanged' = 'created';
let serverUpdatedAt = STAMP;
/** O que acontece enquanto o POST está no ar (desmarcar, remarcar…). */
let whileInFlight: () => void = () => undefined;
const deleted: string[] = [];

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    const url = String(config.url);
    const ok = (data: unknown) => ({ status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data } });
    if (config.method === 'post' && url.startsWith('/diet-plan/meals/')) {
      whileInFlight();
      const foodLog = { id: LOG_ID, localDate: DAY, mealSlot: 'lunch', source: 'diet_plan', status: 'eaten', items: [], totals: TOTALS, updatedAt: STAMP };
      return ok({ foodLog, outcome, previous: null });
    }
    if (config.method === 'delete') {
      deleted.push(url);
      return { status: 204, statusText: '', headers: {}, config, data: '' };
    }
    if (config.method === 'get' && url.includes('/nutrition/day')) {
      return ok({ logs: [{ id: LOG_ID, source: 'diet_plan', dietMealId: 'm1', updatedAt: serverUpdatedAt, clientRequestId: 'x' }], hydration: { entries: [] } });
    }
    throw new AxiosError('unexpected', 'ERR_BAD_REQUEST', config);
  });

const queryClient = new QueryClient();

beforeAll(() => {
  api.defaults.adapter = adapter;
  setPendingLogOwnerResolver(() => useAuthStore.getState().user?.id);
  setQueueSleepForTests(() => Promise.resolve());
});

afterAll(() => {
  setQueueSleepForTests(null);
});

beforeEach(() => {
  mockAllStores().clear();
  outcome = 'created';
  serverUpdatedAt = STAMP;
  whileInFlight = () => undefined;
  deleted.length = 0;
  useAuthStore.setState({ user: { id: 'user-A' } } as never);
});

describe('CP-N3.3 (revisão) — marcação que chega depois da lápide', () => {
  it('desmarcada no ar, nada mais novo: apaga a que ESTE envio gravou (pelo id da resposta)', async () => {
    const item = mark(STAMP);
    whileInFlight = () => removePendingLogByClientRequestId(item.clientRequestId);
    await triggerReconnectSync(queryClient);
    expect(deleted).toEqual([`/food-logs/${LOG_ID}`]);
  });

  it('desmarcou e REMARCOU (B) enquanto A estava no ar: a de B não é apagada', async () => {
    const item = mark(STAMP);
    whileInFlight = () => {
      removePendingLogByClientRequestId(item.clientRequestId);
      whileInFlight = () => undefined;
      mark('2026-12-14T12:05:00.000Z');
    };
    await triggerReconnectSync(queryClient);
    expect(deleted).toEqual([]);
  });

  it("resposta 'unchanged' (toque velho): nada a apagar", async () => {
    const item = mark(STAMP);
    outcome = 'unchanged';
    whileInFlight = () => removePendingLogByClientRequestId(item.clientRequestId);
    await triggerReconnectSync(queryClient);
    expect(deleted).toEqual([]);
  });

  it('o registro do servidor mudou depois da resposta (updatedAt): não apaga', async () => {
    const item = mark(STAMP);
    serverUpdatedAt = '2026-12-14T12:09:00.000Z';
    whileInFlight = () => removePendingLogByClientRequestId(item.clientRequestId);
    await triggerReconnectSync(queryClient);
    expect(deleted).toEqual([]);
  });
});
