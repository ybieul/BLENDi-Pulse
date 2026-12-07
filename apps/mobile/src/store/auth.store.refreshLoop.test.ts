// CP-N0.1 — O 401 do próprio POST /auth/refresh não dispara outro refresh.
// Antes: com o refresh token recusado (expirado, revogado por logout/troca de
// senha, conta desativada) o app pedia /auth/refresh em loop, sem fim, e o
// restoreSession nunca terminava.
const mockReportAppError = jest.fn<void, unknown[]>();

jest.mock('../features/tutorial/tutorialStorage', () => ({ clearTutorialLocalState: jest.fn() }));
jest.mock('../utils/pantryLastPreview.utils', () => ({ clearLastPantryPreview: jest.fn() }));
jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: jest.fn(), delete: jest.fn() }),
}));
// Instância axios real (sem a URL do .env): o interceptor de verdade roda nela.
jest.mock('../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve('refresh-token-revogado')),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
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
  identifyPurchasesUser: jest.fn(),
  logoutPurchasesUser: jest.fn(),
}));

import { AxiosError, type AxiosAdapter } from 'axios';

import { api } from '../config/api';
import { resetSessionRecovery, setupAxiosInterceptors, useAuthStore } from './auth.store';

const SAFETY_CAP = 25;

function adapterWithRefreshStatus(status: number, counter: { refresh: number }): AxiosAdapter {
  return config => {
    if (config.url === '/auth/refresh') {
      counter.refresh += 1;
      const effective = counter.refresh >= SAFETY_CAP ? 500 : status; // trava do teste
      return Promise.reject(
        new AxiosError(`Request failed with status code ${effective}`, 'ERR_BAD_REQUEST', config, {}, {
          status: effective,
          statusText: '',
          data: { code: 'auth/session-revoked' },
          headers: {},
          config,
        })
      );
    }
    return Promise.resolve({ status: 200, statusText: 'OK', data: {}, headers: {}, config });
  };
}

beforeAll(() => {
  setupAxiosInterceptors(() => undefined);
});

beforeEach(() => {
  mockReportAppError.mockReset();
  resetSessionRecovery();
  useAuthStore.setState({ accessToken: null, isAuthenticated: false, isSessionPending: false });
});

afterAll(() => {
  resetSessionRecovery();
});

it('refresh recusado (401) no restoreSession: UMA chamada, sessão limpa, restore termina, sem erro no PostHog', async () => {
  const counter = { refresh: 0 };
  api.defaults.adapter = adapterWithRefreshStatus(401, counter);

  await useAuthStore.getState().restoreSession();

  expect(counter.refresh).toBe(1);
  expect(useAuthStore.getState().isAuthenticated).toBe(false);
  expect(useAuthStore.getState().isRestoringSession).toBe(false);
  expect(mockReportAppError).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ area: 'auth' }));
});

// CP-N0.1a: 5xx não desloga mais (a sessão fica pendente e o refresh tenta
// de novo depois) — continua UMA chamada e registrada no PostHog.
it('refresh que falha por 5xx: UMA chamada, NÃO desloga e fica registrado (área auth)', async () => {
  const counter = { refresh: 0 };
  api.defaults.adapter = adapterWithRefreshStatus(503, counter);

  await useAuthStore.getState().restoreSession();

  expect(counter.refresh).toBe(1);
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
  expect(useAuthStore.getState().isSessionPending).toBe(true);
  expect(useAuthStore.getState().isRestoringSession).toBe(false);
  expect(mockReportAppError).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ area: 'auth', operation: 'refresh-transient:restore', status: 503 })
  );
});
