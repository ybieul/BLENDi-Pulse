// CP-N0.1 — 5xx, timeout e falha de rede viram erro no PostHog com o
// X-Request-Id (para cruzar com o Railway); 4xx não; o erro de quem chamou
// não muda.
import axios, { AxiosError, type AxiosAdapter } from 'axios';

const mockReportAppError = jest.fn<void, unknown[]>();
jest.mock('./errorReporting', () => ({
  reportAppError: (...args: unknown[]) => mockReportAppError(...args),
}));

import { generateRequestId, installApiMonitoring, normalizeApiRoute } from './apiMonitoring';

const EMAIL = 'pessoa.real@exemplo.com';

function createClient(adapter: AxiosAdapter) {
  const client = axios.create({ baseURL: 'https://api.example.com', adapter });
  installApiMonitoring(client);
  return client;
}

function respond(status: number, data: unknown, requestIdHeader?: string): AxiosAdapter {
  return config => {
    const response = {
      status,
      statusText: '',
      data,
      headers: requestIdHeader ? { 'x-request-id': requestIdHeader } : {},
      config,
    };
    if (status >= 400) {
      return Promise.reject(new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, {}, response));
    }
    return Promise.resolve(response);
  };
}

beforeEach(() => {
  mockReportAppError.mockReset();
});

describe('CP-N0.1 — apiMonitoring', () => {
  it('toda requisição leva um X-Request-Id seguro, novo a cada tentativa', async () => {
    const seen: string[] = [];
    const client = createClient(config => {
      seen.push(String(config.headers.get('X-Request-Id')));
      return respond(200, { ok: true })(config);
    });
    await client.get('/ping');
    await client.get('/ping');
    expect(seen).toHaveLength(2);
    for (const id of seen) expect(id).toMatch(/^[A-Za-z0-9-]{1,64}$/);
    expect(seen[0]).not.toBe(seen[1]);
    expect(generateRequestId()).toMatch(/^app-/);
  });

  it('5xx: registra área api, método, rota sem id nem query, status, código, duração e o X-Request-Id da resposta', async () => {
    const client = createClient(respond(503, { code: 'ai/unavailable', message: `falhou para ${EMAIL}` }, 'req-railway-1'));
    const error = await client.get(`/blend-logs/665f1b2c3d4e5f6a7b8c9d0e?from=2026-01-01&email=${EMAIL}`).catch((e: unknown) => e);

    expect(axios.isAxiosError(error)).toBe(true);
    expect((error as AxiosError).response?.status).toBe(503);
    expect(mockReportAppError).toHaveBeenCalledTimes(1);
    const [, context] = mockReportAppError.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(context).toMatchObject({
      area: 'api',
      operation: 'http-5xx',
      method: 'GET',
      route: '/blend-logs/:id',
      status: 503,
      code: 'ai/unavailable',
      requestId: 'req-railway-1',
    });
    expect(typeof context.durationMs).toBe('number');
    expect(JSON.stringify(context)).not.toContain(EMAIL);
    expect(JSON.stringify(context)).not.toContain('2026-01-01');
  });

  it('4xx de negócio, validação e sessão expirada NÃO viram erro', async () => {
    for (const status of [400, 401, 403, 404, 409, 422, 428, 429]) {
      const client = createClient(respond(status, { code: 'pantry/free-tier-limit' }));
      await client.get('/pantry-scanner/status').catch(() => undefined);
    }
    expect(mockReportAppError).not.toHaveBeenCalled();
  });

  it('timeout e falha de rede: registra com o X-Request-Id enviado (não houve resposta)', async () => {
    let sentId = '';
    const timeoutClient = createClient(config => {
      sentId = String(config.headers.get('X-Request-Id'));
      return Promise.reject(new AxiosError('timeout of 10000ms exceeded', 'ECONNABORTED', config));
    });
    await timeoutClient.post('/pulse-ai/chat', { message: 'Tenho alergia a amendoim' }).catch(() => undefined);

    const networkClient = createClient(config => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config)));
    await networkClient.get('/users/me').catch(() => undefined);

    expect(mockReportAppError).toHaveBeenCalledTimes(2);
    const [, timeoutContext] = mockReportAppError.mock.calls[0] as [unknown, Record<string, unknown>];
    const [, networkContext] = mockReportAppError.mock.calls[1] as [unknown, Record<string, unknown>];
    expect(timeoutContext).toMatchObject({ operation: 'timeout', route: '/pulse-ai/chat', method: 'POST', requestId: sentId });
    expect(networkContext).toMatchObject({ operation: 'network', route: '/users/me' });
    expect(JSON.stringify(mockReportAppError.mock.calls.map(call => call[1]))).not.toContain('amendoim');
  });

  it('requisição cancelada não vira erro', async () => {
    const client = createClient(() => Promise.reject(new axios.Cancel('canceled')));
    await client.get('/favorites', { signal: undefined }).catch(() => undefined);
    expect(mockReportAppError).not.toHaveBeenCalled();
  });

  it('se o registro falhar, o erro de quem chamou continua o mesmo', async () => {
    mockReportAppError.mockImplementation(() => {
      throw new Error('PostHog caiu');
    });
    const client = createClient(respond(500, { code: 'unexpected-error' }));
    const error = await client.get('/favorites').catch((e: unknown) => e);
    expect((error as AxiosError).response?.status).toBe(500);
  });

  it('normalizeApiRoute: ids, uuid, números e segmentos estranhos somem', () => {
    expect(normalizeApiRoute('/blend-logs/665f1b2c3d4e5f6a7b8c9d0e')).toBe('/blend-logs/:id');
    expect(normalizeApiRoute('https://api.example.com/shopping-lists/3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f/items/12')).toBe('/shopping-lists/:id/items/:id');
    expect(normalizeApiRoute(`/users/${EMAIL}?q=1`)).toBe('/users/:x');
    expect(normalizeApiRoute(undefined)).toBe('(unknown)');
  });
});
