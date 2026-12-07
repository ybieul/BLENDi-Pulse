// CP-N0.1a — Sessão pendente (refresh sem rede): ao voltar ao primeiro plano
// e quando a rede volta, o refresh é refeito; enquanto isso o perfil vem do
// cache persistido; quando a sessão volta, as queries são refeitas.
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { QueryClient } from '@tanstack/react-query';

const mockRetryPendingSession = jest.fn<void, [string]>();

jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: jest.fn(), delete: jest.fn() }),
}));
jest.mock('../config/api', () => ({ api: {} }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  AFTER_FIRST_UNLOCK: 0,
}));
jest.mock('../services/analytics.service', () => ({
  identifyAnalyticsUser: jest.fn(),
  resetAnalyticsUser: jest.fn(),
  trackEvent: jest.fn(),
}));
jest.mock('../services/errorReporting', () => ({ reportAppError: jest.fn() }));
jest.mock('../services/purchase.service', () => ({
  identifyPurchasesUser: jest.fn(),
  logoutPurchasesUser: jest.fn(),
}));
jest.mock('../features/tutorial/tutorialStorage', () => ({ clearTutorialLocalState: jest.fn() }));
jest.mock('../utils/pantryLastPreview.utils', () => ({ clearLastPantryPreview: jest.fn() }));
jest.mock('../store/auth.store', () => {
  const actual = jest.requireActual<typeof import('../store/auth.store')>('../store/auth.store');
  return { ...actual, retryPendingSession: (trigger: string) => mockRetryPendingSession(trigger) };
});

import { QUERY_KEYS } from '../config/cache.config';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import { useSessionRecovery } from './useSessionRecovery';

let appStateListener: ((state: AppStateStatus) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  appStateListener = listener;
  return { remove: () => { appStateListener = null; } };
});
Object.defineProperty(AppState, 'currentState', { get: () => 'active', configurable: true });

const CACHED_PROFILE = {
  success: true,
  data: {
    user: {
      id: 'user-1',
      email: 'pessoa@exemplo.com',
      name: 'Pessoa Teste',
      timezone: 'America/Sao_Paulo',
    },
  },
};

let queryClient: QueryClient;

beforeEach(() => {
  mockRetryPendingSession.mockClear();
  queryClient = new QueryClient();
  act(() => {
    useNetworkStore.setState({ isConnected: true, isInternetReachable: true });
    useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: true, isSessionPending: true });
  });
});

afterEach(() => {
  queryClient.clear();
});

describe('CP-N0.1a — useSessionRecovery', () => {
  it('volta ao primeiro plano: pede nova tentativa', () => {
    renderHook(() => useSessionRecovery(queryClient));
    act(() => { appStateListener?.('background'); });
    act(() => { appStateListener?.('active'); });
    expect(mockRetryPendingSession).toHaveBeenCalledWith('foreground');
  });

  it('a rede volta: pede nova tentativa (e não pede ao ficar offline)', () => {
    act(() => { useNetworkStore.setState({ isConnected: false, isInternetReachable: false }); });
    renderHook(() => useSessionRecovery(queryClient));
    expect(mockRetryPendingSession).not.toHaveBeenCalled();
    act(() => { useNetworkStore.setState({ isConnected: true, isInternetReachable: true }); });
    expect(mockRetryPendingSession).toHaveBeenCalledWith('network');
  });

  it('perfil do cache persistido entra no store enquanto a sessão está pendente', () => {
    queryClient.setQueryData(QUERY_KEYS.userProfile, CACHED_PROFILE);
    renderHook(() => useSessionRecovery(queryClient));
    expect(useAuthStore.getState().user?.id).toBe('user-1');
  });

  it('cache restaurado depois do boot: o perfil entra quando chega', () => {
    renderHook(() => useSessionRecovery(queryClient));
    expect(useAuthStore.getState().user).toBeNull();
    act(() => { queryClient.setQueryData(QUERY_KEYS.userProfile, CACHED_PROFILE); });
    expect(useAuthStore.getState().user?.id).toBe('user-1');
  });

  it('sem perfil em cache: continua logado (sem tela de login) e sem usuário', () => {
    renderHook(() => useSessionRecovery(queryClient));
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('a sessão voltou: refaz as queries', () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    renderHook(() => useSessionRecovery(queryClient));
    act(() => { useAuthStore.setState({ accessToken: 'access-1', isSessionPending: false }); });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
