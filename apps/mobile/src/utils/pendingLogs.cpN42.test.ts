// CP-N4.2 — Check de suplemento offline pela fila única:
//   • 'supplement_check' (check e uncheck) entra com dia e id do toque;
//     item antigo/desconhecido não quebra a leitura;
//   • envio na rota do check com { localDate, clientRequestId }, na ordem;
//   • 429 espera sem gastar tentativa; recusa definitiva (saiu do stack,
//     fora da janela) sai da fila com aviso; item de outra conta não vai;
//   • toggleSupplementOrQueue: offline → fila; com toque do mesmo suplemento
//     e dia na fila → fila (mantém a ordem); erro de rede → fila; recusa → erro;
//   • withPendingSupplementChecks: soma/tira sem passar da meta nem de zero,
//     ignora o que o servidor já aplicou (todayRequestIds).
type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN42QueueStores?: MockStores };
  holder.__cpN42QueueStores ??= new Map();
  return holder.__cpN42QueueStores;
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
import { withPendingSupplementChecks } from '../features/diary/supplementQueue.utils';
import type { SupplementStackItem } from '../services/supplementStack.service';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import { generateClientRequestId } from './clientRequestId.utils';
import { toggleSupplementOrQueue } from './offlineSubmit.utils';
import {
  addPendingSupplementCheck,
  getPendingLogs,
  getPendingSupplementChecks,
  setPendingLogOwnerResolver,
  type PendingSupplementCheckBody,
} from './pendingBlends.utils';
import { setQueueSleepForTests, triggerReconnectSync } from './reconnectSync.utils';
import { showToast } from './toast.events';

const QUEUE_KEY = 'pending_blend_logs';
const DAY = '2026-12-14' as LocalDate;

const queueStore = () => {
  const stores = mockAllStores();
  if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
  return stores.get('blendi-pulse') as Map<string, string>;
};

function tap(action: 'check' | 'uncheck' = 'check', overrides: Partial<PendingSupplementCheckBody> = {}): PendingSupplementCheckBody {
  return { action, localDate: DAY, clientRequestId: generateClientRequestId(), ...overrides };
}

type Reply = { status: number; code?: string; retryAfter?: string } | 'network';
let replies: Reply[] = [];
const sent: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    const url = String(config.url);
    if (url.endsWith('/check')) {
      const body = config.data ? (JSON.parse(String(config.data)) as Record<string, unknown>) : {};
      sent.push({ method: String(config.method), url, body });
      const reply = replies.shift() ?? { status: 200 };
      if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      if (reply.status >= 400) {
        throw new AxiosError(`status ${reply.status}`, 'ERR_BAD_REQUEST', config, {}, {
          status: reply.status,
          statusText: '',
          headers: reply.retryAfter ? { 'retry-after': reply.retryAfter } : {},
          config,
          data: { success: false, code: reply.code },
        });
      }
      const data = config.method === 'post'
        ? { log: { id: 'l', supplementId: 's', supplementName: 'x', logDate: DAY, consumedCount: 1, createdAt: '2026-12-14T12:00:00.000Z' } }
        : {};
      return { status: reply.status, statusText: 'OK', headers: {}, config, data: { success: true, data } };
    }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data: { stack: [] } } };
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
  useNetworkStore.setState({ isConnected: true, isInternetReachable: true });
});

describe('CP-N4.2 — fila: supplement_check', () => {
  it('check e uncheck entram com dia, id e dono; a leitura devolve na ordem do toque', () => {
    const first = addPendingSupplementCheck('vitd', tap('check'), new Date('2026-12-14T08:00:00.000Z'));
    const second = addPendingSupplementCheck('vitd', tap('uncheck'), new Date('2026-12-14T08:01:00.000Z'));
    const items = getPendingSupplementChecks(getPendingLogs(), DAY);
    expect(items.map(item => item.body.action)).toEqual(['check', 'uncheck']);
    expect(items.map(item => item.clientRequestId)).toEqual([first.clientRequestId, second.clientRequestId]);
    expect(items[0]).toMatchObject({ type: 'supplement_check', supplementId: 'vitd', localDate: DAY, ownerId: 'user-A' });
    expect(getPendingSupplementChecks(getPendingLogs(), '2026-12-13' as LocalDate)).toHaveLength(0);
  });

  it('item de outra conta não aparece nem é enviado', async () => {
    addPendingSupplementCheck('vitd', tap());
    useAuthStore.setState({ user: { id: 'user-B' } } as never);
    expect(getPendingSupplementChecks(getPendingLogs(), DAY)).toHaveLength(0);
    await triggerReconnectSync(queryClient);
    expect(sent).toHaveLength(0);
  });

  it('item malformado (sem ação) não derruba a fila', () => {
    queueStore().set(QUEUE_KEY, JSON.stringify([
      { type: 'supplement_check', localId: 'x', queuedAt: '2026-12-14T08:00:00.000Z', attemptCount: 0, clientRequestId: generateClientRequestId(), localDate: DAY, supplementId: 'vitd', body: {} },
    ]));
    expect(() => getPendingLogs()).not.toThrow();
    expect(getPendingSupplementChecks(getPendingLogs(), DAY)).toHaveLength(0);
  });

  it('envio: POST/DELETE na rota do check com o dia e o id, na ordem, e sai da fila', async () => {
    const check = tap('check');
    const uncheck = tap('uncheck');
    addPendingSupplementCheck('vitd', check);
    addPendingSupplementCheck('vitd', uncheck);
    await triggerReconnectSync(queryClient);
    expect(sent.map(entry => `${entry.method} ${entry.url}`)).toEqual([
      'post /supplement-stack/vitd/check',
      'delete /supplement-stack/vitd/check',
    ]);
    expect(sent[0]?.body).toEqual({ localDate: DAY, clientRequestId: check.clientRequestId });
    expect(sent[1]?.body).toEqual({ localDate: DAY, clientRequestId: uncheck.clientRequestId });
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('429: espera o Retry-After e reenvia o MESMO id (o servidor não conta duas vezes)', async () => {
    const body = tap();
    addPendingSupplementCheck('vitd', body);
    replies = [{ status: 429, retryAfter: '1' }];
    await triggerReconnectSync(queryClient);
    expect(sent.map(entry => entry.body.clientRequestId)).toEqual([body.clientRequestId, body.clientRequestId]);
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('sem rede: fica na fila', async () => {
    addPendingSupplementCheck('vitd', tap());
    replies = ['network'];
    await triggerReconnectSync(queryClient);
    expect(getPendingSupplementChecks(getPendingLogs(), DAY)).toHaveLength(1);
  });

  it.each(['supplement/not-found', 'foodlog/date-out-of-window'])('recusa definitiva (%s): sai da fila com aviso, o resto segue', async code => {
    addPendingSupplementCheck('gone', tap());
    addPendingSupplementCheck('vitd', tap());
    replies = [{ status: code === 'supplement/not-found' ? 404 : 400, code }];
    await triggerReconnectSync(queryClient);
    expect(sent.map(entry => entry.url)).toEqual(['/supplement-stack/gone/check', '/supplement-stack/vitd/check']);
    expect(getPendingLogs()).toHaveLength(0);
    expect(String((jest.mocked(showToast).mock.calls[0]?.[0] as { message?: string } | undefined)?.message)).toContain('queue.refused');
  });
});

describe('CP-N4.2 — toggleSupplementOrQueue', () => {
  it('offline: vai para a fila sem tentar', async () => {
    useNetworkStore.setState({ isConnected: false });
    await expect(toggleSupplementOrQueue('vitd', tap())).resolves.toEqual({ status: 'queued' });
    expect(sent).toHaveLength(0);
    expect(getPendingSupplementChecks(getPendingLogs(), DAY)).toHaveLength(1);
  });

  it('online: envia direto com o dia e o id', async () => {
    const body = tap();
    await expect(toggleSupplementOrQueue('vitd', body)).resolves.toMatchObject({ status: 'saved' });
    expect(sent[0]?.body).toEqual({ localDate: DAY, clientRequestId: body.clientRequestId });
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('online com toque do mesmo suplemento e dia na fila: entra atrás dele (não fura a ordem)', async () => {
    addPendingSupplementCheck('vitd', tap('check'));
    await expect(toggleSupplementOrQueue('vitd', tap('uncheck'))).resolves.toEqual({ status: 'queued' });
    expect(sent).toHaveLength(0);
    await expect(toggleSupplementOrQueue('other', tap('check'))).resolves.toMatchObject({ status: 'saved' });
    expect(sent.map(entry => entry.url)).toEqual(['/supplement-stack/other/check']);
  });

  it('erro de rede no envio: vai para a fila; recusa definitiva: mostra o erro', async () => {
    replies = ['network'];
    await expect(toggleSupplementOrQueue('vitd', tap())).resolves.toEqual({ status: 'queued' });
    replies = [{ status: 404, code: 'supplement/not-found' }];
    await expect(toggleSupplementOrQueue('gone', tap())).rejects.toMatchObject({ apiCode: 'supplement/not-found' });
    expect(getPendingSupplementChecks(getPendingLogs(), DAY).map(item => item.supplementId)).toEqual(['vitd']);
  });
});

describe('CP-N4.2 — withPendingSupplementChecks', () => {
  const item = (overrides: Partial<SupplementStackItem> = {}): SupplementStackItem =>
    ({
      supplementId: 'vitd',
      name: 'Vitamina D',
      dosage: '1',
      timing: 'morning',
      active: true,
      dailyTargetCount: 2,
      consumedTodayCount: 0,
      checkedToday: false,
      checkedAt: null,
      ...overrides,
    }) as SupplementStackItem;

  it('sem fila: devolve o que veio do servidor', () => {
    const stack = [item()];
    expect(withPendingSupplementChecks(stack, [])).toEqual(stack);
  });

  it('soma e tira sem passar da meta nem de zero, marca "aguardando envio"', () => {
    const checks = [tap('check'), tap('check'), tap('check')].map(body => addPendingSupplementCheck('vitd', body));
    const [row] = withPendingSupplementChecks([item()], checks);
    expect(row).toMatchObject({ consumedTodayCount: 2, checkedToday: true, pendingSync: true });
    const unchecks = [tap('uncheck'), tap('uncheck'), tap('uncheck')].map(body => addPendingSupplementCheck('vitd', body));
    const [back] = withPendingSupplementChecks([item({ consumedTodayCount: 1 })], unchecks);
    expect(back).toMatchObject({ consumedTodayCount: 0, checkedToday: false, checkedAt: null, pendingSync: true });
  });

  it('toque que o servidor já aplicou (todayRequestIds) não conta de novo', () => {
    const applied = addPendingSupplementCheck('vitd', tap('check'));
    const [row] = withPendingSupplementChecks(
      [item({ consumedTodayCount: 1, todayRequestIds: [applied.clientRequestId.toUpperCase()] })],
      [applied],
    );
    expect(row).toMatchObject({ consumedTodayCount: 1 });
    expect(row?.pendingSync).toBeUndefined();
  });

  it('toque de outro suplemento não mexe neste', () => {
    const other = addPendingSupplementCheck('omega', tap('check'));
    const [row] = withPendingSupplementChecks([item()], [other]);
    expect(row).toMatchObject({ consumedTodayCount: 0 });
    expect(row?.pendingSync).toBeUndefined();
  });
});
