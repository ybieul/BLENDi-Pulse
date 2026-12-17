// apps/mobile/src/features/diet/api/dietServices.cpN32.test.ts
// CP-N3.2 — Serviços HTTP da dieta: só o 404 dietPlan/not-found vira "sem
// dieta" (C4); outro 404 continua erro; o 403 de cota preserva data.limit e
// data.max; o 400 preserva errors[]; o PUT usa DIET_PLAN_SAVE_TIMEOUT_MS (C1);
// o 201/200 do POST diz se o registro foi criado agora.

jest.mock('../../../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});

import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import {
  DIET_PLAN_ERROR_CODES,
  DIET_PLAN_SAVE_TIMEOUT_MS,
  DIET_QUOTA_LIMIT_KEYS,
  FREE_USER_FOODS,
  PLAN_PRO_REQUIRED_CODE,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { getDietPlan, isDietPlanRevisionConflict, putDietPlan } from './dietPlan.service';
import { DietServiceError, toDietServiceError } from './dietServiceError';
import { createUserFood } from './userFoods.service';

interface Reply {
  status: number;
  data?: unknown;
  network?: boolean;
  timeout?: boolean;
}

let reply: Reply = { status: 200 };
let lastConfig: InternalAxiosRequestConfig | null = null;

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    lastConfig = config;
    if (reply.network) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    if (reply.timeout) throw new AxiosError('timeout exceeded', 'ECONNABORTED', config);
    const response = { status: reply.status, statusText: '', headers: {}, config, data: reply.data };
    if (reply.status >= 400) {
      throw new AxiosError(`Request failed with status code ${reply.status}`, 'ERR_BAD_REQUEST', config, {}, response);
    }
    return response;
  });

beforeAll(() => {
  api.defaults.adapter = adapter;
});

beforeEach(() => {
  reply = { status: 200 };
  lastConfig = null;
});

describe('CP-N3.2 — GET /diet-plan (C4)', () => {
  it('404 com dietPlan/not-found = sem dieta (null)', async () => {
    reply = { status: 404, data: { success: false, code: DIET_PLAN_ERROR_CODES.notFound, message: 'Diet plan not found' } };
    await expect(getDietPlan()).resolves.toBeNull();
  });

  it('outro 404 continua erro', async () => {
    reply = { status: 404, data: { success: false, code: 'user/not-found', message: 'User not found' } };
    await expect(getDietPlan()).rejects.toBeInstanceOf(DietServiceError);
  });

  it('200 devolve a dieta; a data vai como parâmetro', async () => {
    reply = { status: 200, data: { success: true, data: { dietPlan: { id: 'x' } } } };
    await expect(getDietPlan('2026-12-16' as never)).resolves.toEqual({ id: 'x' });
    expect(lastConfig?.params).toEqual({ date: '2026-12-16' });
  });
});

describe('CP-N3.2 — PUT /diet-plan', () => {
  it('usa o timeout longo do salvar (C1)', async () => {
    reply = { status: 200, data: { success: true, data: { dietPlan: { id: 'x' } } } };
    await putDietPlan({ author: 'self', source: 'manual', dayTypes: [], meals: [] } as never);
    expect(lastConfig?.timeout).toBe(DIET_PLAN_SAVE_TIMEOUT_MS);
  });

  it('409 de revision vira DietServiceError reconhecível', async () => {
    reply = { status: 409, data: { success: false, code: DIET_PLAN_ERROR_CODES.revisionConflict, message: 'conflict' } };
    const error: unknown = await putDietPlan({} as never).catch((caught: unknown) => caught);
    expect(isDietPlanRevisionConflict(error)).toBe(true);
  });

  it('timeout e rede = sem resposta (noResponse); B5: só a rede é "sem internet"', async () => {
    reply = { status: 0, timeout: true };
    const timedOut = (await putDietPlan({} as never).catch((caught: unknown) => caught)) as DietServiceError;
    expect(timedOut.noResponse).toBe(true);
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.isNetwork).toBe(false);
    reply = { status: 0, network: true };
    const offline = (await putDietPlan({} as never).catch((caught: unknown) => caught)) as DietServiceError;
    expect(offline.noResponse).toBe(true);
    expect(offline.isNetwork).toBe(true);
    expect(offline.timedOut).toBe(false);
  });

  it('B5: erro que não é do axios não vira "sem internet"', () => {
    const unexpected = toDietServiceError(new Error('boom'));
    expect(unexpected.unexpected).toBe(true);
    expect(unexpected.noResponse).toBe(false);
    expect(unexpected.isNetwork).toBe(false);
  });

  it('400 preserva errors[] por campo', async () => {
    reply = {
      status: 400,
      data: {
        success: false,
        code: 'validation/failed',
        message: 'Validation failed',
        errors: [{ field: 'meals.0.name', message: 'errors.validation.required' }, { nope: true }],
      },
    };
    const error = (await putDietPlan({} as never).catch((caught: unknown) => caught)) as DietServiceError;
    expect(error.status).toBe(400);
    expect(error.errors).toEqual([{ field: 'meals.0.name', message: 'errors.validation.required' }]);
  });
});

describe('CP-N3.2 — POST /user-foods', () => {
  it('403 de cota preserva data.limit e data.max', async () => {
    reply = {
      status: 403,
      data: {
        success: false,
        code: PLAN_PRO_REQUIRED_CODE,
        message: 'Pro required',
        data: { limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS },
      },
    };
    const error = (await createUserFood({} as never).catch((caught: unknown) => caught)) as DietServiceError;
    expect(error.status).toBe(403);
    expect(error.isProRequired).toBe(true);
    expect(error.quota).toEqual({ limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS });
  });

  it('201 = criado agora; 200 = devolvido pelo clientRequestId (já existia)', async () => {
    reply = { status: 201, data: { success: true, data: { userFood: { id: 'f' } } } };
    await expect(createUserFood({} as never)).resolves.toEqual({ userFood: { id: 'f' }, created: true });
    reply = { status: 200, data: { success: true, data: { userFood: { id: 'f' } } } };
    await expect(createUserFood({} as never)).resolves.toEqual({ userFood: { id: 'f' }, created: false });
  });
});

describe('CP-N3.2 — toDietServiceError', () => {
  it('erro qualquer vira erro genérico sem status (nunca lança)', () => {
    const error = toDietServiceError(new Error('boom'));
    expect(error).toBeInstanceOf(DietServiceError);
    expect(error.quota).toBeNull();
  });
});
