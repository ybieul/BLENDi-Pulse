// CP-N3.4 (decisão 10; C1–C5, C13) — Onboarding decidido pelo servidor, no
// auth.store real: login, cadastro, Google/Apple (_setSession) e restauração
// da sessão. completed → app; pending → onboarding (em qualquer aparelho),
// salvo marca "concluído" deste aparelho (→ app + PATCH completingOnboarding);
// unknown → marca do aparelho (concluído → app + PATCH completingOnboarding;
// pendente → onboarding; nenhuma → app). Sem resposta: segue o cache; falta
// de resposta nunca manda para o onboarding. Armazenamento em memória e API
// por adapter do axios (mesmo padrão do auth.store.logoutCleanup.cpN03a).

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN34Stores?: MockStores };
  holder.__cpN34Stores ??= new Map();
  return holder.__cpN34Stores;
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
import type { OnboardingStatus } from '@blendi/shared';

import { api } from '../config/api';
import { setPostOnboardingIntent, takePostOnboardingIntent } from '../features/onboarding/postOnboardingIntent';
import { resetSessionRecovery, setupAxiosInterceptors, useAuthStore } from './auth.store';
import { useOnboardingStore } from './onboarding.store';

const onboardingKey = (userId: string) => `onboarding_completed:${userId}`;
const SESSION_USER_KEY = 'session_user_id';

/** O que o servidor responde nesta rodada. undefined = campo ausente (API anterior). */
let serverStatus: OnboardingStatus | undefined;
let profileReachable = true;
let refreshStatus = 200;
let patchFails = false;
const patches: Array<Record<string, unknown>> = [];

function userFor(id: string) {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    timezone: 'America/Sao_Paulo',
    totalXP: 0,
    isPro: false,
    preferredLanguage: 'pt-BR',
    ...(serverStatus !== undefined && { onboardingStatus: serverStatus }),
  };
}

const adapter: AxiosAdapter = config => Promise.resolve().then(() => {
  const ok = (data: unknown) => ({ status: 200, statusText: 'OK', data, headers: {}, config });
  const url = String(config.url);
  if (url === '/auth/refresh') {
    if (refreshStatus !== 200) {
      throw new AxiosError('refresh', 'ERR_BAD_RESPONSE', config, {}, {
        status: refreshStatus, statusText: '', data: {}, headers: {}, config,
      });
    }
    return ok({ success: true, data: { accessToken: 'access-novo', refreshToken: 'refresh-novo' } });
  }
  if (url === '/auth/login' || url === '/auth/register') {
    const body = JSON.parse(String(config.data)) as { email: string };
    const id = body.email.split('@')[0] ?? 'x';
    return ok({ success: true, data: { user: userFor(id), accessToken: `access-${id}`, refreshToken: `refresh-${id}` } });
  }
  if (url === '/users/me' && config.method === 'get') {
    if (!profileReachable) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    // A conta do token (access-<id>); restauração: a conta da sessão guardada.
    const rawAuth: unknown = (config.headers as Record<string, unknown>)['Authorization'];
    const fromToken = typeof rawAuth === 'string' && rawAuth.startsWith('Bearer access-user')
      ? rawAuth.slice('Bearer access-'.length)
      : undefined;
    const id = fromToken ?? mockAllStores().get('blendi-pulse')?.get(SESSION_USER_KEY) ?? 'user-A';
    return ok({ success: true, data: { user: userFor(id) } });
  }
  if (url === '/users/me' && config.method === 'patch') {
    patches.push(JSON.parse(String(config.data)) as Record<string, unknown>);
    if (patchFails) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    return ok({ success: true, data: { user: {} } });
  }
  return ok({ success: true });
});

function mark(id: string): string | undefined {
  return mockAllStores().get('blendi-pulse')?.get(onboardingKey(id));
}
function setMark(id: string, value: 'true' | 'false'): void {
  const stores = mockAllStores();
  if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
  stores.get('blendi-pulse')?.set(onboardingKey(id), value);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
}

beforeAll(() => {
  api.defaults.adapter = adapter;
  setupAxiosInterceptors(() => undefined);
});

beforeEach(async () => {
  serverStatus = undefined;
  profileReachable = true;
  refreshStatus = 200;
  patchFails = false;
  patches.length = 0;
  await useAuthStore.getState().logout();
  mockAllStores().clear();
  resetSessionRecovery();
  useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: false, isSessionPending: false, isNewUser: false });
});

const login = (id: string) => useAuthStore.getState().login({ email: `${id}@example.com`, password: 'x' });

describe('CP-N3.4 — login: o servidor decide', () => {
  it('completed → app, e a marca do aparelho vira "concluído" (cache)', async () => {
    serverStatus = 'completed';
    setMark('user-A', 'false');
    await login('user-A');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(mark('user-A')).toBe('true');
  });

  it('pending → onboarding mesmo num aparelho novo, sem marca (C1)', async () => {
    serverStatus = 'pending';
    await login('user-A');
    expect(useAuthStore.getState().isNewUser).toBe(true);
    expect(mark('user-A')).toBe('false');
  });

  it('unknown + marca "concluído" → app e migração preguiçosa (PATCH completingOnboarding)', async () => {
    serverStatus = 'unknown';
    setMark('user-A', 'true');
    await login('user-A');
    await flush();
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(patches).toEqual([{ completingOnboarding: true }]);
    expect(useAuthStore.getState().user?.onboardingStatus).toBe('completed');
  });

  it('pending + marca "concluído" (o PATCH final se perdeu) → app e migração, sem prender', async () => {
    serverStatus = 'pending';
    setMark('user-A', 'true');
    await login('user-A');
    await flush();
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(mark('user-A')).toBe('true');
    expect(patches).toEqual([{ completingOnboarding: true }]);
    expect(useAuthStore.getState().user?.onboardingStatus).toBe('completed');
  });

  it('unknown + migração sem rede: continua no app, sem erro, marca intacta', async () => {
    serverStatus = 'unknown';
    setMark('user-A', 'true');
    patchFails = true;
    await login('user-A');
    await flush();
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(patches).toHaveLength(1);
    expect(mark('user-A')).toBe('true');
  });

  it('unknown + marca "pendente" → onboarding; unknown sem marca → app (nunca prende)', async () => {
    serverStatus = 'unknown';
    setMark('user-A', 'false');
    await login('user-A');
    expect(useAuthStore.getState().isNewUser).toBe(true);

    await useAuthStore.getState().logout();
    await login('user-B');
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(patches).toEqual([]);
  });

  it('perfil não chegou e o login não trouxe o campo: segue o cache, sem marca → app (C2)', async () => {
    serverStatus = undefined;
    profileReachable = false;
    await login('user-A');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('o status vem já na resposta do login (GET /users/me falhou): pending → onboarding', async () => {
    serverStatus = 'pending';
    profileReachable = false;
    await login('user-A');
    expect(useAuthStore.getState().isNewUser).toBe(true);
  });
});

describe('CP-N3.4 — cadastro, Google e Apple', () => {
  it('cadastro: sempre onboarding e marca "pendente"', async () => {
    serverStatus = 'pending';
    await useAuthStore.getState().register({ email: 'user-N@example.com', password: 'x' } as never);
    expect(useAuthStore.getState().isNewUser).toBe(true);
    expect(mark('user-N')).toBe('false');
  });

  it('Google/Apple com conta nova (isNewUser) mesmo sem o campo → onboarding', async () => {
    profileReachable = false;
    await useAuthStore.getState()._setSession({
      user: userFor('user-G') as never,
      accessToken: 'access-user-G',
      refreshToken: 'r',
      isNewUser: true,
    });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isNewUser).toBe(true);
  });

  it('Google/Apple com conta existente: completed → app mesmo com marca "pendente" antiga', async () => {
    serverStatus = 'completed';
    setMark('user-G', 'false');
    await useAuthStore.getState()._setSession(
      { user: userFor('user-G') as never, accessToken: 'access-user-G', refreshToken: 'r', isNewUser: false },
      'apple'
    );
    expect(useAuthStore.getState().isNewUser).toBe(false);
    expect(mark('user-G')).toBe('true');
  });
});

describe('CP-N3.4 — restauração da sessão (antes de sair do splash)', () => {
  function seedSession(id: string): void {
    const stores = mockAllStores();
    if (!stores.has('blendi-pulse')) stores.set('blendi-pulse', new Map());
    stores.get('blendi-pulse')?.set(SESSION_USER_KEY, id);
  }

  it('com rede: pending do servidor → onboarding, decidido com isRestoringSession ainda true', async () => {
    seedSession('user-A');
    setMark('user-A', 'false');
    serverStatus = 'pending';
    const seen: Array<{ restoring: boolean; isNewUser: boolean }> = [];
    const unsubscribe = useAuthStore.subscribe((state) => {
      seen.push({ restoring: state.isRestoringSession, isNewUser: state.isNewUser });
    });
    await useAuthStore.getState().restoreSession();
    unsubscribe();
    expect(useAuthStore.getState().isNewUser).toBe(true);
    // Quando o splash sai (restoring false), a decisão já é a do servidor.
    const firstAfterSplash = seen.find((entry) => !entry.restoring);
    expect(firstAfterSplash?.isNewUser).toBe(true);
  });

  it('com rede: completed → app', async () => {
    seedSession('user-A');
    setMark('user-A', 'false');
    serverStatus = 'completed';
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('sem rede (refresh 503): segue o cache — marca "concluído" → app; sem marca → app (C3)', async () => {
    seedSession('user-A');
    setMark('user-A', 'true');
    refreshStatus = 503;
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().isNewUser).toBe(false);

    mockAllStores().get('blendi-pulse')?.delete(onboardingKey('user-A'));
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('refresh ok mas o perfil não chegou: segue o cache (nunca onboarding por falta de resposta)', async () => {
    seedSession('user-A');
    profileReachable = false;
    serverStatus = 'pending';
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });
});

describe('CP-N3.4 — conclusão no PATCH final (C5) e limpeza por conta (C13)', () => {
  it('markOnboardingSavedOnServer: marca "concluído" e status no perfil, mas o onboarding segue aberto até o fim da animação', async () => {
    serverStatus = 'pending';
    await login('user-A');
    useAuthStore.getState().markOnboardingSavedOnServer({ planFollowing: 'nutritionist' });
    expect(mark('user-A')).toBe('true');
    expect(useAuthStore.getState().isNewUser).toBe(true);
    expect(useAuthStore.getState().user?.onboardingStatus).toBe('completed');
    expect(useAuthStore.getState().user?.planFollowing).toBe('nutritionist');

    await useAuthStore.getState().completeOnboarding();
    expect(useAuthStore.getState().isNewUser).toBe(false);
  });

  it('logout apaga o rascunho do onboarding (plano, consentimento) e a intenção "Cadastrar minha dieta"', async () => {
    serverStatus = 'completed';
    await login('user-A');
    useOnboardingStore.getState().setPlanFollowing('self');
    useOnboardingStore.getState().setHealthConsent({ status: 'declined', sent: false });
    setPostOnboardingIntent('user-A', 'dietPlan');

    await useAuthStore.getState().logout();

    expect(useOnboardingStore.getState().planFollowing).toBeNull();
    expect(useOnboardingStore.getState().healthConsent).toBeNull();
    expect(takePostOnboardingIntent('user-A')).toBeNull();
  });

  it('exclusão apaga a marca da conta', async () => {
    serverStatus = 'completed';
    await login('user-A');
    expect(mark('user-A')).toBe('true');
    await useAuthStore.getState().deleteAccount();
    expect(mark('user-A')).toBeUndefined();
  });
});
