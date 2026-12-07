// CP-N0.3a — Todo logout (Sair, forçado por token recusado e exclusão) apaga
// os dados da conta no aparelho (achado A6 do CP-N0.3): cache do React
// Query em memória e guardado, marca de onboarding, foto, listas com edição
// pendente, blend ativo; a fila offline de blends fica guardada no nome da
// conta e só volta para ela. Armazenamento em memória por namespace, cache e
// persister reais, logout forçado real (refresh 401) e login real da conta B.

// O jest.mock é içado para antes de qualquer `const` do arquivo, e os módulos
// chamam createAppStorage já na importação: o mapa mora no globalThis.
type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN03aStores?: MockStores };
  holder.__cpN03aStores ??= new Map();
  return holder.__cpN03aStores;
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
jest.mock('../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve('refresh-guardado')),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
  AFTER_FIRST_UNLOCK: 0,
}));
jest.mock('../services/analytics.service', () => ({
  identifyAnalyticsUser: jest.fn(),
  resetAnalyticsUser: jest.fn(),
  trackEvent: jest.fn(),
}));
jest.mock('../services/errorReporting', () => ({ reportAppError: jest.fn() }));
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../services/purchase.service', () => ({
  identifyPurchasesUser: jest.fn(() => Promise.resolve()),
  logoutPurchasesUser: jest.fn(() => Promise.resolve()),
}));

import { AxiosError, type AxiosAdapter } from 'axios';
import type { CreateBlendLogInput } from '@blendi/shared';

import { api } from '../config/api';
import { queryClient } from '../config/queryClient';
import { addPendingBlend, getPendingBlends } from '../utils/pendingBlends.utils';
import { getDirtyLists, markListDirty } from '../utils/shoppingListSync.utils';
import { getProfilePhotoCacheKey } from '../utils/profilePhotoCache.utils';
import { triggerReconnectSync } from '../utils/reconnectSync.utils';
import { setupAxiosInterceptors } from './auth.store';
import { useBlendStore } from './blend.store';
import { resetSessionRecovery, useAuthStore } from './auth.store';
import type { AuthUser } from '../services/auth.service';

const QUERY_CACHE_KEY = 'blendi_query_cache';
const LEGACY_ONBOARDING_KEY = 'onboarding_completed';
const onboardingKey = (userId: string) => `onboarding_completed:${userId}`;
const SESSION_USER_KEY = 'session_user_id';
const LIST_A_KEY = ['shoppingListDetail', 'list-A'];
const LIST_A = { id: 'list-A', name: 'Feira da Ana', items: [{ itemId: 'i1', name: 'Banana', checked: true }] };
const USER_A = { id: 'user-A', name: 'Ana', timezone: 'America/Sao_Paulo', totalXP: 120, isPro: false } as unknown as AuthUser;
const USER_B = { id: 'user-B', name: 'Bruno', timezone: 'America/Sao_Paulo', totalXP: 0, isPro: false };

let refreshStatus = 401;
const sentListItems: Array<{ url: string; auth: string; items: unknown }> = [];

const adapter: AxiosAdapter = config => Promise.resolve().then(() => {
  const ok = (data: unknown) => ({ status: 200, statusText: 'OK', data, headers: {}, config });
  if (config.url === '/auth/refresh') {
    throw new AxiosError(`Request failed with status code ${refreshStatus}`, 'ERR_BAD_RESPONSE', config, {}, {
      status: refreshStatus,
      statusText: '',
      data: { code: 'auth/session-revoked' },
      headers: {},
      config,
    });
  }
  if (config.url === '/auth/login') {
    const body = JSON.parse(String(config.data)) as { email: string };
    const user = body.email.startsWith('a') ? USER_A : USER_B;
    return ok({ success: true, data: { user, accessToken: `access-${user.id}`, refreshToken: `refresh-${user.id}` } });
  }
  if (config.method === 'put' && String(config.url).endsWith('/items')) {
    const rawAuth: unknown = (config.headers as Record<string, unknown>)['Authorization'];
    sentListItems.push({ url: String(config.url), auth: typeof rawAuth === 'string' ? rawAuth : '', items: JSON.parse(String(config.data)) });
    return ok({ success: true, data: { shoppingList: { ...LIST_A, updatedAt: 'servidor' } } });
  }
  // Perfil completo indisponível: o login segue com o usuário da resposta.
  if (config.url === '/users/me' && config.method === 'get') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
  return ok({ success: true });
});

beforeAll(() => {
  api.defaults.adapter = adapter;
  setupAxiosInterceptors(() => undefined);
});

function store(namespace: string): Map<string, string> {
  const stores = mockAllStores();
  if (!stores.has(namespace)) stores.set(namespace, new Map());
  return stores.get(namespace) as Map<string, string>;
}

const blendInput = { recipeName: 'Shake da Ana', protein: 30, carbs: 20, fat: 5, calories: 250 } as unknown as CreateBlendLogInput;

/** Conta A logada, com cache em memória e guardado, e dados da conta no aparelho. */
function seedAccountA(): void {
  useAuthStore.setState({ accessToken: 'access-user-A', isAuthenticated: true, isSessionPending: false });
  useAuthStore.getState().setUser(USER_A);

  queryClient.setQueryData(['user'], { name: 'Ana' });
  queryClient.setQueryData(['blendLogsToday'], [{ recipeName: 'Shake da Ana' }]);
  store('blendi-pulse').set(
    QUERY_CACHE_KEY,
    JSON.stringify({ buster: '1', timestamp: Date.now(), clientState: { queries: [{ queryKey: ['user'], state: { data: { name: 'Ana' } } }], mutations: [] } })
  );
  // Onboarding pendente da A (por conta, CP-N0.3b).
  store('blendi-pulse').set(onboardingKey('user-A'), 'false');
  // Lista com edição não enviada: a edição está no cache, a marca no MMKV.
  queryClient.setQueryData(LIST_A_KEY, LIST_A);
  store('blendi-pulse').set(getProfilePhotoCacheKey('user-A'), '{"imageBase64":"x","mimeType":"image/jpeg"}');
  addPendingBlend(blendInput);
  markListDirty('list-A');
  useBlendStore.setState({ lastBlend: { name: 'Shake da Ana' } as never, activeRecipe: { name: 'Shake da Ana' } as never });
}

function expectNothingFromA(): void {
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(queryClient.getQueryData(['user'])).toBeUndefined();
  expect(store('blendi-pulse').has(QUERY_CACHE_KEY)).toBe(false);
  expect(store('blendi-pulse').has(LEGACY_ONBOARDING_KEY)).toBe(false);
  expect(store('blendi-pulse').has(SESSION_USER_KEY)).toBe(false);
  expect(queryClient.getQueryData(LIST_A_KEY)).toBeUndefined();
  expect(store('blendi-pulse').has(getProfilePhotoCacheKey('user-A'))).toBe(false);
  expect(getPendingBlends()).toEqual([]);
  expect(getDirtyLists()).toEqual([]);
  expect(useBlendStore.getState().lastBlend).toBeNull();
  expect(useBlendStore.getState().activeRecipe).toBeNull();
}

beforeEach(() => {
  mockAllStores().clear();
  queryClient.clear();
  resetSessionRecovery();
  refreshStatus = 401;
  useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: false, isSessionPending: false, isNewUser: false });
});

afterAll(() => {
  queryClient.clear();
});

describe('CP-N0.3a — logout limpa os dados da conta no aparelho', () => {
  it('logout forçado (refresh 401) de A, depois login de B: nada de A em memória nem guardado', async () => {
    seedAccountA();

    // Forçado: o token guardado é recusado no restore.
    useAuthStore.setState({ accessToken: null });
    await useAuthStore.getState().restoreSession();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expectNothingFromA();

    await useAuthStore.getState().login({ email: 'bruno@example.com', password: 'x' });

    const state = useAuthStore.getState();
    expect(state.user?.id).toBe('user-B');
    // A marca de onboarding de A não leva B para o onboarding.
    expect(state.isNewUser).toBe(false);
    // A fila offline de A não é enviada por B.
    expect(getPendingBlends()).toEqual([]);
    expect(queryClient.getQueryData(['user'])).toBeUndefined();
    expect(store('blendi-pulse').has(QUERY_CACHE_KEY)).toBe(false);
  });

  it('a fila offline de A volta quando a própria A entra de novo', async () => {
    seedAccountA();
    useAuthStore.setState({ accessToken: null });
    await useAuthStore.getState().restoreSession();
    expect(getPendingBlends()).toEqual([]);

    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });

    expect(getPendingBlends().map(item => item.recipeName)).toEqual(['Shake da Ana']);
  });

  it('"Sair" (logout com sessão ativa) limpa igual', async () => {
    seedAccountA();
    await useAuthStore.getState().logout();
    expectNothingFromA();
  });

  it('exclusão da conta limpa igual e descarta a fila offline de A', async () => {
    seedAccountA();
    await useAuthStore.getState().deleteAccount();
    expectNothingFromA();

    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    expect(getPendingBlends()).toEqual([]);
  });

  it('fica o que é do aparelho: tema e idioma', async () => {
    store('blendi-pulse-theme').set('theme', 'dark');
    store('blendi-pulse-i18n').set('language', 'pt-BR');
    seedAccountA();

    await useAuthStore.getState().logout();

    expect(store('blendi-pulse-theme').get('theme')).toBe('dark');
    expect(store('blendi-pulse-i18n').get('language')).toBe('pt-BR');
  });
});

describe('CP-N0.3b — onboarding pendente e listas de compras sobrevivem ao logout da própria conta', () => {
  async function forcedLogout(): Promise<void> {
    useAuthStore.setState({ accessToken: null });
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  }

  it('onboarding pendente da A: B entra sem onboarding; A volta e retoma o onboarding', async () => {
    seedAccountA();
    await forcedLogout();

    await useAuthStore.getState().login({ email: 'bruno@example.com', password: 'x' });
    expect(useAuthStore.getState().isNewUser).toBe(false);

    await useAuthStore.getState().logout();
    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    expect(useAuthStore.getState().isNewUser).toBe(true);

    await useAuthStore.getState().completeOnboarding();
    expect(store('blendi-pulse').get(onboardingKey('user-A'))).toBe('true');
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('"Sair" também guarda o onboarding pendente para a própria conta', async () => {
    seedAccountA();
    await useAuthStore.getState().logout();
    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    expect(useAuthStore.getState().isNewUser).toBe(true);
  });

  it('exclusão apaga a marca de onboarding da conta', async () => {
    seedAccountA();
    await useAuthStore.getState().deleteAccount();
    expect(store('blendi-pulse').has(onboardingKey('user-A'))).toBe(false);
  });

  it('marca global antiga, com sessão guardada: vale para a conta da sessão e migra para ela', async () => {
    store('blendi-pulse').set(LEGACY_ONBOARDING_KEY, 'false');
    refreshStatus = 503; // sem servidor: sessão pendente, perfil ainda desconhecido

    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isNewUser).toBe(true);

    useAuthStore.getState().setUser(USER_A); // perfil do cache (useSessionRecovery)
    expect(store('blendi-pulse').get(onboardingKey('user-A'))).toBe('false');
    expect(store('blendi-pulse').has(LEGACY_ONBOARDING_KEY)).toBe(false);
    expect(store('blendi-pulse').get(SESSION_USER_KEY)).toBe('user-A');
  });

  it('marca global antiga sem sessão (sobra de logout de versão anterior): descartada, B não cai no onboarding', async () => {
    store('blendi-pulse').set(LEGACY_ONBOARDING_KEY, 'false');
    const SecureStore = jest.requireMock<{ getItemAsync: jest.Mock }>('expo-secure-store');
    SecureStore.getItemAsync.mockResolvedValueOnce(null);

    await useAuthStore.getState().restoreSession();
    expect(store('blendi-pulse').has(LEGACY_ONBOARDING_KEY)).toBe(false);

    await useAuthStore.getState().login({ email: 'bruno@example.com', password: 'x' });
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('sessão pendente com a conta guardada: decide o onboarding antes de o perfil chegar', async () => {
    seedAccountA(); // grava a conta da sessão (user-A) com onboarding pendente
    useAuthStore.setState({ user: null, accessToken: null });
    refreshStatus = 503;

    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isNewUser).toBe(true);
  });

  it('lista com edição não enviada: some no logout, B não a recebe, A recebe de volta suja', async () => {
    seedAccountA();
    await forcedLogout();
    expect(queryClient.getQueryData(LIST_A_KEY)).toBeUndefined();
    expect(getDirtyLists()).toEqual([]);

    await useAuthStore.getState().login({ email: 'bruno@example.com', password: 'x' });
    expect(queryClient.getQueryData(LIST_A_KEY)).toBeUndefined();
    expect(getDirtyLists()).toEqual([]);

    await useAuthStore.getState().logout();
    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    expect(queryClient.getQueryData(LIST_A_KEY)).toEqual(LIST_A);
    expect(getDirtyLists()).toEqual(['list-A']);
    // Entra "fresca": nenhuma busca nova sobrescreve a edição antes do envio.
    expect(queryClient.getQueryState(LIST_A_KEY)?.isInvalidated).toBe(false);
  });

  it('exclusão descarta as listas com edição não enviada', async () => {
    seedAccountA();
    await useAuthStore.getState().deleteAccount();
    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    expect(queryClient.getQueryData(LIST_A_KEY)).toBeUndefined();
    expect(getDirtyLists()).toEqual([]);
  });

  it('com A de volta, a sincronização envia a lista restaurada com o token da A', async () => {
    seedAccountA();
    await forcedLogout();
    await useAuthStore.getState().login({ email: 'ana@example.com', password: 'x' });
    sentListItems.length = 0;

    await triggerReconnectSync(queryClient);

    expect(sentListItems).toHaveLength(1);
    expect(sentListItems[0]?.url).toContain('list-A');
    expect(sentListItems[0]?.auth).toBe('Bearer access-user-A');
    expect(sentListItems[0]?.items).toEqual(LIST_A.items);
    expect(getDirtyLists()).toEqual([]);
  });
});
