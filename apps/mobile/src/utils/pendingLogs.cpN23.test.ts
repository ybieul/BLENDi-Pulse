// CP-N2.3 — Fila ÚNICA (blend, registro rápido e água): migração do item
// antigo, formato novo, dono por item, item desconhecido preservado, JSON
// ilegível em quarentena; envio espaçado (150 itens sem rajada), 429 com
// Retry-After sem gastar tentativa, reenvio sem duplicar, recusa definitiva
// no meio sem travar o resto, item de outra conta nunca enviado, 5xx para o
// envio e gasta UMA tentativa.

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN23Stores?: MockStores };
  holder.__cpN23Stores ??= new Map();
  return holder.__cpN23Stores;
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

import { AxiosError, CanceledError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { QueryClient } from '@tanstack/react-query';
import type { CreateBlendLogInput, CreateFoodLogInput, LocalDate } from '@blendi/shared';

import { api } from '../config/api';
import { useAuthStore } from '../store/auth.store';
import { generateClientRequestId } from './clientRequestId.utils';
import {
  addPendingBlend,
  addPendingFoodLog,
  addPendingHydrationLog,
  getPendingBlends,
  getPendingLogs,
  restorePendingBlendsForUser,
  setPendingLogOwnerResolver,
  stashPendingBlendsForUser,
} from './pendingBlends.utils';
import { setQueueSendTimingForTests, setQueueSleepForTests, triggerReconnectSync } from './reconnectSync.utils';
import { runSessionEndHandlers } from './sessionEnd.utils';
import { showPersistentToast, showToast } from './toast.events';
import { trackEvent } from '../services/analytics.service';

const QUEUE_KEY = 'pending_blend_logs';
const DAY = '2026-12-14' as LocalDate;

const queueStore = () => {
  const stores = mockAllStores();
  if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
  return stores.get('blendi-pulse') as Map<string, string>;
};

const blendInput = {
  recipeName: 'Shake',
  protein: 30,
  carbs: 20,
  fat: 5,
  calories: 250,
  blendiModel: 'Lite',
  durationSeconds: 60,
} as CreateBlendLogInput;

function foodBody(overrides: Partial<CreateFoodLogInput> = {}): CreateFoodLogInput {
  return {
    localDate: DAY,
    mealSlot: 'lunch',
    clientRequestId: generateClientRequestId(),
    items: [{ name: 'Arroz', calories: 130, protein: 3, carbs: 28, fat: 0 }],
    ...overrides,
  };
}

// ─── Servidor falso ──────────────────────────────────────────────────────────

type Reply = { status: number; code?: string; retryAfter?: string } | 'network' | 'hang';
/** Pedidos 'hang' que viram o abort (logout) — o envio foi cancelado no ar. */
let abortedRequests = 0;
let replies: Reply[] = [];
interface Sent {
  url: string;
  body: Record<string, unknown>;
  at: number;
}
const sent: Sent[] = [];
const recorded = new Set<string>();
let fakeNow = 0;

function created(config: InternalAxiosRequestConfig, url: string, status: number, body: Record<string, unknown>) {
  const data =
    url === '/food-logs'
      ? { foodLog: { id: 'f', ...body } }
      : url === '/hydration-logs'
        ? { log: { id: 'h', amountMl: body.amountMl, createdAt: '2026-12-14T12:00:00.000Z' }, totalMl: 0, goalMl: 0, xpAwarded: 0, leveledUp: false, newLevel: null }
        : {
            log: { id: 'b', recipeName: 'Shake', protein: 30, carbs: 20, fat: 5, calories: 250, blendiModel: 'Lite', durationSeconds: 60, createdAt: '2026-12-14T12:00:00.000Z' },
            currentStreak: 1, longestStreak: 1, blendCount: 1, xpAwarded: 0, leveledUp: false, newLevel: null, totalBlends: 1,
          };
  return { status, statusText: 'OK', headers: {}, config, data: { success: true, data } };
}

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    const url = String(config.url);
    if (config.method === 'post' && ['/food-logs', '/hydration-logs', '/blend-logs'].includes(url)) {
      const body = JSON.parse(String(config.data)) as Record<string, unknown>;
      sent.push({ url, body, at: fakeNow });
      const reply = replies.shift() ?? { status: 201 };
      if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      if (reply === 'hang') {
        // Fica no ar até o envio ser cancelado (signal do axios).
        return new Promise((_resolve, reject) => {
          config.signal?.addEventListener?.('abort', () => {
            abortedRequests += 1;
            reject(new CanceledError(undefined, undefined, config));
          });
        });
      }
      if (reply.status >= 400) {
        throw new AxiosError(`status ${reply.status}`, 'ERR_BAD_REQUEST', config, {}, {
          status: reply.status,
          statusText: '',
          headers: reply.retryAfter ? { 'retry-after': reply.retryAfter } : {},
          config,
          data: { success: false, code: reply.code },
        });
      }
      // Idempotente como a API: o mesmo id devolve 200 (nunca duplica).
      const id = String(body.clientRequestId);
      const status = recorded.has(id) ? 200 : 201;
      recorded.add(id);
      return created(config, url, status, body);
    }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data: { logs: [], hydration: { entries: [] } } } };
  });

const queryClient = new QueryClient();
const sleeps: number[] = [];

beforeAll(() => {
  api.defaults.adapter = adapter;
  setPendingLogOwnerResolver(() => useAuthStore.getState().user?.id);
  // Relógio falso: a espera só avança o "agora" e é contada.
  setQueueSleepForTests(ms => {
    sleeps.push(ms);
    fakeNow += ms;
    return Promise.resolve();
  });
});

afterAll(() => {
  setQueueSleepForTests(null);
});

beforeEach(() => {
  mockAllStores().clear();
  replies = [];
  sent.length = 0;
  sleeps.length = 0;
  recorded.clear();
  fakeNow = 0;
  abortedRequests = 0;
  jest.mocked(trackEvent).mockClear();
  jest.mocked(showToast).mockClear();
  jest.mocked(showPersistentToast).mockClear();
  useAuthStore.setState({ user: { id: 'user-A' } } as never);
});

describe('CP-N2.3 — formato da fila e migração', () => {
  it('item antigo (sem type) vira blend sem perder nada e é regravado UMA vez com o mesmo id', () => {
    const legacy = {
      ...blendInput,
      localId: '1700000000000',
      queuedAt: '2026-12-01T12:00:00.000Z',
      attemptCount: 1,
      clientRequestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      localDate: '2026-12-01',
      mealSlot: 'lunch',
      completedAt: '2026-12-01T11:59:00.000Z',
    };
    queueStore().set(QUEUE_KEY, JSON.stringify([legacy]));
    const [item] = getPendingLogs();
    expect(item).toMatchObject({ ...legacy, type: 'blend', loggedAt: legacy.completedAt });
    const stored = JSON.parse(queueStore().get(QUEUE_KEY) as string) as Array<Record<string, unknown>>;
    expect(stored[0]?.type).toBe('blend');
    expect(getPendingBlends()).toHaveLength(1);
  });

  it('item guardado no logout (formato antigo) volta no login da conta e é migrado', () => {
    queueStore().set('pending_blend_logs:user-A', JSON.stringify([{ ...blendInput, localId: '1', queuedAt: '2026-12-01T12:00:00.000Z', attemptCount: 0 }]));
    expect(restorePendingBlendsForUser('user-A')).toBe(1);
    expect(getPendingLogs()[0]).toMatchObject({ type: 'blend', ownerId: 'user-A' });
  });

  it('registro rápido e água guardam id, dia, refeição, corpo, queuedAt e o dono', () => {
    const body = foodBody({ mealSlot: 'dinner' });
    addPendingFoodLog(body, new Date('2026-12-14T21:00:00.000Z'));
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: DAY });
    const [food, water] = getPendingLogs();
    expect(food).toMatchObject({
      type: 'food',
      clientRequestId: body.clientRequestId,
      localDate: DAY,
      mealSlot: 'dinner',
      loggedAt: '2026-12-14T21:00:00.000Z',
      ownerId: 'user-A',
      body,
    });
    expect(typeof food?.queuedAt).toBe('string');
    expect(water).toMatchObject({ type: 'hydration', localDate: DAY, ownerId: 'user-A' });
    expect(getPendingBlends()).toHaveLength(0);
  });

  it('o mesmo clientRequestId na fila é substituído (nunca dois)', () => {
    const body = foodBody();
    addPendingFoodLog(body);
    addPendingFoodLog(body);
    expect(getPendingLogs()).toHaveLength(1);
  });

  it('tipo desconhecido fica guardado como veio e nunca é lido como blend', () => {
    const future = { type: 'photo', localId: 'x', queuedAt: '2026-12-14T00:00:00.000Z', attemptCount: 0, foo: 1 };
    queueStore().set(QUEUE_KEY, JSON.stringify([future]));
    addPendingFoodLog(foodBody());
    expect(getPendingLogs()).toHaveLength(1);
    const stored = JSON.parse(queueStore().get(QUEUE_KEY) as string) as Array<Record<string, unknown>>;
    expect(stored).toContainEqual(future);
  });

  it('JSON ilegível vai para a quarentena em vez de sumir calado', () => {
    queueStore().set(QUEUE_KEY, '{quebrado');
    expect(getPendingLogs()).toEqual([]);
    expect(queueStore().get('pending_blend_logs_unreadable')).toBe('{quebrado');
  });

  it('logout guarda cada item no nome do SEU dono', () => {
    addPendingFoodLog(foodBody());
    useAuthStore.setState({ user: { id: 'user-B' } } as never);
    addPendingFoodLog(foodBody());
    stashPendingBlendsForUser('user-B');
    expect(getPendingLogs()).toEqual([]);
    expect(JSON.parse(queueStore().get('pending_blend_logs:user-A') as string)).toHaveLength(1);
    expect(JSON.parse(queueStore().get('pending_blend_logs:user-B') as string)).toHaveLength(1);
  });
});

describe('CP-N2.3 — envio espaçado e sem duplicar', () => {
  it('150 itens sobem um por vez, com pausa entre eles (nunca rajada)', async () => {
    for (let index = 0; index < 150; index += 1) {
      if (index % 3 === 0) addPendingFoodLog(foodBody());
      else if (index % 3 === 1) addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: DAY });
      else addPendingBlend({ ...blendInput });
    }
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(150);
    expect(getPendingLogs()).toEqual([]);
    expect(sleeps).toHaveLength(149);
    // No máximo 1 envio a cada QUEUE_SEND_TIMING.spacingMs: 150 POST/min no pior caso.
    for (let index = 1; index < sent.length; index += 1) {
      expect(sent[index].at - sent[index - 1].at).toBeGreaterThanOrEqual(400);
    }
    const perMinute = sent.filter(item => item.at < 60_000).length;
    expect(perMinute).toBeLessThanOrEqual(150);
  });

  it('em ordem de queuedAt, cada um pela rota do seu tipo, com o corpo do momento do registro', async () => {
    const body = foodBody({ mealSlot: 'breakfast' });
    addPendingFoodLog(body);
    addPendingHydrationLog({ amountMl: 300, clientRequestId: generateClientRequestId(), localDate: DAY });
    await triggerReconnectSync(queryClient);
    expect(sent.map(item => item.url)).toEqual(['/food-logs', '/hydration-logs']);
    // CP-N4.5 — + a hora do toque (loggedAt: o instante em que entrou na fila).
    const { loggedAt: foodLoggedAt, ...foodRest } = sent[0]?.body as { loggedAt?: string };
    expect(foodRest).toEqual(body);
    expect(Number.isNaN(Date.parse(String(foodLoggedAt)))).toBe(false);
    expect(sent[1]?.body).toMatchObject({ amountMl: 300, localDate: DAY });
    expect(typeof (sent[1]?.body as { loggedAt?: string }).loggedAt).toBe('string');
  });

  it('429 com Retry-After: espera o pedido e manda o MESMO item de novo, sem gastar tentativa', async () => {
    addPendingFoodLog(foodBody());
    replies = [{ status: 429, code: 'auth/too-many-requests', retryAfter: '7' }];
    await triggerReconnectSync(queryClient);
    expect(sleeps).toContain(7000);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.body.clientRequestId).toBe(sent[1]?.body.clientRequestId);
    expect(getPendingLogs()).toEqual([]);
  });

  it('429 sem Retry-After: backoff; 429 que não passa para o envio e o item fica (tentativas intactas)', async () => {
    addPendingFoodLog(foodBody());
    replies = [{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }];
    await triggerReconnectSync(queryClient);
    expect(sleeps).toEqual([2000, 4000, 8000]);
    expect(getPendingLogs()).toHaveLength(1);
    expect(getPendingLogs()[0]?.attemptCount).toBe(0);
  });

  it('reenvio do mesmo item (resposta perdida) não duplica: 200 também tira da fila', async () => {
    const body = foodBody();
    recorded.add(body.clientRequestId);
    addPendingFoodLog(body);
    await triggerReconnectSync(queryClient);
    expect(getPendingLogs()).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('recusa definitiva no meio: sai com UM aviso (dia e motivo) e o resto segue', async () => {
    addPendingFoodLog(foodBody());
    addPendingFoodLog(foodBody({ localDate: '2026-11-01' as LocalDate }));
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: DAY });
    replies = [{ status: 201 }, { status: 400, code: 'foodLog/date-out-of-window' }, { status: 201 }];
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(3);
    expect(getPendingLogs()).toEqual([]);
    expect(showToast).toHaveBeenCalledTimes(1);
    const message = String(jest.mocked(showToast).mock.calls[0]?.[0] && (jest.mocked(showToast).mock.calls[0][0] as { message: string }).message);
    expect(message).toContain('queue.refusedOutOfWindow');
    expect(message).toContain('01/11');
  });

  it('sem rede: para sem gastar tentativa', async () => {
    addPendingFoodLog(foodBody());
    addPendingFoodLog(foodBody());
    replies = ['network'];
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(1);
    expect(getPendingLogs().map(item => item.attemptCount)).toEqual([0, 0]);
  });

  it('5xx: gasta UMA tentativa no item (mesma posição) e para o envio', async () => {
    addPendingFoodLog(foodBody());
    addPendingFoodLog(foodBody());
    replies = [{ status: 503 }];
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(1);
    expect(getPendingLogs().map(item => item.attemptCount)).toEqual([1, 0]);
  });

  it('item de OUTRA conta nunca é enviado (fica para o dono)', async () => {
    useAuthStore.setState({ user: { id: 'user-B' } } as never);
    addPendingFoodLog(foodBody());
    useAuthStore.setState({ user: { id: 'user-A' } } as never);
    addPendingFoodLog(foodBody());
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(1);
    expect(getPendingLogs()).toHaveLength(1);
    expect(getPendingLogs()[0]?.ownerId).toBe('user-B');
  });

  it('"Tentar de novo" do aviso fixo não põe o item de A na fila de B', async () => {
    const body = foodBody();
    addPendingFoodLog(body);
    // 3 erros 5xx em 3 envios → sai com o aviso fixo.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      replies = [{ status: 500 }];
      await triggerReconnectSync(queryClient);
    }
    expect(getPendingLogs()).toEqual([]);
    const retry = jest.mocked(showPersistentToast).mock.calls[0]?.[1] as { onPress: () => void };
    useAuthStore.setState({ user: { id: 'user-B' } } as never);
    retry.onPress();
    expect(getPendingLogs()).toEqual([]);
    useAuthStore.setState({ user: { id: 'user-A' } } as never);
    retry.onPress();
    expect(getPendingLogs()[0]?.clientRequestId).toBe(body.clientRequestId);
  });
});

describe('CP-N2.3 — ritmo configurável', () => {
  it('setQueueSendTimingForTests muda e devolve o anterior', () => {
    const previous = setQueueSendTimingForTests({ spacingMs: 0 });
    expect(previous.spacingMs).toBe(400);
    setQueueSendTimingForTests(previous);
  });
});

// ─── Correções pedidas depois da revisão (achados #11, #12 e #3) ─────────────

async function waitFor(condition: () => boolean): Promise<void> {
  for (let tick = 0; tick < 200 && !condition(); tick += 1) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  expect(condition()).toBe(true);
}

describe('CP-N2.3 #11 — logout cancela a rodada da fila', () => {
  it('o pedido no ar é abortado, nada mais sai, a fila fica intacta e nada é invalidado', async () => {
    addPendingFoodLog(foodBody());
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: DAY });
    replies = ['hang'];
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    try {
      const run = triggerReconnectSync(queryClient);
      await waitFor(() => sent.length === 1);

      runSessionEndHandlers();
      await run;

      expect(abortedRequests).toBe(1);
      expect(sent).toHaveLength(1);
      expect(getPendingLogs()).toHaveLength(2);
      expect(getPendingLogs().map(item => item.attemptCount)).toEqual([0, 0]);
      expect(showToast).not.toHaveBeenCalled();
      expect(showPersistentToast).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
    } finally {
      invalidate.mockRestore();
    }
  });

  it('logout durante a espera do 429: não manda o item de novo', async () => {
    addPendingFoodLog(foodBody());
    replies = [{ status: 429, retryAfter: '5' }];
    setQueueSleepForTests(ms => {
      sleeps.push(ms);
      runSessionEndHandlers();
      return Promise.resolve();
    });
    try {
      await triggerReconnectSync(queryClient);
    } finally {
      setQueueSleepForTests(ms => {
        sleeps.push(ms);
        fakeNow += ms;
        return Promise.resolve();
      });
    }
    expect(sent).toHaveLength(1);
    expect(getPendingLogs()).toHaveLength(1);
  });

  it('a rodada seguinte (novo login) envia normalmente', async () => {
    addPendingFoodLog(foodBody());
    replies = ['hang'];
    const run = triggerReconnectSync(queryClient);
    await waitFor(() => sent.length === 1);
    runSessionEndHandlers();
    await run;

    await triggerReconnectSync(queryClient);
    expect(getPendingLogs()).toEqual([]);
    expect(sent).toHaveLength(2);
  });
});

describe('CP-N2.3 #12 — blend_completed só no 201', () => {
  const pendingBlend = (clientRequestId = generateClientRequestId()) => ({
    ...blendInput,
    clientRequestId,
    localDate: DAY,
    mealSlot: 'lunch' as const,
    completedAt: '2026-12-14T12:00:00.000Z',
  });
  const blendEvents = () => jest.mocked(trackEvent).mock.calls.filter(([name]) => name === 'blend_completed');

  it('blend gravado agora pela fila (201): um evento', async () => {
    addPendingBlend(pendingBlend());
    await triggerReconnectSync(queryClient);
    expect(blendEvents()).toHaveLength(1);
  });

  it('reenvio do mesmo blend (200): nenhum evento', async () => {
    const id = generateClientRequestId();
    recorded.add(id);
    addPendingBlend(pendingBlend(id));
    await triggerReconnectSync(queryClient);
    expect(getPendingLogs()).toEqual([]);
    expect(blendEvents()).toHaveLength(0);
  });

  it('só enfileirar: nenhum evento', () => {
    addPendingBlend(pendingBlend());
    expect(blendEvents()).toHaveLength(0);
  });
});

describe('CP-N2.3 #3 — 409 de clientRequestId cruzado', () => {
  it('é recusa definitiva: sai da fila com aviso e o resto segue', async () => {
    addPendingFoodLog(foodBody());
    addPendingFoodLog(foodBody());
    replies = [{ status: 409, code: 'foodLog/client-request-id-conflict' }, { status: 201 }];
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(2);
    expect(getPendingLogs()).toEqual([]);
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});
