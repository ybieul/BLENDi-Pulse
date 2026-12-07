// apps/mobile/src/store/auth.store.ts
// Fonte da verdade sobre o estado de autenticação no app.
//
// ─── Decisões técnicas ────────────────────────────────────────────────────────
//
// 1. ACCESS TOKEN em memória (Zustand), nunca em disco.
//    Tokens de curta duração (15 min) não precisam sobreviver a reinicializações.
//    Mantê-los só na RAM reduz a superfície de ataque — não podem ser extraídos
//    por leitura do AsyncStorage/MMKV mesmo em dispositivos sem jailbreak.
//
// 2. REFRESH TOKEN no expo-secure-store (Keychain iOS / Keystore Android).
//    Único token que precisa persistir entre sessões. O Secure Store usa
//    encriptação nativa da plataforma — é o local mais seguro disponível no Expo.
//    Chave: 'blendi_refresh_token'
//    Opções: requireAuthentication: false (login silencioso sem Face ID/PIN),
//            keychainAccessible: AFTER_FIRST_UNLOCK (disponível após desbloqueio,
//            mas não antes — protege contra extração cold-boot).
//
// 3. INTERCEPTORS registrados pelo próprio store (setupAxiosInterceptors).
//    Isso garante que o interceptor de request sempre leia o token mais recente
//    do estado Zustand via getState(), sem closures desatualizados.
//    Deve ser chamado uma única vez na inicialização do app (App.tsx).
//
// 4. RETRY 401 com flag _isRetry.
//    O interceptor de response detecta 401, tenta refresh uma única vez.
//    Se o refresh falhar, chama logout() e navega para login.
//    A flag evita loops infinitos de retry.
//
// 5. isAuthenticated é DERIVADO do accessToken — nunca armazenado como boolean
//    separado para evitar estados inconsistentes (ex: token presente mas
//    isAuthenticated = false por bug de sincronização).

import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { api } from '../config/api';
import { createAppStorage } from '../config/storage';
import { clearLastPantryPreview } from '../utils/pantryLastPreview.utils';
import { useGamificationStore } from './gamification.store';
import * as AuthService from '../services/auth.service';
import {
  mapCurrentUserProfile,
  type AuthResponse,
  type AuthUser,
  type CurrentUserProfileResponse,
} from '../services/auth.service';
import { identifyAnalyticsUser, resetAnalyticsUser, trackEvent } from '../services/analytics.service';
import { identifyPurchasesUser, logoutPurchasesUser } from '../services/purchase.service';
import { clearTutorialLocalState } from '../features/tutorial/tutorialStorage';
import { reportAppError } from '../services/errorReporting';
import type { RegisterInput, LoginInput } from '@blendi/shared';

// ─── Constantes ───────────────────────────────────────────────────────────────

const REFRESH_TOKEN_KEY = 'blendi_refresh_token';
const ONBOARDING_COMPLETED_KEY = 'onboarding_completed';
const authStorage = createAppStorage('blendi-pulse');

/** Opções de segurança máxima disponíveis no Expo Secure Store. */
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  // Disponível após o primeiro desbloqueio do dispositivo.
  // Mais restritivo que o padrão (AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY limita
  // a restaurações de backup, mas é excessivo para refresh tokens).
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

type AuthSessionData = AuthResponse['data'] & {
  isNewUser?: boolean;
};

/** Origem do cadastro no evento sign_up (antes, o Apple saía como 'google'). */
type SignUpMethod = 'google' | 'apple';


async function fetchCurrentUserProfile(): Promise<AuthUser> {
  const response = await api.get<CurrentUserProfileResponse>('/users/me');
  return mapCurrentUserProfile(response.data.data.user);
}

function normalizeAuthUser(user: AuthUser): AuthUser {
  return {
    ...user,
    hasProfilePhoto: user.hasProfilePhoto ?? false,
    profilePhotoUpdatedAt: user.profilePhotoUpdatedAt ?? null,
    isPro: user.isPro ?? false,
    subscriptionId: user.subscriptionId ?? null,
    subscriptionPlan: user.subscriptionPlan ?? null,
    subscriptionExpiresAt: user.subscriptionExpiresAt ?? null,
    subscriptionCancelRequestedAt: user.subscriptionCancelRequestedAt ?? null,
    revenueCatCustomerId: user.revenueCatCustomerId ?? null,
  };
}

async function hydrateAuthenticatedUserAndPayments(fallbackUser: AuthUser): Promise<AuthUser> {
  let nextUser = normalizeAuthUser(fallbackUser);

  try {
    nextUser = normalizeAuthUser(await fetchCurrentUserProfile());
  } catch {
    // Mantem os dados imediatos do login se a hidratacao falhar temporariamente.
  }

  await identifyPurchasesUser(nextUser.id);
  identifyAnalyticsUser(nextUser.id);
  return nextUser;
}

function hasPendingOnboarding(): boolean {
  return authStorage.getString(ONBOARDING_COMPLETED_KEY) === 'false';
}

function persistOnboardingCompletion(isCompleted: boolean): void {
  authStorage.set(ONBOARDING_COMPLETED_KEY, isCompleted);
}

/**
 * Persiste o refresh token no expo-secure-store (Keychain/Keystore nativo)
 * — o único mecanismo usado para esta credencial. Se a escrita falhar por
 * qualquer motivo, a sessão simplesmente não é persistida (o usuário
 * precisará fazer login de novo na próxima abertura do app) — NUNCA cai
 * para MMKV sem criptografia. Achado A1 do diagnóstico de segurança: o
 * fallback anterior gravava a credencial de sessão em texto claro no
 * sandbox do app, silenciosamente, sem nenhum alerta.
 */
async function setRefreshToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(
      REFRESH_TOKEN_KEY,
      token,
      SECURE_STORE_OPTIONS
    );
  } catch (error) {
    console.warn(
      '[auth.store] Falha ao persistir o refresh token no SecureStore — a sessão não será mantida entre aberturas do app.',
      error
    );
    // CP-N0.1: sem o valor do token, só a operação.
    reportAppError(error, { area: 'storage', operation: 'securestore-write-session' });
  }
}

async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(
      REFRESH_TOKEN_KEY,
      SECURE_STORE_OPTIONS
    );
  } catch (error) {
    console.warn('[auth.store] Falha ao ler o refresh token do SecureStore.', error);
    reportAppError(error, { area: 'storage', operation: 'securestore-read-session' });
    return null;
  }
}

async function deleteRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY, SECURE_STORE_OPTIONS);
  } catch (error) {
    // Não relança — o objetivo (limpar a sessão local) deve ser considerado
    // alcançado mesmo se o SecureStore falhar, para o logout sempre funcionar.
    console.warn('[auth.store] Falha ao remover o refresh token do SecureStore.', error);
    reportAppError(error, { area: 'storage', operation: 'securestore-delete-session' });
  }
}

// CP-1.1.4b: dados locais ligados à conta que não podem sobrar para a próxima
// sessão no aparelho (hoje, a última prévia do Pantry Scanner).
function clearUserDeviceData(userId: string | undefined): void {
  if (!userId) {
    return;
  }

  try {
    clearLastPantryPreview(userId);
  } catch {
    // Melhor esforço: não bloqueia sair da conta.
  }
}

function syncGamificationTotalXP(user: AuthUser | null): void {
  useGamificationStore.getState().setTotalXP(user?.totalXP ?? 0);
}

// ─── Tipos do store ───────────────────────────────────────────────────────────

interface AuthState {
  /** Dados públicos do usuário autenticado, ou null se não autenticado. */
  user: AuthUser | null;
  /** Access token JWT em memória — NUNCA persiste em disco. */
  accessToken: string | null;
  /** Derivado: true se accessToken não for null. */
  isAuthenticated: boolean;
  /** true quando a sessão atual foi criada por um primeiro login via Google. */
  isNewUser: boolean;
  /** true durante operações assíncronas de auth (login, register, restoreSession). */
  isLoading: boolean;
  /**
   * true enquanto o boot ainda está restaurando a sessão persistida.
   * Começa como true para evitar flicker do fluxo público antes do refresh.
   */
  isRestoringSession: boolean;
}

interface AuthActions {
  /** Registra um novo usuário e inicia a sessão. */
  register: (input: RegisterInput) => Promise<void>;
  /** Autentica um usuário existente e inicia a sessão. */
  login: (input: LoginInput) => Promise<void>;
  /** Limpa a sessão local e remove o refresh token do Secure Store. */
  logout: () => Promise<void>;
  /**
   * Exclui permanentemente a conta no backend e, só em caso de sucesso,
   * limpa a sessão local (mesmo estado final de um logout). Se a chamada ao
   * backend falhar, a promise rejeita e a sessão local permanece intacta —
   * ao contrário de logout(), não é melhor esforço.
   */
  deleteAccount: () => Promise<void>;
  /**
   * Tenta restaurar a sessão a partir do refresh token persistido.
   * Deve ser chamada no boot do app (App.tsx) antes de exibir qualquer tela.
   * Não lança exceção — se falhar, o usuário permanece deslogado.
    * Após refresh bem-sucedido, tenta hidratar o perfil via GET /users/me.
    * Se essa etapa falhar temporariamente, a sessão continua restaurada e o
    * perfil pode ser recarregado mais tarde por outras queries da aplicação.
   */
  restoreSession: () => Promise<void>;
  setUser: (user: AuthUser | null) => void;
  /** @internal Usado pelo interceptor do Axios. Não chamar diretamente em componentes. */
  _setAccessToken: (token: string | null) => void;
  /**
   * @internal Persiste uma sessão completa recebida da API.
    * Salva o refresh token no Secure Store e atualiza user + accessToken no estado.
   * Usado pelo useGoogleAuth após OAuth bem-sucedido.
   * Não chamar diretamente em componentes.
   */
    _setSession: (data: AuthSessionData, signUpMethod?: SignUpMethod) => Promise<void>;
  /**
   * Atualiza o campo timezone no perfil do usuário no store após uma
   * sincronização bem-sucedida com o backend (PATCH /auth/timezone).
   * Chamada por timezone.service.ts — não chamar diretamente em componentes.
   */
  updateTimezone: (timezone: string) => void;
  updateUserProfile: (updates: Partial<AuthUser>) => void;
  /** Marca o onboarding como concluído e libera o acesso ao app principal. */
  completeOnboarding: () => Promise<void>;
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useAuthStore = create<AuthState & AuthActions>((set, get) => ({
  // Estado inicial
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isNewUser: false,
  isLoading: false,
  isRestoringSession: true,

  setUser: (user) => {
    syncGamificationTotalXP(user);
    set({ user });
  },

  // ── register ─────────────────────────────────────────────────────────────

  register: async (input) => {
    set({ isLoading: true });
    try {
      const data = await AuthService.register(input);

      await setRefreshToken(data.refreshToken);

      set({
        accessToken: data.accessToken,
        isAuthenticated: true,
        isNewUser: true,
      });

      const hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
      get().setUser(hydratedUser);
      trackEvent('sign_up', { method: 'email' });

      persistOnboardingCompletion(false);
    } finally {
      set({ isLoading: false });
    }
  },

  // ── login ─────────────────────────────────────────────────────────────────

  login: async (input) => {
    set({ isLoading: true });
    try {
      const data = await AuthService.login(input);

      await setRefreshToken(data.refreshToken);

      set({
        accessToken: data.accessToken,
        isAuthenticated: true,
        isNewUser: hasPendingOnboarding(),
      });

      const hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
      get().setUser(hydratedUser);
    } finally {
      set({ isLoading: false });
    }
  },

  // ── logout ────────────────────────────────────────────────────────────────

  logout: async () => {
    // Revoga a sessão no servidor (incrementa tokenVersion — invalida todos
    // os refresh tokens emitidos) ANTES de limpar o estado local: o
    // interceptor do Axios lê o accessToken do estado atual, então a
    // chamada precisa acontecer enquanto ele ainda está presente.
    // Melhor esforço — falha de rede/servidor não deve bloquear o logout
    // local, o usuário precisa conseguir sair do app mesmo offline.
    //
    // Só chama a API se já houver um accessToken em memória. Sem essa guarda,
    // um logout() disparado sem sessão (ex: uma query global 401 antes do
    // login) faz POST /auth/logout sem token, que também 401, reentra no
    // interceptor de refresh e chama logout() de novo — uma recursão que só
    // para quando aparece um refresh token válido, podendo então concluir
    // DEPOIS de um login bem-sucedido e apagar a sessão recém-criada.
    if (get().accessToken !== null) {
      try {
        await AuthService.logout();
      } catch {
        // Sessão local é limpa de qualquer forma abaixo.
      }
    }

    // Remove do Secure Store (melhor esforço — não bloqueia o logout se falhar)
    await deleteRefreshToken();

    clearUserDeviceData(get().user?.id);
    get().setUser(null);

    set({
      accessToken: null,
      isAuthenticated: false,
      isNewUser: false,
    });

    await logoutPurchasesUser();
    resetAnalyticsUser();
  },

  // ── deleteAccount ────────────────────────────────────────────────────────

  deleteAccount: async () => {
    // Ao contrário de logout(), chamar a API NÃO é melhor esforço: se o
    // backend falhar em excluir a conta, a promise precisa rejeitar aqui
    // mesmo, antes de qualquer limpeza local — o caller (UI) mostra o erro
    // e a sessão continua válida, porque a conta ainda existe no servidor.
    await AuthService.deleteAccount();

    // A partir daqui a exclusão já foi confirmada pelo backend — limpeza
    // local idêntica à de logout(), para a conta excluída terminar no mesmo
    // estado de "deslogado" que um logout normal.
    await deleteRefreshToken();

    const deletedUserId = get().user?.id;
    clearUserDeviceData(deletedUserId);
    // CP-C2a: só na exclusão (no logout o progresso fica para retomar).
    if (deletedUserId) clearTutorialLocalState(deletedUserId);
    get().setUser(null);

    set({
      accessToken: null,
      isAuthenticated: false,
      isNewUser: false,
    });

    await logoutPurchasesUser();
    resetAnalyticsUser();
  },

  // ── restoreSession ────────────────────────────────────────────────────────

  restoreSession: async () => {
    set({ isLoading: true, isRestoringSession: true });
    try {
      const storedRefreshToken = await getRefreshToken();

      if (!storedRefreshToken) {
        // Nenhuma sessão prévia — usuário precisa fazer login
        return;
      }

      // Tenta obter um novo par de tokens com o refresh token persistido
      const tokens = await AuthService.refreshTokens(storedRefreshToken);

      // Persiste o novo refresh token (rotação)
      await setRefreshToken(tokens.refreshToken);

      get().setUser(null);

      set({
        accessToken: tokens.accessToken,
        isAuthenticated: true,
        isNewUser: hasPendingOnboarding(),
      });

      try {
        const user = await fetchCurrentUserProfile();
        const normalizedUser = normalizeAuthUser(user);
        get().setUser(normalizedUser);
        await identifyPurchasesUser(normalizedUser.id);
        identifyAnalyticsUser(normalizedUser.id);
      } catch {
        // Preserva a sessão restaurada mesmo se o perfil não puder ser hidratado agora.
      }
    } catch (error) {
      // Refresh token inválido/expirado — limpa sessão silenciosamente
      reportRefreshFailure(error, 'restore-session-then-logout');
      await get().logout();
    } finally {
      set({ isLoading: false, isRestoringSession: false });
    }
  },

  // ── _setAccessToken ───────────────────────────────────────────────────────

  _setAccessToken: (token) => {
    set({
      accessToken: token,
      isAuthenticated: token !== null,
    });
  },

  // ── _setSession ───────────────────────────────────────────────────────────

  _setSession: async (data, signUpMethod = 'google') => {
    const shouldShowOnboarding = data.isNewUser === true || hasPendingOnboarding();

    await setRefreshToken(data.refreshToken);

    if (data.isNewUser === true) {
      persistOnboardingCompletion(false);
      trackEvent('sign_up', { method: signUpMethod });
    }

    set({
      accessToken: data.accessToken,
      isAuthenticated: true,
      isNewUser: shouldShowOnboarding,
    });

    const hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
    get().setUser(hydratedUser);
  },

  // ── updateTimezone ────────────────────────────────────────────────────────

  updateTimezone: (timezone) => {
    const { user } = get();
    // Só atualiza se houver um perfil de usuário carregado em memória.
    // Se a hidratação do perfil ainda não tiver acontecido, a atualização
    // local é ignorada e o valor correto será buscado depois no backend.
    if (user === null) return;
    get().setUser({ ...user, timezone });
  },

  updateUserProfile: (updates) => {
    const { user } = get();

    if (user === null) {
      return;
    }

    get().setUser({ ...user, ...updates });
  },

  // ── completeOnboarding ───────────────────────────────────────────────────

  completeOnboarding: () => {
    persistOnboardingCompletion(true);
    set({ isNewUser: false });
    return Promise.resolve();
  },
}));

// ─── Interceptors do Axios ────────────────────────────────────────────────────
// Deve ser chamado UMA VEZ na inicialização do app (App.tsx).
// Usar getState() em vez de closure garante leitura do token mais recente.

// Tipo interno para rastrear se uma requisição já foi retentada
interface RetryableRequest extends InternalAxiosRequestConfig {
  _isRetry?: boolean;
}

let interceptorsRegistered = false;

// CP-N0.1: a rota de refresh nunca dispara outro refresh. Antes, o 401 do
// próprio POST /auth/refresh (token expirado, revogado por logout/troca de
// senha, conta desativada) entrava neste interceptor como qualquer outra
// requisição e pedia um refresh novo com o mesmo token — em loop, sem fim
// (/auth/refresh não tem rate limit): o restoreSession nunca terminava e o
// aparelho martelava a API. Agora o 401 do refresh segue direto para quem
// chamou, que limpa a sessão como sempre foi a intenção.
const REFRESH_ROUTE = '/auth/refresh';

function isRefreshRequest(config: { url?: string } | undefined): boolean {
  return typeof config?.url === 'string' && config.url.split('?', 1)[0]?.endsWith(REFRESH_ROUTE) === true;
}

/**
 * CP-N0.1: falha de refresh que NÃO é recusa do token (rede, timeout, 5xx,
 * SecureStore) desloga o usuário do mesmo jeito — registra no PostHog para
 * medir quantas sessões caem por instabilidade, não por token inválido.
 */
function reportRefreshFailure(error: unknown, operation: string): void {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status !== undefined && status >= 400 && status < 500) return; // token recusado: esperado
  reportAppError(error, { area: 'auth', operation, status });
}

export function setupAxiosInterceptors(
  onSessionExpired: () => void
): void {
  // Guard: não registra duas vezes (ex: React StrictMode monta duas vezes em dev)
  if (interceptorsRegistered) return;
  interceptorsRegistered = true;

  // ── Interceptor de REQUEST: attach token ──────────────────────────────────
  api.interceptors.request.use((config) => {
    const { accessToken } = useAuthStore.getState();
    if (accessToken) {
      config.headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return config;
  });

  // ── Interceptor de RESPONSE: retry 401 ────────────────────────────────────
  api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest = error.config as RetryableRequest | undefined;

      // Só tenta refresh em erros 401 e se ainda não foi tentado
      const is401 = error.response?.status === 401;
      const alreadyRetried = originalRequest?._isRetry === true;

      if (!is401 || alreadyRetried || !originalRequest || isRefreshRequest(originalRequest)) {
        return Promise.reject(error);
      }

      // Marca a requisição como retentada para evitar loop infinito
      originalRequest._isRetry = true;

      try {
        // Lê o refresh token do Secure Store
        const storedRefreshToken = await getRefreshToken();

        if (!storedRefreshToken) {
          throw new Error('No refresh token available');
        }

        // Obtém novo par de tokens
        const tokens = await AuthService.refreshTokens(storedRefreshToken);

        // Persiste novo refresh token (rotação)
        await setRefreshToken(tokens.refreshToken);

        // Atualiza access token no store
        useAuthStore.getState()._setAccessToken(tokens.accessToken);

        // Refaz a requisição original com o novo token
        originalRequest.headers['Authorization'] = `Bearer ${tokens.accessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        // Refresh falhou — sessão expirada, redireciona para login
        reportRefreshFailure(refreshError, 'refresh-then-logout');
        await useAuthStore.getState().logout();
        onSessionExpired();
        return Promise.reject(error);
      }
    }
  );
}
