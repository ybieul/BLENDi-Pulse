// CP-N1.2 — Fila offline de blends com id do envio e dia do blend:
// item novo nasce com clientRequestId (UUID v4) e localDate; item antigo
// ganha os dois uma vez (e é regravado); o reenvio usa o MESMO id; 200 de
// reenvio tira da fila; 409 do teto (e outras recusas definitivas) tira e
// avisa; sem rede não gasta tentativa.

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN12Stores?: MockStores };
  holder.__cpN12Stores ??= new Map();
  return holder.__cpN12Stores;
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
import { MEAL_SLOTS, localHour, mealSlotForLocalHour, type CreateBlendLogInput } from '@blendi/shared';

import { api } from '../config/api';
import { createBlendLog } from '../services/blendLog.service';
import { useAuthStore } from '../store/auth.store';
import { formatUuidV4, generateClientRequestId, isClientRequestId } from './clientRequestId.utils';
import {
  addPendingBlend,
  createBlendSubmissionIds,
  getPendingBlends,
  restorePendingBlendsForUser,
  stashPendingBlendsForUser,
} from './pendingBlends.utils';
import { triggerReconnectSync } from './reconnectSync.utils';
import { showPersistentToast, showToast } from './toast.events';

const QUEUE_KEY = 'pending_blend_logs';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

const blendInput = {
  recipeName: 'Shake da Ana',
  protein: 30,
  carbs: 20,
  fat: 5,
  calories: 250,
  blendiModel: 'Lite',
  durationSeconds: 60,
} as CreateBlendLogInput;

const queueStore = () => {
  const stores = mockAllStores();
  if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
  return stores.get('blendi-pulse') as Map<string, string>;
};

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
  return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true } };
});

const queryClient = new QueryClient();

beforeAll(() => {
  api.defaults.adapter = adapter;
});

beforeEach(() => {
  mockAllStores().clear();
  replies = [];
  sentBodies.length = 0;
  jest.mocked(showToast).mockClear();
  jest.mocked(showPersistentToast).mockClear();
  useAuthStore.setState({ user: { id: 'user-A' } } as never);
});

describe('CP-N1.2 — id do envio (UUID v4)', () => {
  it('gera UUID v4 em minúsculas, diferente a cada chamada', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateClientRequestId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });

  it('ajusta versão e variante de quaisquer 16 bytes', () => {
    expect(formatUuidV4(new Uint8Array(16).fill(0xff))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(formatUuidV4(new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
    expect(() => formatUuidV4(new Uint8Array(15))).toThrow(RangeError);
    expect(isClientRequestId('app-123')).toBe(false);
  });
});

describe('CP-N1.2 — itens da fila', () => {
  it('item novo nasce com clientRequestId e localDate (os do fim do blend, se vierem)', () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T15:00:00Z'));
    const withIds = addPendingBlend({ ...blendInput, ...ids });
    expect(withIds.clientRequestId).toBe(ids.clientRequestId);
    expect(withIds.localDate).toBe(ids.localDate);

    const withoutIds = addPendingBlend(blendInput);
    expect(withoutIds.clientRequestId).toMatch(UUID_V4);
    expect(withoutIds.localDate).toMatch(LOCAL_DATE);
    expect(withoutIds.localId).not.toBe(withIds.localId);
  });

  it('item antigo (sem os campos) ganha os dois UMA vez, com o dia do queuedAt, e é regravado', () => {
    // CP-N2.2a: meio-dia UTC — o mesmo dia 20 em qualquer fuso de −11 a +11
    // (com 15:00 UTC o teste falhava num aparelho a leste, como Tóquio).
    // CP-N2.2a: meio-dia NO FUSO do aparelho que roda o teste — dia 20 em
    // qualquer fuso (com 15:00 UTC fixo, falhava em Tóquio e Auckland).
    const queuedAt = new Date(2026, 10, 20, 12).toISOString();
    queueStore().set(QUEUE_KEY, JSON.stringify([{ ...blendInput, localId: '1700000000000', queuedAt, attemptCount: 1 }]));

    const [first] = getPendingBlends();
    expect(first?.clientRequestId).toMatch(UUID_V4);
    expect(first?.localDate).toBe('2026-11-20');
    expect(first?.attemptCount).toBe(1);

    // Regravado: a leitura seguinte devolve o MESMO id (não gera outro).
    const stored = JSON.parse(queueStore().get(QUEUE_KEY) as string) as Array<Record<string, unknown>>;
    expect(stored[0]?.clientRequestId).toBe(first?.clientRequestId);
    expect(getPendingBlends()[0]?.clientRequestId).toBe(first?.clientRequestId);
  });

  it('item antigo guardado no logout também ganha os campos ao voltar no login', () => {
    queueStore().set(
      'pending_blend_logs:user-A',
      JSON.stringify([{ ...blendInput, localId: '1', queuedAt: new Date(2026, 11, 1, 12).toISOString(), attemptCount: 0 }])
    );
    expect(restorePendingBlendsForUser('user-A')).toBe(1);
    const [restored] = getPendingBlends();
    expect(restored?.clientRequestId).toMatch(UUID_V4);
    expect(restored?.localDate).toBe('2026-12-01');
    expect(restorePendingBlendsForUser('user-A')).toBe(0);
  });

  it('restorePendingBlendsForUser só devolve o da própria conta', () => {
    addPendingBlend(blendInput);
    stashPendingBlendsForUser('user-A');
    expect(restorePendingBlendsForUser('user-B')).toBe(0);
    expect(getPendingBlends()).toEqual([]);
    expect(restorePendingBlendsForUser('user-A')).toBe(1);
  });
});

describe('CP-N1.2 — envio da fila', () => {
  it('o reenvio depois de uma falha usa o MESMO clientRequestId e o mesmo dia', async () => {
    const item = addPendingBlend(blendInput);
    replies = [{ status: 500 }, { status: 201 }];

    await triggerReconnectSync(queryClient);
    expect(getPendingBlends()).toHaveLength(1);
    expect(getPendingBlends()[0]?.attemptCount).toBe(1);
    await triggerReconnectSync(queryClient);

    expect(sentBodies).toHaveLength(2);
    for (const body of sentBodies) {
      expect(body.clientRequestId).toBe(item.clientRequestId);
      expect(body.localDate).toBe(item.localDate);
      expect(body.portionFraction).toBe(1);
    }
    expect(getPendingBlends()).toEqual([]);
  });

  it('200 de reenvio (já estava gravado) é sucesso: sai da fila, sem aviso', async () => {
    addPendingBlend(blendInput);
    replies = [{ status: 200 }];
    await triggerReconnectSync(queryClient);
    expect(getPendingBlends()).toEqual([]);
    expect(showToast).not.toHaveBeenCalled();
    expect(showPersistentToast).not.toHaveBeenCalled();
  });

  it('409 foodLog/daily-limit: sai da fila na hora e avisa com a mensagem do teto (sem "tentar de novo")', async () => {
    addPendingBlend(blendInput);
    addPendingBlend({ ...blendInput, recipeName: 'Outro shake' });
    replies = [{ status: 409, code: 'foodLog/daily-limit' }, { status: 201 }];

    await triggerReconnectSync(queryClient);

    expect(getPendingBlends()).toEqual([]);
    expect(sentBodies).toHaveLength(2);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(jest.mocked(showToast).mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ message: 'Shake da Ana · errors.foodlog_daily_limit' })
    );
    expect(showPersistentToast).not.toHaveBeenCalled();
  });

  it('400 foodLog/date-out-of-window (item parado há mais de 30 dias) também sai e avisa', async () => {
    addPendingBlend(blendInput);
    replies = [{ status: 400, code: 'foodLog/date-out-of-window' }];
    await triggerReconnectSync(queryClient);
    expect(getPendingBlends()).toEqual([]);
    expect(jest.mocked(showToast).mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ message: 'Shake da Ana · errors.foodlog_date_out_of_window' })
    );
  });

  it('sem rede não gasta tentativa nem tira da fila (e para o resto do envio)', async () => {
    addPendingBlend(blendInput);
    addPendingBlend(blendInput);
    for (let round = 0; round < 5; round += 1) {
      replies = ['network'];
      await triggerReconnectSync(queryClient);
    }
    expect(getPendingBlends()).toHaveLength(2);
    expect(getPendingBlends().every(item => item.attemptCount === 0)).toBe(true);
    expect(sentBodies).toHaveLength(5);
    expect(showPersistentToast).not.toHaveBeenCalled();
  });

  it('erro do servidor (5xx) continua com o limite de 3 tentativas e o "tentar de novo" mantém o id', async () => {
    const item = addPendingBlend(blendInput);
    replies = [{ status: 500 }, { status: 500 }, { status: 500 }];
    for (let round = 0; round < 3; round += 1) await triggerReconnectSync(queryClient);
    expect(getPendingBlends()).toEqual([]);
    expect(showPersistentToast).toHaveBeenCalledTimes(1);

    const action = jest.mocked(showPersistentToast).mock.calls[0]?.[1];
    action?.onPress();
    expect(getPendingBlends()[0]?.clientRequestId).toBe(item.clientRequestId);
  });

  it('sem conta logada não envia', async () => {
    addPendingBlend(blendInput);
    useAuthStore.setState({ user: null } as never);
    await triggerReconnectSync(queryClient);
    expect(sentBodies).toEqual([]);
    expect(getPendingBlends()).toHaveLength(1);
  });

  it('gatilho que chega durante um envio roda de novo no fim (a fila restaurada não fica parada)', async () => {
    addPendingBlend(blendInput);
    const first = triggerReconnectSync(queryClient);
    // Chega um item novo (ex.: fila da conta restaurada no login) e outro gatilho.
    addPendingBlend({ ...blendInput, recipeName: 'Restaurado' });
    const second = triggerReconnectSync(queryClient);
    await Promise.all([first, second]);
    expect(getPendingBlends()).toEqual([]);
    expect(sentBodies.map(body => body.recipeName).sort()).toEqual(['Restaurado', 'Shake da Ana']);
  });
});

describe('CP-N1.2 — envio online (createBlendLog)', () => {
  it('manda clientRequestId, localDate e portionFraction 1; o mesmo id num reenvio', async () => {
    const ids = createBlendSubmissionIds();
    await createBlendLog({ ...blendInput, ...ids });
    await createBlendLog({ ...blendInput, ...ids });
    expect(sentBodies.map(body => body.clientRequestId)).toEqual([ids.clientRequestId, ids.clientRequestId]);
    expect(sentBodies.every(body => body.localDate === ids.localDate && body.portionFraction === 1)).toBe(true);
  });

  it('chamador antigo sem os campos: o serviço completa (nunca sai sem id)', async () => {
    await createBlendLog(blendInput);
    expect(sentBodies[0]?.clientRequestId).toMatch(UUID_V4);
    expect(sentBodies[0]?.localDate).toMatch(LOCAL_DATE);
  });

  it('o erro diz o status HTTP (ausente quando não houve resposta)', async () => {
    replies = [{ status: 409, code: 'foodLog/daily-limit' }, 'network'];
    await expect(createBlendLog(blendInput)).rejects.toMatchObject({ httpStatus: 409, apiCode: 'foodLog/daily-limit' });
    await expect(createBlendLog(blendInput)).rejects.toMatchObject({ httpStatus: undefined });
  });
});

describe('CP-N1.2a — refeição da hora em que o blend terminou e favorito na fila', () => {
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const slotAt = (iso: string) => mealSlotForLocalHour(localHour(new Date(iso), deviceTz));

  it('o fim do blend fixa a refeição pela hora local do aparelho', () => {
    for (const iso of ['2026-12-08T03:00:00Z', '2026-12-08T11:00:00Z', '2026-12-08T16:00:00Z', '2026-12-08T22:00:00Z']) {
      const ids = createBlendSubmissionIds(new Date(iso));
      expect(ids.mealSlot).toBe(slotAt(iso));
      expect(MEAL_SLOTS).toContain(ids.mealSlot);
    }
  });

  it('item novo da fila guarda mealSlot e fromFavoriteId', () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T11:00:00Z'));
    const item = addPendingBlend({ ...blendInput, ...ids, fromFavoriteId: 'fav-123' });
    const [stored] = getPendingBlends();
    expect(item.mealSlot).toBe(ids.mealSlot);
    expect(stored?.mealSlot).toBe(ids.mealSlot);
    expect(stored?.fromFavoriteId).toBe('fav-123');
  });

  it('item antigo sem mealSlot ganha o da hora do queuedAt, uma vez, e é regravado (sem favorito para recuperar)', () => {
    const queuedAt = '2026-12-08T11:30:00.000Z';
    // Item do CP-N1.2 (já com id e dia) e item de antes (sem nada).
    const n12Id = generateClientRequestId();
    queueStore().set(
      QUEUE_KEY,
      JSON.stringify([
        { ...blendInput, localId: '1', queuedAt, attemptCount: 0, clientRequestId: n12Id, localDate: '2026-12-08' },
        { ...blendInput, localId: '2', queuedAt, attemptCount: 0 },
      ])
    );

    const [n12, legacy] = getPendingBlends();
    expect(n12?.clientRequestId).toBe(n12Id);
    expect(n12?.localDate).toBe('2026-12-08');
    expect(n12?.mealSlot).toBe(slotAt(queuedAt));
    expect(legacy?.mealSlot).toBe(slotAt(queuedAt));
    expect(legacy?.fromFavoriteId).toBeUndefined();

    const stored = JSON.parse(queueStore().get(QUEUE_KEY) as string) as Array<Record<string, unknown>>;
    expect(stored.map(item => item.mealSlot)).toEqual([slotAt(queuedAt), slotAt(queuedAt)]);
  });

  it('envio da fila manda mealSlot e fromFavoriteId; o reenvio usa os mesmos valores', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T11:00:00Z'));
    addPendingBlend({ ...blendInput, ...ids, fromFavoriteId: 'fav-123' });
    replies = [{ status: 500 }, { status: 201 }];

    await triggerReconnectSync(queryClient);
    await triggerReconnectSync(queryClient);

    expect(sentBodies).toHaveLength(2);
    for (const body of sentBodies) {
      expect(body.mealSlot).toBe(ids.mealSlot);
      expect(body.fromFavoriteId).toBe('fav-123');
      expect(body.clientRequestId).toBe(ids.clientRequestId);
    }
  });

  it('sem favorito, o envio da fila não manda fromFavoriteId', async () => {
    addPendingBlend({ ...blendInput, ...createBlendSubmissionIds() });
    await triggerReconnectSync(queryClient);
    expect(sentBodies[0]).not.toHaveProperty('fromFavoriteId');
    expect(MEAL_SLOTS).toContain(sentBodies[0]?.mealSlot);
  });

  it('"Tentar de novo" (depois de 3 falhas) mantém refeição e favorito', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T22:00:00Z'));
    addPendingBlend({ ...blendInput, ...ids, fromFavoriteId: 'fav-9' });
    replies = [{ status: 500 }, { status: 500 }, { status: 500 }];
    for (let round = 0; round < 3; round += 1) await triggerReconnectSync(queryClient);
    jest.mocked(showPersistentToast).mock.calls[0]?.[1]?.onPress();
    const [requeued] = getPendingBlends();
    expect(requeued?.mealSlot).toBe(ids.mealSlot);
    expect(requeued?.fromFavoriteId).toBe('fav-9');
    expect(requeued?.clientRequestId).toBe(ids.clientRequestId);
  });

  it('envio online manda o mealSlot do fim do blend (o mesmo no reenvio)', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T03:00:00Z'));
    await createBlendLog({ ...blendInput, ...ids });
    await createBlendLog({ ...blendInput, ...ids });
    expect(sentBodies.map(body => body.mealSlot)).toEqual([ids.mealSlot, ids.mealSlot]);
  });

  it('chamador sem mealSlot: o serviço completa pela hora de agora (nunca sai sem)', async () => {
    const { clientRequestId, localDate } = createBlendSubmissionIds();
    await createBlendLog({ ...blendInput, clientRequestId, localDate });
    expect(MEAL_SLOTS).toContain(sentBodies[0]?.mealSlot);
    expect(sentBodies[0]?.clientRequestId).toBe(clientRequestId);
  });
});

// ─── CP-N1.4b — hora em que o blend terminou ─────────────────────────────────
// O servidor conta o streak/XP de um blend enviado depois (até 36 h) pela
// hora em que ele terminou. O app gera completedAt UMA vez no fim do blend e
// manda no envio online, na fila e no "Tentar de novo"; item antigo da fila
// sem o campo usa o queuedAt.

describe('CP-N1.4b — completedAt (hora do fim do blend)', () => {
  it('o fim do blend fixa completedAt no instante em que terminou (ISO 8601)', () => {
    const ended = new Date('2026-12-08T02:00:00.000Z');
    const ids = createBlendSubmissionIds(ended);
    expect(ids.completedAt).toBe(ended.toISOString());
  });

  it('envio online manda o completedAt do fim do blend, o mesmo no reenvio', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-08T02:00:00.000Z'));
    await createBlendLog({ ...blendInput, ...ids });
    await createBlendLog({ ...blendInput, ...ids });
    expect(sentBodies.map(body => body.completedAt)).toEqual([ids.completedAt, ids.completedAt]);
  });

  it('item novo da fila guarda o completedAt do fim do blend (não a hora em que entrou na fila)', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-07T23:00:00-03:00'));
    const item = addPendingBlend({ ...blendInput, ...ids });
    expect(item.completedAt).toBe(ids.completedAt);
    expect(item.queuedAt).not.toBe(ids.completedAt);

    await triggerReconnectSync(queryClient);
    expect(sentBodies[0]?.completedAt).toBe(ids.completedAt);
  });

  it('item antigo sem completedAt usa o queuedAt, uma vez, e é regravado', async () => {
    const queuedAt = '2026-12-07T22:30:00.000Z';
    const ids = createBlendSubmissionIds(new Date('2026-12-07T22:00:00.000Z'));
    const legacy: Record<string, unknown> = { ...blendInput, ...ids, localId: 'legacy-1', queuedAt, attemptCount: 0 };
    delete legacy.completedAt;
    queueStore().set(QUEUE_KEY, JSON.stringify([legacy]));

    const [first] = getPendingBlends();
    expect(first?.completedAt).toBe(queuedAt);
    // Os outros campos não mudam.
    expect(first?.clientRequestId).toBe(ids.clientRequestId);
    expect(first?.mealSlot).toBe(ids.mealSlot);
    const stored = JSON.parse(queueStore().get(QUEUE_KEY) as string) as Array<Record<string, unknown>>;
    expect(stored[0]?.completedAt).toBe(queuedAt);

    await triggerReconnectSync(queryClient);
    expect(sentBodies[0]?.completedAt).toBe(queuedAt);
  });

  it('item antigo guardado no logout também ganha o completedAt do queuedAt ao voltar', () => {
    queueStore().set(
      'pending_blend_logs:user-A',
      JSON.stringify([{ ...blendInput, localId: '1', queuedAt: '2026-12-01T12:00:00.000Z', attemptCount: 0 }])
    );
    expect(restorePendingBlendsForUser('user-A')).toBe(1);
    expect(getPendingBlends()[0]?.completedAt).toBe('2026-12-01T12:00:00.000Z');
  });

  it('"Tentar de novo" (depois de 3 falhas) mantém o completedAt original', async () => {
    const ids = createBlendSubmissionIds(new Date('2026-12-07T23:00:00-03:00'));
    addPendingBlend({ ...blendInput, ...ids });
    replies = [{ status: 500 }, { status: 500 }, { status: 500 }];
    for (let round = 0; round < 3; round += 1) await triggerReconnectSync(queryClient);
    jest.mocked(showPersistentToast).mock.calls[0]?.[1]?.onPress();
    const [requeued] = getPendingBlends();
    expect(requeued?.completedAt).toBe(ids.completedAt);

    replies = [{ status: 201 }];
    sentBodies.length = 0;
    await triggerReconnectSync(queryClient);
    expect(sentBodies[0]?.completedAt).toBe(ids.completedAt);
  });

  it('completedAt ilegível na fila é trocado pelo queuedAt (nunca vai inválido para o servidor)', () => {
    const queuedAt = '2026-12-05T10:00:00.000Z';
    queueStore().set(
      QUEUE_KEY,
      JSON.stringify([{ ...blendInput, localId: '2', queuedAt, attemptCount: 0, completedAt: 'ontem' }])
    );
    expect(getPendingBlends()[0]?.completedAt).toBe(queuedAt);
  });
});
