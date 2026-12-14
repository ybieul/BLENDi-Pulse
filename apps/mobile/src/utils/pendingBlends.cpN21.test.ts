// CP-N2.1 — Apagar no Diário um blend que ainda está na fila offline.
// Achado: o envio percorre uma cópia da fila; um item apagado no meio era
// mandado mesmo assim e uma falha o devolvia à fila (o blend "voltava").
// Agora: item segurado (janela do Desfazer) não é enviado; apagado (lápide)
// não é enviado nem volta; resposta que chega depois do apagar é desfeita
// no servidor (DELETE /food-logs pelo clientRequestId).

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN21Stores?: MockStores };
  holder.__cpN21Stores ??= new Map();
  return holder.__cpN21Stores;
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
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('./toast.events', () => ({ showToast: jest.fn(), showPersistentToast: jest.fn() }));
jest.mock('../store/auth.store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const { create } = require('zustand') as typeof import('zustand');
  return { useAuthStore: create(() => ({ user: null as { id: string } | null })) };
});

import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { QueryClient } from '@tanstack/react-query';
import type { CreateBlendLogInput } from '@blendi/shared';

import { api } from '../config/api';
import { useAuthStore } from '../store/auth.store';
import {
  addPendingBlend,
  getPendingBlends,
  holdPendingBlend,
  isPendingBlendTombstoned,
  releasePendingBlend,
  removePendingBlendByClientRequestId,
  resetPendingBlendDeletionStateForTests,
  subscribePendingBlends,
} from './pendingBlends.utils';
import { triggerReconnectSync } from './reconnectSync.utils';
import { showPersistentToast, showToast } from './toast.events';


const blendInput = {
  recipeName: 'Shake da Ana',
  protein: 30,
  carbs: 20,
  fat: 5,
  calories: 250,
  blendiModel: 'Lite',
  durationSeconds: 60,
} as CreateBlendLogInput;

// ─── Servidor falso ──────────────────────────────────────────────────────────

type Reply = { status: number; code?: string } | 'network';
let replies: Reply[] = [];
const sentBodies: Array<Record<string, unknown>> = [];

function createdResponse(config: InternalAxiosRequestConfig, status: number) {
  return {
    status,
    statusText: 'OK',
    headers: {},
    config,
    data: {
      success: true,
      data: {
        log: { id: 'blend-1', recipeName: 'Shake da Ana', protein: 30, carbs: 20, fat: 5, calories: 250, blendiModel: 'Lite', durationSeconds: 60, createdAt: '2026-12-08T12:00:00.000Z' },
        currentStreak: 1, longestStreak: 1, blendCount: 1, xpAwarded: status === 201 ? 10 : 0, leveledUp: false, newLevel: null, totalBlends: 1,
      },
    },
  };
}

const adapter: AxiosAdapter = config => Promise.resolve().then(() => {
  if (config.url === '/blend-logs' && config.method === 'post') {
    sentBodies.push(JSON.parse(String(config.data)) as Record<string, unknown>);
    const reply = replies.shift() ?? { status: 201 };
    if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    if (reply.status >= 400) {
      throw new AxiosError(`Request failed with status code ${reply.status}`, 'ERR_BAD_REQUEST', config, {}, {
        status: reply.status, statusText: '', headers: {}, config, data: { success: false, code: reply.code },
      });
    }
    return createdResponse(config, reply.status);
  }
  if (config.url === '/nutrition/day' && config.method === 'get') {
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data: serverDay() } };
  }
  if (config.url?.startsWith('/food-logs/') && config.method === 'delete') {
    deletedFoodLogs.push(config.url.slice('/food-logs/'.length));
    return { status: 204, statusText: 'No Content', headers: {}, config, data: '' };
  }
  return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true } };
});

// Dia no servidor: o FoodLog do blend leva o MESMO clientRequestId do envio.
let serverBlendRequestIds: string[] = [];
const deletedFoodLogs: string[] = [];
function serverDay() {
  return {
    localDate: '2026-12-11',
    logs: serverBlendRequestIds.map((clientRequestId, index) => ({
      id: `food-${index}`,
      source: 'blend',
      clientRequestId,
    })),
  };
}

const queryClient = new QueryClient();

beforeAll(() => {
  api.defaults.adapter = adapter;
});

beforeEach(() => {
  mockAllStores().clear();
  replies = [];
  sentBodies.length = 0;
  serverBlendRequestIds = [];
  deletedFoodLogs.length = 0;
  resetPendingBlendDeletionStateForTests();
  jest.mocked(showToast).mockClear();
  jest.mocked(showPersistentToast).mockClear();
  useAuthStore.setState({ user: { id: 'user-A' } } as never);
});

describe('CP-N2.1 — apagar item da fila', () => {
  it('sai da fila pelo clientRequestId, grava lápide e avisa quem mostra a fila', () => {
    const listener = jest.fn();
    const unsubscribe = subscribePendingBlends(listener);
    const item = addPendingBlend(blendInput);
    expect(removePendingBlendByClientRequestId(item.clientRequestId.toUpperCase())).toBe(true);
    expect(getPendingBlends()).toEqual([]);
    expect(isPendingBlendTombstoned(item.clientRequestId)).toBe(true);
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it('segurado pelo Desfazer: o envio pula (fica na fila); solto, envia', async () => {
    const item = addPendingBlend(blendInput);
    holdPendingBlend(item.clientRequestId);
    await triggerReconnectSync(queryClient);
    expect(sentBodies).toHaveLength(0);
    expect(getPendingBlends()).toHaveLength(1);

    releasePendingBlend(item.clientRequestId);
    await triggerReconnectSync(queryClient);
    expect(sentBodies).toHaveLength(1);
    expect(getPendingBlends()).toEqual([]);
  });

  it('apagado durante o envio: não é mandado (a cópia lida antes não vale)', async () => {
    const first = addPendingBlend(blendInput);
    const second = addPendingBlend({ ...blendInput, recipeName: 'Segundo' });
    // O primeiro envio está no ar quando o segundo é apagado.
    replies = [{ status: 201 }];
    const run = triggerReconnectSync(queryClient);
    removePendingBlendByClientRequestId(second.clientRequestId);
    await run;
    expect(sentBodies.map(body => body.clientRequestId)).toEqual([first.clientRequestId]);
    expect(getPendingBlends()).toEqual([]);
  });

  it('falha depois de apagado: não volta para a fila', async () => {
    const item = addPendingBlend(blendInput);
    replies = [{ status: 500 }];
    const run = triggerReconnectSync(queryClient);
    removePendingBlendByClientRequestId(item.clientRequestId);
    await run;
    expect(getPendingBlends()).toEqual([]);
    expect(showPersistentToast).not.toHaveBeenCalled();
  });

  it('resposta que chega depois do apagar: o blend é apagado no servidor também', async () => {
    const item = addPendingBlend(blendInput);
    serverBlendRequestIds = [item.clientRequestId];
    replies = [{ status: 201 }];
    const run = triggerReconnectSync(queryClient);
    removePendingBlendByClientRequestId(item.clientRequestId);
    await run;
    expect(deletedFoodLogs).toEqual(['food-0']);
    expect(getPendingBlends()).toEqual([]);
  });

  it('o envio avisa o Diário (dia e período invalidados)', async () => {
    const spy = jest.spyOn(queryClient, 'invalidateQueries');
    addPendingBlend(blendInput);
    await triggerReconnectSync(queryClient);
    const keys = spy.mock.calls.map(([filters]) => (filters as { queryKey: unknown[] }).queryKey);
    expect(keys).toEqual(expect.arrayContaining([['nutritionDay'], ['nutritionHistory']]));
    spy.mockRestore();
  });
});
