// CP-N0.1a — A sessão só cai quando o servidor recusa o token. Sem internet,
// timeout, 5xx ou 429 o usuário continua logado e o refresh tenta de novo;
// um único POST /auth/refresh por vez.
const mockReportAppError = jest.fn<void, unknown[]>();
const mockLogoutPurchasesUser = jest.fn<Promise<void>, []>(() => Promise.resolve());

jest.mock('../features/tutorial/tutorialStorage', () => ({ clearTutorialLocalState: jest.fn() }));
jest.mock('../utils/pantryLastPreview.utils', () => ({ clearLastPantryPreview: jest.fn() }));
jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: jest.fn(), delete: jest.fn() }),
}));
// Instância axios real (sem a URL do .env): os interceptors de verdade rodam nela.
jest.mock('../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
  AFTER_FIRST_UNLOCK: 0,
}));
jest.mock('../services/analytics.service', () => ({
  identifyAnalyticsUser: jest.fn(),
  resetAnalyticsUser: jest.fn(),
  trackEvent: jest.fn(),
}));
jest.mock('../services/errorReporting', () => ({
  reportAppError: (...args: unknown[]) => mockReportAppError(...args),
}));
jest.mock('../services/purchase.service', () => ({
  identifyPurchasesUser: jest.fn(() => Promise.resolve()),
  logoutPurchasesUser: () => mockLogoutPurchasesUser(),
}));

import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';

import { api } from '../config/api';
import { useNetworkStore } from './network.store';
import {
  SESSION_RETRY_DELAYS_MS,
  classifyRefreshFailure,
  resetSessionRecovery,
  retryPendingSession,
  setupAxiosInterceptors,
  useAuthStore,
} from './auth.store';

type RefreshBehavior = 'ok' | 'network' | 'timeout' | number;

const getItemAsync = jest.mocked(SecureStore.getItemAsync);
const deleteItemAsync = jest.mocked(SecureStore.deleteItemAsync);
const onSessionExpired = jest.fn();

let refreshCalls = 0;
let refreshBehavior: RefreshBehavior = 'ok';
let dataCalls: string[] = [];
let tokenCounter = 0;

function httpError(config: InternalAxiosRequestConfig, status: number): AxiosError {
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, {}, {
    status,
    statusText: '',
    data: { code: status === 401 ? 'auth/session-revoked' : 'unexpected-error' },
    headers: {},
    config,
  });
}

const adapter: AxiosAdapter = async config => {
  if (config.url === '/auth/refresh') {
    refreshCalls += 1;
    const behavior = refreshBehavior;
    // Um refresh leva um instante: dá tempo de outros 401 chegarem.
    await new Promise(resolve => setTimeout(resolve, 5));
    if (behavior === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    if (behavior === 'timeout') throw new AxiosError('timeout of 10000ms exceeded', 'ECONNABORTED', config);
    if (typeof behavior === 'number') throw httpError(config, behavior);
    tokenCounter += 1;
    return {
      status: 200,
      statusText: 'OK',
      data: { success: true, data: { accessToken: `access-${tokenCounter}`, refreshToken: `refresh-${tokenCounter}` } },
      headers: {},
      config,
    };
  }

  const rawAuthorization: unknown = (config.headers as Record<string, unknown>)['Authorization'];
  const authorization = typeof rawAuthorization === 'string' ? rawAuthorization : '';
  const current = useAuthStore.getState().accessToken;
  if (config.url === '/data') {
    dataCalls.push(authorization);
    // Só vale o token atual emitido por um refresh (access-<n>); o resto é 401.
    const isValid = current !== null && /^access-\d+$/.test(current) && authorization === `Bearer ${current}`;
    if (!isValid) throw httpError(config, 401);
  }
  if (config.url === '/users/me') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
  return { status: 200, statusText: 'OK', data: { ok: true }, headers: {}, config };
};

function setOnline(online: boolean): void {
  useNetworkStore.setState({ isConnected: online, isInternetReachable: online });
}

beforeAll(() => {
  api.defaults.adapter = adapter;
  setupAxiosInterceptors(onSessionExpired);
});

beforeEach(() => {
  refreshCalls = 0;
  refreshBehavior = 'ok';
  dataCalls = [];
  mockReportAppError.mockReset();
  mockLogoutPurchasesUser.mockClear();
  onSessionExpired.mockClear();
  deleteItemAsync.mockClear();
  getItemAsync.mockReset();
  getItemAsync.mockResolvedValue('refresh-guardado');
  setOnline(true);
  resetSessionRecovery();
  useAuthStore.setState({
    user: null,
    accessToken: null,
    isAuthenticated: false,
    isSessionPending: false,
    isNewUser: false,
    isRestoringSession: true,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  resetSessionRecovery();
});

function expectStillLoggedIn(): void {
  const state = useAuthStore.getState();
  expect(state.isAuthenticated).toBe(true);
  expect(state.isSessionPending).toBe(true);
  expect(state.accessToken).toBeNull();
  expect(state.isRestoringSession).toBe(false);
  expect(deleteItemAsync).not.toHaveBeenCalled();
  expect(mockLogoutPurchasesUser).not.toHaveBeenCalled();
  expect(onSessionExpired).not.toHaveBeenCalled();
}

/** Avança o relógio do backoff (Date.now) sem esperar de verdade. */
function advanceClock(ms: number): void {
  const now = Date.now() + ms;
  jest.spyOn(Date, 'now').mockReturnValue(now);
}

describe('CP-N0.1a — classifyRefreshFailure', () => {
  const config = { headers: {} } as InternalAxiosRequestConfig;

  it.each([
    ['401', httpError(config, 401), 'rejected'],
    ['403', httpError(config, 403), 'rejected'],
    ['400 (outro 4xx: o servidor leu e recusou)', httpError(config, 400), 'rejected'],
    ['404', httpError(config, 404), 'rejected'],
    ['429', httpError(config, 429), 'transient'],
    ['500', httpError(config, 500), 'transient'],
    ['503', httpError(config, 503), 'transient'],
    ['sem internet', new AxiosError('Network Error', 'ERR_NETWORK', config), 'transient'],
    ['timeout', new AxiosError('timeout', 'ECONNABORTED', config), 'transient'],
    ['erro inesperado do app', new TypeError('x is undefined'), 'transient'],
  ])('%s → %s', (_label, error, expected) => {
    expect(classifyRefreshFailure(error)).toBe(expected);
  });
});

describe('CP-N0.1a — restoreSession', () => {
  it('sem internet: continua logado, sem tela de login, e não apaga a sessão', async () => {
    refreshBehavior = 'network';
    await useAuthStore.getState().restoreSession();
    expect(refreshCalls).toBe(1);
    expectStillLoggedIn();
  });

  it('falha ao LER o SecureStore: continua logado (sem chamar a API)', async () => {
    getItemAsync.mockRejectedValue(new Error('keychain locked'));
    await useAuthStore.getState().restoreSession();
    expect(refreshCalls).toBe(0);
    expectStillLoggedIn();
  });

  it.each([['timeout', 'timeout' as const], ['500', 500], ['503', 503], ['429', 429]])(
    '%s: não desloga',
    async (_label, behavior) => {
      refreshBehavior = behavior;
      await useAuthStore.getState().restoreSession();
      expectStillLoggedIn();
    }
  );

  it('401 no refresh: desloga (sessão apagada do aparelho)', async () => {
    refreshBehavior = 401;
    await useAuthStore.getState().restoreSession();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isSessionPending).toBe(false);
    expect(deleteItemAsync).toHaveBeenCalled();
    expect(refreshCalls).toBe(1);
    expect(mockReportAppError).not.toHaveBeenCalled(); // recusa é esperada
  });

  it('sem refresh token guardado: continua deslogado, sem chamar a API', async () => {
    getItemAsync.mockResolvedValue(null);
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(refreshCalls).toBe(0);
  });

  it('a falha transitória vai para o PostHog (área auth), sem o token', async () => {
    refreshBehavior = 503;
    await useAuthStore.getState().restoreSession();
    expect(mockReportAppError).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      area: 'auth',
      operation: 'refresh-transient:restore',
      status: 503,
    }));
    expect(JSON.stringify(mockReportAppError.mock.calls)).not.toContain('refresh-guardado');
  });
});

describe('CP-N0.1a — nova tentativa da sessão pendente', () => {
  async function startPendingSession(): Promise<void> {
    refreshBehavior = 'network';
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isSessionPending).toBe(true);
    refreshCalls = 0;
  }

  it('volta ao primeiro plano: o refresh acontece e a sessão volta', async () => {
    await startPendingSession();
    refreshBehavior = 'ok';
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    retryPendingSession('foreground');
    await waitFor(() => useAuthStore.getState().accessToken !== null);
    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().isSessionPending).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('a rede volta: o refresh acontece', async () => {
    await startPendingSession();
    refreshBehavior = 'ok';
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    retryPendingSession('network');
    await waitFor(() => useAuthStore.getState().accessToken !== null);
    expect(refreshCalls).toBe(1);
  });

  it('sem martelar: primeiro plano logo depois da falha não chama a API', async () => {
    await startPendingSession();
    retryPendingSession('foreground');
    retryPendingSession('network');
    await flush();
    expect(refreshCalls).toBe(0);
  });

  it('timer: respeita o backoff e não tenta sem rede', async () => {
    await startPendingSession();
    retryPendingSession('timer'); // antes do backoff
    await flush();
    expect(refreshCalls).toBe(0);

    setOnline(false);
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    retryPendingSession('timer'); // sem rede
    await flush();
    expect(refreshCalls).toBe(0);

    setOnline(true);
    refreshBehavior = 503;
    retryPendingSession('timer');
    await waitFor(() => refreshCalls === 1);
    await settle();
    // 5xx de novo: continua logado e a espera cresce (2 s → 5 s).
    expect(useAuthStore.getState().isSessionPending).toBe(true);
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    retryPendingSession('timer');
    await flush();
    expect(refreshCalls).toBe(1);
    advanceClock(SESSION_RETRY_DELAYS_MS[1]);
    refreshBehavior = 'ok';
    retryPendingSession('timer');
    await waitFor(() => useAuthStore.getState().accessToken !== null);
    expect(refreshCalls).toBe(2);
  });

  it('token recusado na nova tentativa: desloga e avisa a sessão expirada', async () => {
    await startPendingSession();
    refreshBehavior = 401;
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    retryPendingSession('foreground');
    await waitFor(() => !useAuthStore.getState().isAuthenticated);
    expect(deleteItemAsync).toHaveBeenCalled();
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('próxima chamada à API (401 sem token) faz o refresh e refaz a chamada', async () => {
    await startPendingSession();
    refreshBehavior = 'ok';
    advanceClock(SESSION_RETRY_DELAYS_MS[0]);
    const response = await api.get('/data');
    expect(response.status).toBe(200);
    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().isSessionPending).toBe(false);
  });

  it('chamada à API ainda no backoff: devolve o erro de rede, sem chamar o refresh', async () => {
    await startPendingSession();
    const error = await api.get('/data').catch((e: unknown) => e);
    expect(refreshCalls).toBe(0);
    expect((error as AxiosError).code).toBe('ERR_NETWORK');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});

describe('CP-N0.1a — interceptor de 401', () => {
  it('5 requisições com 401 ao mesmo tempo → 1 refresh só e as 5 refeitas com o token novo', async () => {
    useAuthStore.setState({ accessToken: 'access-vencido', isAuthenticated: true });
    const responses = await Promise.all(Array.from({ length: 5 }, () => api.get('/data')));
    expect(responses.map(r => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(refreshCalls).toBe(1);
    const newToken = useAuthStore.getState().accessToken;
    expect(newToken).not.toBe('access-vencido');
    expect(dataCalls.filter(header => header === `Bearer ${newToken}`)).toHaveLength(5);
  });

  it('5 requisições com 401 e refresh recusado → 1 refresh, 1 logout, todas recebem o erro', async () => {
    useAuthStore.setState({ accessToken: 'access-vencido', isAuthenticated: true });
    refreshBehavior = 401;
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => api.get('/data')));
    expect(results.every(r => r.status === 'rejected')).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(mockLogoutPurchasesUser).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it.each([['sem internet', 'network' as const], ['timeout', 'timeout' as const], ['503', 503], ['429', 429]])(
    'refresh com falha transitória (%s): devolve o erro do refresh e NÃO desloga',
    async (_label, behavior) => {
      useAuthStore.setState({ accessToken: 'access-vencido', isAuthenticated: true });
      refreshBehavior = behavior;
      const error = await api.get('/data').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AxiosError);
      expect((error as AxiosError).response?.status).not.toBe(401);
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().isSessionPending).toBe(true);
      expect(deleteItemAsync).not.toHaveBeenCalled();
      expect(onSessionExpired).not.toHaveBeenCalled();
    }
  );
});

/** Espera o refresh em andamento terminar (o adaptador leva ~5 ms). */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 30));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve));
}

async function waitFor(condition: () => boolean, timeoutMs = 1_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() > deadline) throw new Error('waitFor: condição não atingida');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}
