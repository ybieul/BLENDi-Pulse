// CP-N3.3 — Fila com os tipos da dieta (M1–M5, M15):
//   • fila antiga (blend sem tipo, registro rápido) continua lida; tipo
//     desconhecido continua guardado sem ser enviado;
//   • diet_meal: uma marcação por (conta, dia, refeição) — a nova substitui a
//     que espera (sem lápide); user_food_log e saved_meal_log entram e saem;
//   • envio de cada tipo na rota certa;
//   • recusa definitiva (meal-not-found, saved-meal not-found) tira da fila
//     com o motivo próprio, sem nome de refeição/alimento;
//   • M15: erro inesperado (bug) não vira "sem rede".

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN33QueueStores?: MockStores };
  holder.__cpN33QueueStores ??= new Map();
  return holder.__cpN33QueueStores;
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
import { DIET_PLAN_ERROR_CODES, SAVED_MEAL_ERROR_CODES, type LocalDate } from '@blendi/shared';

import { api } from '../config/api';
import { DietServiceError } from '../features/diet/api/dietServiceError';
import { useAuthStore } from '../store/auth.store';
import { generateClientRequestId } from './clientRequestId.utils';
import {
  addPendingSavedMealLog,
  addPendingUserFoodLog,
  getPendingDietMeals,
  getPendingLogs,
  pendingLogType,
  setPendingLogOwnerResolver,
  upsertPendingDietMeal,
  type PendingDietMealPreview,
} from './pendingBlends.utils';
import { classifyQueueError, shouldQueueAfterError } from './queueErrors.utils';
import { setQueueSleepForTests, triggerReconnectSync } from './reconnectSync.utils';
import { showToast } from './toast.events';

const QUEUE_KEY = 'pending_blend_logs';
const DAY = '2026-12-14' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

const queueStore = () => {
  const stores = mockAllStores();
  if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
  return stores.get('blendi-pulse') as Map<string, string>;
};

function preview(overrides: Partial<PendingDietMealPreview> = {}): PendingDietMealPreview {
  return { name: 'Almoço', totals: TOTALS, status: 'eaten', optionId: 'opt-a', portionFraction: 1, ...overrides };
}

function mark(mealId: string, markedAt: string, optionId = 'opt-a') {
  return upsertPendingDietMeal(
    {
      mealId,
      mealSlot: 'lunch',
      body: { localDate: DAY, status: 'eaten', optionId, portionFraction: 1, clientRequestId: generateClientRequestId(), clientMarkedAt: markedAt },
      preview: preview({ optionId }),
    },
    new Date(markedAt),
  );
}

type Reply = { status: number; code?: string } | 'network';
let replies: Reply[] = [];
const sent: Array<{ url: string; body: Record<string, unknown> }> = [];

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    const url = String(config.url);
    if (config.method === 'post') {
      const body = JSON.parse(String(config.data)) as Record<string, unknown>;
      sent.push({ url, body });
      const reply = replies.shift() ?? { status: 201 };
      if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      if (reply.status >= 400) {
        throw new AxiosError(`status ${reply.status}`, 'ERR_BAD_REQUEST', config, {}, {
          status: reply.status,
          statusText: '',
          headers: {},
          config,
          data: { success: false, code: reply.code },
        });
      }
      const foodLog = { id: 'log-1', localDate: DAY, mealSlot: 'lunch', source: 'diet_plan', status: 'eaten', items: [], totals: TOTALS };
      const data = url.startsWith('/diet-plan/') ? { foodLog, outcome: 'created', previous: null } : { foodLog };
      return { status: reply.status, statusText: 'OK', headers: {}, config: config, data: { success: true, data } };
    }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data: { logs: [], hydration: { entries: [] } } } };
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
  replies = [];
  sent.length = 0;
  jest.mocked(showToast).mockClear();
  useAuthStore.setState({ user: { id: 'user-A' } } as never);
});

describe('CP-N3.3 — fila: leitura e tipos novos', () => {
  it('fila antiga (blend sem tipo + registro rápido) continua lida; tipo desconhecido fica guardado', () => {
    queueStore().set(
      QUEUE_KEY,
      JSON.stringify([
        { localId: 'b1', clientRequestId: 'b1', recipeName: 'Shake', protein: 1, carbs: 1, fat: 1, calories: 10, blendiModel: 'Lite', durationSeconds: 60, completedAt: '2026-12-14T12:00:00.000Z', localDate: DAY, mealSlot: 'lunch', queuedAt: '2026-12-14T12:00:00.000Z', attemptCount: 0 },
        { type: 'future_type', localId: 'x1', queuedAt: '2026-12-14T00:00:00.000Z', attemptCount: 0 },
      ]),
    );
    const items = getPendingLogs();
    expect(items.map(pendingLogType)).toEqual(['blend']);
    // O desconhecido não some ao regravar a fila.
    mark('meal-1', '2026-12-14T12:00:00.000Z');
    expect(String(queueStore().get(QUEUE_KEY))).toContain('future_type');
  });

  it('diet_meal: a nova marcação da mesma refeição/dia SUBSTITUI a que espera (M4); outra refeição fica', () => {
    const first = mark('meal-1', '2026-12-14T12:00:00.000Z', 'opt-a');
    mark('meal-2', '2026-12-14T12:01:00.000Z');
    const second = mark('meal-1', '2026-12-14T12:02:00.000Z', 'opt-b');
    expect(second.replaced.map(item => item.clientRequestId)).toEqual([first.item.clientRequestId]);
    const pending = getPendingDietMeals(DAY, 'meal-1');
    expect(pending).toHaveLength(1);
    expect(pending[0].body.optionId).toBe('opt-b');
    expect(getPendingLogs().filter(item => item.type === 'diet_meal')).toHaveLength(2);
  });

  it('diet_meal de outra conta não é visto (nem substituído)', () => {
    mark('meal-1', '2026-12-14T12:00:00.000Z');
    useAuthStore.setState({ user: { id: 'user-B' } } as never);
    expect(getPendingDietMeals(DAY, 'meal-1')).toHaveLength(0);
  });

  it('user_food_log e saved_meal_log entram com o preview', () => {
    addPendingUserFoodLog(
      { userFoodId: 'food-1', quantity: 100, unit: 'g', mealSlot: 'lunch', localDate: DAY, clientRequestId: generateClientRequestId() },
      { name: 'Arroz', totals: TOTALS },
    );
    addPendingSavedMealLog('saved-1', { localDate: DAY, mealSlot: 'dinner', clientRequestId: generateClientRequestId(), portionFraction: 0.5 }, { name: 'Jantar', totals: TOTALS });
    expect(getPendingLogs().map(pendingLogType)).toEqual(['user_food_log', 'saved_meal_log']);
  });
});

describe('CP-N3.3 — fila: envio', () => {
  it('cada tipo vai na sua rota e sai da fila', async () => {
    mark('meal-1', '2026-12-14T12:00:00.000Z');
    addPendingUserFoodLog(
      { userFoodId: 'food-1', quantity: 100, unit: 'g', mealSlot: 'lunch', localDate: DAY, clientRequestId: generateClientRequestId() },
      { name: 'Arroz', totals: TOTALS },
    );
    addPendingSavedMealLog('saved-1', { localDate: DAY, mealSlot: 'dinner', clientRequestId: generateClientRequestId() }, { name: 'Jantar', totals: TOTALS });
    await triggerReconnectSync(queryClient);
    expect(sent.map(entry => entry.url)).toEqual(['/diet-plan/meals/meal-1/log', '/food-logs', '/saved-meals/saved-1/log']);
    expect(sent[0].body).toMatchObject({ optionId: 'opt-a', clientMarkedAt: '2026-12-14T12:00:00.000Z' });
    expect(sent[1].body).toMatchObject({ userFoodId: 'food-1' });
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('recusa definitiva (refeição fora da versão do dia) sai da fila com o motivo próprio, sem nome', async () => {
    mark('meal-1', '2026-12-14T12:00:00.000Z');
    replies = [{ status: 404, code: DIET_PLAN_ERROR_CODES.mealNotFound }];
    await triggerReconnectSync(queryClient);
    expect(getPendingLogs()).toHaveLength(0);
    const message = String((jest.mocked(showToast).mock.calls[0]?.[0] as { message?: string } | undefined)?.message);
    expect(message).toContain('queue.refused');
    expect(message).toContain('queue.reasons.mealNotFound');
    expect(message).not.toContain('Almoço');
  });

  it('refeição salva apagada: recusa definitiva com motivo próprio', async () => {
    addPendingSavedMealLog('saved-1', { localDate: DAY, mealSlot: 'dinner', clientRequestId: generateClientRequestId() }, { name: 'Jantar', totals: TOTALS });
    replies = [{ status: 404, code: SAVED_MEAL_ERROR_CODES.notFound }];
    await triggerReconnectSync(queryClient);
    expect(getPendingLogs()).toHaveLength(0);
    expect(String((jest.mocked(showToast).mock.calls[0]?.[0] as { message?: string } | undefined)?.message)).toContain('queue.reasons.savedMealNotFound');
  });

  it('sem rede: fica na fila', async () => {
    mark('meal-1', '2026-12-14T12:00:00.000Z');
    replies = ['network'];
    await triggerReconnectSync(queryClient);
    expect(getPendingDietMeals(DAY, 'meal-1')).toHaveLength(1);
  });
});

describe('CP-N3.3 — M15: erro inesperado não é "sem rede"', () => {
  it('DietServiceError inesperado → unknown (não vai para a fila)', () => {
    const error = new DietServiceError('x', 'errors.unexpected' as never, undefined, undefined, undefined, [], false, true);
    expect(classifyQueueError(error)).toEqual({ kind: 'unknown' });
    expect(shouldQueueAfterError(error)).toBe(false);
  });

  it('dietPlan/meal-not-found é definitivo', () => {
    const error = new DietServiceError('x', 'errors.unexpected' as never, DIET_PLAN_ERROR_CODES.mealNotFound, 404);
    expect(classifyQueueError(error).kind).toBe('permanent');
  });
});
