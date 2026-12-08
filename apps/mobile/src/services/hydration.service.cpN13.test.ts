// CP-N1.3 — Registro de água com id do envio e dia local: cada toque manda
// um clientRequestId novo (UUID v4 minúsculo) e o "hoje" do aparelho; um
// reenvio da mesma ação (mesmos ids) manda o mesmo par.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('../utils/xp.utils', () => ({ handleXPResponse: jest.fn(), handleMissionResponse: jest.fn() }));

import { AxiosError, type AxiosAdapter } from 'axios';
import { QUICK_WATER_GLASS_ML, todayLocalDate } from '@blendi/shared';

import { api } from '../config/api';
import { isClientRequestId } from '../utils/clientRequestId.utils';
import { createHydrationSubmissionIds } from '../utils/hydrationSubmission.utils';
import { HydrationServiceError, logWater } from './hydration.service';

const sentBodies: Array<Record<string, unknown>> = [];
let nextStatus = 201;
let nextCode: string | undefined;

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    sentBodies.push(JSON.parse(String(config.data)) as Record<string, unknown>);
    if (nextStatus >= 400) {
      throw new AxiosError('fail', 'ERR_BAD_REQUEST', config, {}, {
        status: nextStatus,
        statusText: '',
        headers: {},
        config,
        data: { success: false, code: nextCode },
      });
    }
    return {
      status: nextStatus,
      statusText: '',
      headers: {},
      config,
      data: {
        success: true,
        data: {
          log: { id: 'h1', amountMl: 250, createdAt: '2026-12-08T12:00:00.000Z' },
          totalMl: 250,
          goalMl: 2500,
          xpAwarded: 0,
        },
      },
    };
  });

beforeAll(() => {
  api.defaults.adapter = adapter;
});

beforeEach(() => {
  sentBodies.length = 0;
  nextStatus = 201;
  nextCode = undefined;
});

describe('CP-N1.3 — logWater com id do envio e dia local', () => {
  it('cada toque manda um id novo (UUID v4 minúsculo) e o dia de hoje no fuso do aparelho', async () => {
    await logWater();
    await logWater(QUICK_WATER_GLASS_ML);
    const [first, second] = sentBodies;
    const deviceToday = todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date());
    expect(Object.keys(first ?? {}).sort()).toEqual(['amountMl', 'clientRequestId', 'localDate']);
    expect(first?.amountMl).toBe(QUICK_WATER_GLASS_ML);
    expect(first?.localDate).toBe(deviceToday);
    expect(isClientRequestId(first?.clientRequestId)).toBe(true);
    expect(first?.clientRequestId).toBe(String(first?.clientRequestId).toLowerCase());
    expect(second?.clientRequestId).not.toBe(first?.clientRequestId);
  });

  it('reenvio da mesma ação: o mesmo par (id e dia); o servidor responde 200', async () => {
    const ids = createHydrationSubmissionIds(new Date('2026-12-08T15:00:00Z'));
    await logWater(300, ids);
    nextStatus = 200;
    await logWater(300, ids);
    expect(sentBodies).toEqual([
      { amountMl: 300, ...ids },
      { amountMl: 300, ...ids },
    ]);
  });

  it('dia fora da janela: erro com a tradução do diário', async () => {
    nextStatus = 400;
    nextCode = 'foodLog/date-out-of-window';
    await expect(logWater()).rejects.toMatchObject({
      translationKey: 'errors.foodlog_date_out_of_window',
    });
    await expect(logWater()).rejects.toBeInstanceOf(HydrationServiceError);
  });

  it('fuso do aparelho ilegível: cai em UTC e não lança', () => {
    const RealDateTimeFormat = Intl.DateTimeFormat;
    // Só a leitura do fuso do aparelho (chamada sem argumentos) devolve um fuso ilegível.
    const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((...args: ConstructorParameters<typeof Intl.DateTimeFormat>) =>
      args.length === 0
        ? ({ resolvedOptions: () => ({ timeZone: 'Fuso/Inexistente' }) } as unknown as Intl.DateTimeFormat)
        : new RealDateTimeFormat(...args)));
    try {
      const ids = createHydrationSubmissionIds(new Date('2026-12-08T23:30:00Z'));
      expect(ids.localDate).toBe('2026-12-08');
    } finally {
      spy.mockRestore();
    }
  });
});
