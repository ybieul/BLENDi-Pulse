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
// 4. RETRY 401 com flag _isRetry e UM refresh por vez (CP-N0.1a).
//    O interceptor de response detecta 401, tenta refresh uma única vez por
//    requisição. Vários 401 ao mesmo tempo esperam o MESMO POST /auth/refresh
//    (single-flight) e são refeitos com o token novo — a API rotaciona o
//    refresh token, e dois refresh com o mesmo token disputariam a rotação.
//    Só desloga quando o servidor RECUSA o token (classifyRefreshFailure);
//    sem internet, timeout, 5xx ou 429 a sessão continua e o refresh tenta
//    de novo depois.
//
// 5. isAuthenticated = accessToken presente OU sessão pendente
//    (isSessionPending): sessão salva no aparelho cujo refresh ainda não
//    conseguiu falar com o servidor (ex.: app aberto em modo avião). Antes
//    era só o accessToken, e a falta de rede no boot deslogava o usuário.

import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { api } from '../config/api';
import { createAppStorage } from '../config/storage';
import { clearLastPantryPreview } from '../utils/pantryLastPreview.utils';
import { queryClient, queryPersister } from '../config/queryClient';
import { clearDietDeviceData } from '../features/diet/model/dietDeviceData';
import { clearProfilePhotoCache } from '../utils/profilePhotoCache.utils';
import {
  clearAllPendingBlends,
  discardPendingBlendsForUser,
  restorePendingBlendsForUser,
  setPendingLogOwnerResolver,
  stashPendingBlendsForUser,
} from '../utils/pendingBlends.utils';
import {
  clearAllDirtyFlags,
  discardShoppingListsForUser,
  stashDirtyShoppingListsForUser,
  takeStashedShoppingListsForUser,
} from '../utils/shoppingListSync.utils';
import { QUERY_KEYS } from '../config/cache.config';
import type { ShoppingListDetail } from '@blendi/shared';
import { useBlendStore } from './blend.store';
import { useOnboardingStore } from './onboarding.store';
import { usePulseAIStore } from './pulseAi.store';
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
import { runSessionEndHandlers } from '../utils/sessionEnd.utils';
import { clearTutorialLocalState } from '../features/tutorial/tutorialStorage';
import { decideOnboarding, type OnboardingDeviceMark } from '../features/onboarding/onboardingDecision';
import { clearPostOnboardingIntent } from '../features/onboarding/postOnboardingIntent';
import { reportAppError } from '../services/errorReporting';
import { useNetworkStore } from './network.store';
import type { RegisterInput, LoginInput } from '@blendi/shared';

// ─── Constantes ───────────────────────────────────────────────────────────────

const REFRESH_TOKEN_KEY = 'blendi_refresh_token';
// CP-N0.3b: a marca de onboarding é guardada POR CONTA
// (`onboarding_completed:<id>`) e sobrevive ao logout, para a conta retomar o
// onboarding pendente quando entrar de novo; só a exclusão apaga. A chave
// antiga, global, é migrada para a conta da sessão (ver hasPendingOnboarding).
const LEGACY_ONBOARDING_COMPLETED_KEY = 'onboarding_completed';
const ONBOARDING_COMPLETED_KEY_PREFIX = 'onboarding_completed:';
// Conta da sessão guardada no aparelho: a restauração de sessão decide o
// onboarding antes de o perfil chegar (offline, ele pode nem chegar).
const SESSION_USER_ID_KEY = 'session_user_id';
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

function onboardingKey(userId: string): string {
  return `${ONBOARDING_COMPLETED_KEY_PREFIX}${userId}`;
}

function readSessionUserId(): string | undefined {
  return authStorage.getString(SESSION_USER_ID_KEY) || undefined;
}

/** A marca global (antes do CP-N0.3b) passa a ser da conta `userId`, se ela ainda não tiver a sua. */
function migrateLegacyOnboarding(userId: string): void {
  const legacy = authStorage.getString(LEGACY_ONBOARDING_COMPLETED_KEY);
  if (legacy === undefined) return;
  if (authStorage.getString(onboardingKey(userId)) === undefined) {
    authStorage.set(onboardingKey(userId), legacy);
  }
  authStorage.delete(LEGACY_ONBOARDING_COMPLETED_KEY);
}

/**
 * Onboarding pendente da conta `userId` (ou, sem ela, da conta da sessão
 * guardada). Sem conta nenhuma conhecida, vale a marca global antiga — só
 * existe num aparelho que ainda não abriu esta versão com a sessão dele.
 */
function hasPendingOnboarding(userId?: string): boolean {
  return readOnboardingMark(userId) === 'pending';
}

/** CP-N3.4 — a marca do aparelho como três estados (null = nenhuma marca). */
function readOnboardingMark(userId?: string): OnboardingDeviceMark {
  const id = userId ?? readSessionUserId();
  let raw: string | undefined;
  if (!id) {
    raw = authStorage.getString(LEGACY_ONBOARDING_COMPLETED_KEY);
  } else {
    migrateLegacyOnboarding(id);
    raw = authStorage.getString(onboardingKey(id));
  }
  if (raw === 'true') return 'completed';
  if (raw === 'false') return 'pending';
  return null;
}

// ─── CP-N3.4 — Onboarding decidido pelo servidor (decisão 10, C1–C4) ────────

// Uma migração preguiçosa por conta por abertura do app (o PATCH é idempotente).
const onboardingMigrationsInFlight = new Set<string>();

/**
 * Conta antiga (status 'unknown') que concluiu o onboarding neste aparelho:
 * avisa o servidor (PATCH completingOnboarding). Melhor esforço — sem rede,
 * tenta na próxima abertura; nunca bloqueia nem muda a tela.
 */
function migrateOnboardingCompletion(userId: string): void {
  if (onboardingMigrationsInFlight.has(userId)) return;
  onboardingMigrationsInFlight.add(userId);
  api
    .patch('/users/me', { completingOnboarding: true })
    .then(() => {
      const current = useAuthStore.getState().user;
      if (current?.id === userId) useAuthStore.getState().updateUserProfile({ onboardingStatus: 'completed' });
    })
    .catch(() => {
      // Fica 'unknown' no servidor; a marca do aparelho continua valendo.
      onboardingMigrationsInFlight.delete(userId);
    });
}

/**
 * Aplica a regra única (decideOnboarding) para `user` — o perfil que chegou
 * (GET /users/me ou a resposta do login), ou null se nada chegou e só se
 * conhece a conta da sessão. Grava a marca do aparelho como cache da
 * resposta do servidor e dispara a migração preguiçosa. Devolve se o
 * onboarding deve abrir.
 */
function resolveOnboardingFor(
  user: AuthUser | null,
  options: { userId?: string; isNewAccount?: boolean } = {}
): boolean {
  const userId = user?.id ?? options.userId ?? readSessionUserId();
  const decision = decideOnboarding({
    serverStatus: user?.onboardingStatus,
    deviceMark: readOnboardingMark(userId),
    isNewAccount: options.isNewAccount,
  });
  if (decision.markToStore !== null) {
    const mark = decision.markToStore;
    bestEffort(() => persistOnboardingCompletion(mark === 'completed', userId));
  }
  if (decision.migrateCompletion && userId) migrateOnboardingCompletion(userId);
  return decision.showOnboarding;
}

function persistOnboardingCompletion(isCompleted: boolean, userId: string | undefined): void {
  if (!userId) {
    authStorage.set(LEGACY_ONBOARDING_COMPLETED_KEY, isCompleted);
    return;
  }
  authStorage.set(onboardingKey(userId), isCompleted);
  authStorage.delete(LEGACY_ONBOARDING_COMPLETED_KEY);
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

/**
 * CP-N0.1a: falha ao LER o SecureStore não é o mesmo que "não há sessão".
 * O Keychain pode estar indisponível por um instante (ex.: logo após o
 * boot) — a sessão continua guardada e não pode ser descartada por isso.
 */
class RefreshTokenReadError extends Error {
  constructor(cause: unknown) {
    super('Refresh token could not be read from SecureStore');
    this.name = 'RefreshTokenReadError';
    this.cause = cause;
  }
}

/** Nenhum refresh token guardado: não há sessão para renovar. */
class MissingRefreshTokenError extends Error {
  constructor() {
    super('No refresh token available');
    this.name = 'MissingRefreshTokenError';
  }
}

/** Lê o refresh token. `null` = não há; lança RefreshTokenReadError se o SecureStore falhar. */
async function readRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(
      REFRESH_TOKEN_KEY,
      SECURE_STORE_OPTIONS
    );
  } catch (error) {
    console.warn('[auth.store] Falha ao ler o refresh token do SecureStore.', error);
    reportAppError(error, { area: 'storage', operation: 'securestore-read-session' });
    throw new RefreshTokenReadError(error);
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
/** Executa uma limpeza de logout sem deixar uma falha bloquear as demais. */
function bestEffort(step: () => void): void {
  try {
    step();
  } catch {
    // Melhor esforço: não bloqueia sair da conta.
  }
}

/**
 * CP-N0.3a (achado A6 do CP-N0.3) — Dados da conta guardados no aparelho fora
 * do React Query. Chamado por logout() e deleteAccount(), DEPOIS de tirar a
 * sessão. Limpa o que é da conta; fica o que é do aparelho (tema, idioma,
 * duração do timer, roteiro do tutorial em cache) e o que já é guardado por
 * conta e só lido para ela (progresso do tutorial — retomado no próximo
 * login, decisão do CP-C2a; a exclusão apaga à parte).
 */
function clearAccountDeviceData(userId: string | undefined, options: { accountDeleted?: boolean } = {}): void {
  if (userId) {
    bestEffort(() => clearLastPantryPreview(userId));
    bestEffort(() => clearProfilePhotoCache(userId));
    // Fila offline de blends: guardada no nome da conta (volta no próximo
    // login dela), nunca enviada pela conta seguinte. Conta excluída: descarta.
    bestEffort(() =>
      options.accountDeleted ? discardPendingBlendsForUser(userId) : stashPendingBlendsForUser(userId)
    );
    // CP-N0.3b: listas de compras com edição não enviada (a edição mora no
    // cache, apagado logo depois): guardadas no nome da conta, como a fila.
    bestEffort(() =>
      options.accountDeleted
        ? discardShoppingListsForUser(userId)
        : stashDirtyShoppingListsForUser(userId, listId =>
            queryClient.getQueryData<ShoppingListDetail>([...QUERY_KEYS.shoppingListDetail, listId])
          )
    );
    // CP-N0.3b: a marca de onboarding é por conta e fica para retomar; só a
    // exclusão apaga.
    if (options.accountDeleted) bestEffort(() => authStorage.delete(onboardingKey(userId)));
    bestEffort(() => onboardingMigrationsInFlight.delete(userId));
  } else {
    // Sem saber de quem é a fila, ela não pode ir para a próxima conta.
    bestEffort(() => clearAllPendingBlends());
    // As marcas sem a edição (que vai embora com o cache) não servem para nada.
    bestEffort(() => clearAllDirtyFlags());
  }
  // A conta desta sessão deixa de ser a do aparelho; a marca global antiga,
  // se ainda existir, não tem mais dono.
  bestEffort(() => authStorage.delete(SESSION_USER_ID_KEY));
  bestEffort(() => authStorage.delete(LEGACY_ONBOARDING_COMPLETED_KEY));
  bestEffort(() => useBlendStore.getState().resetForSignOut());
  bestEffort(() => usePulseAIStore.getState().clearPendingProtocol());
  // CP-N3.4 (C13): o rascunho do onboarding (plano alimentar, consentimento
  // ainda não enviado) e a intenção "Cadastrar minha dieta" são da conta.
  bestEffort(() => useOnboardingStore.getState().resetOnboarding());
  bestEffort(() => clearPostOnboardingIntent());
  // CP-N3.2 (risco D4): rascunho da Minha dieta, revision guardada depois do
  // próprio DELETE (D11) e FoodPicker pendente — a conta seguinte começa sem nada.
  bestEffort(() => clearDietDeviceData());
}

/**
 * CP-N0.3a — Apaga o cache do React Query da conta: em memória (queries e
 * mutations) e o guardado no aparelho. Chamado depois de tirar a sessão
 * (accessToken null), para nenhuma busca nova sair com o token antigo; as
 * buscas em andamento são canceladas antes.
 */
async function clearAccountQueryCache(): Promise<void> {
  try {
    await queryClient.cancelQueries();
  } catch {
    // Melhor esforço.
  }
  bestEffort(() => queryClient.clear());
  try {
    await queryPersister.removeClient();
  } catch {
    // Melhor esforço: o cache em memória já foi limpo.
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
  /**
   * CP-N0.1a: sessão salva no aparelho, ainda sem accessToken porque o
   * refresh não conseguiu falar com o servidor (sem internet, timeout, 5xx,
   * 429, SecureStore indisponível). O usuário continua logado; o refresh é
   * refeito na próxima chamada à API, ao voltar ao primeiro plano, quando a
   * rede volta e por um timer com backoff.
   */
  isSessionPending: boolean;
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
  /**
   * CP-N3.4 (C5): o PATCH final do onboarding (completingOnboarding: true)
   * deu certo — o servidor já sabe. Grava o cache do aparelho e o perfil em
   * memória, mas o onboarding continua aberto (a tela "Montando seu plano"
   * ainda roda; completeOnboarding() libera o app no fim dela).
   */
  markOnboardingSavedOnServer: (updates?: Partial<AuthUser>) => void;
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
  isSessionPending: false,

  setUser: (user) => {
    syncGamificationTotalXP(user);
    if (user) {
      // CP-N0.3b: conta desta sessão (a restauração lê antes do perfil chegar).
      bestEffort(() => {
        migrateLegacyOnboarding(user.id);
        authStorage.set(SESSION_USER_ID_KEY, user.id);
      });
      // CP-N0.3a: blends offline guardados no logout desta conta voltam à fila.
      bestEffort(() => restorePendingBlendsForUser(user.id));
      // CP-N0.3b: listas com edição não enviada voltam ao cache, sujas. O
      // dado entra "fresco" (sem nova busca por staleTime) e o envio roda
      // quando a conta muda (useNetworkStatus).
      bestEffort(() => {
        for (const { listId, detail } of takeStashedShoppingListsForUser(user.id)) {
          queryClient.setQueryData([...QUERY_KEYS.shoppingListDetail, listId], detail);
        }
      });
    }
    set({ user });
  },

  // ── register ─────────────────────────────────────────────────────────────

  register: async (input) => {
    set({ isLoading: true });
    try {
      const data = await AuthService.register(input);

      await setRefreshToken(data.refreshToken);
      resetSessionRecovery();

      set({
        accessToken: data.accessToken,
        isAuthenticated: true,
        isSessionPending: false,
        isNewUser: true,
      });

      const hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
      get().setUser(hydratedUser);
      trackEvent('sign_up', { method: 'email' });

      // CP-N3.4: conta nova sempre abre o onboarding (o servidor diz
      // 'pending'); a marca do aparelho fica como cache.
      set({ isNewUser: resolveOnboardingFor(hydratedUser, { isNewAccount: true }) });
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
      resetSessionRecovery();

      // CP-N3.4 (C2): o RootNavigator só troca de ramo depois da decisão do
      // onboarding (perfil do GET /users/me ou, sem ele, o usuário do
      // próprio login, que já traz onboardingStatus). O token entra antes:
      // o GET /users/me precisa dele.
      set({ accessToken: data.accessToken, isSessionPending: false });

      let hydratedUser = normalizeAuthUser(data.user);
      try {
        hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
      } finally {
        get().setUser(hydratedUser);
        set({ isAuthenticated: true, isNewUser: resolveOnboardingFor(hydratedUser) });
      }
    } finally {
      set({ isLoading: false });
    }
  },

  // ── logout ────────────────────────────────────────────────────────────────

  logout: async () => {
    // CP-N2.3 (achados #5, #7 e #9): ANTES de tudo, para o que roda em nome
    // da conta — a rodada da fila (e o pedido no ar), o Desfazer do Diário e
    // o 2º refetch das missões. Assim nada sai com o token que vai embora (e
    // nenhum 401 dispara um segundo logout).
    runSessionEndHandlers();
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

    // Sessão pendente sem perfil carregado: a conta é a da sessão guardada.
    const loggedOutUserId = get().user?.id ?? readSessionUserId();
    get().setUser(null);

    resetSessionRecovery();
    set({
      accessToken: null,
      isAuthenticated: false,
      isSessionPending: false,
      isNewUser: false,
    });

    // CP-N0.3a: ponto único de limpeza para "Sair", logout forçado (token
    // recusado) e exclusão — sempre depois de tirar a sessão.
    clearAccountDeviceData(loggedOutUserId);
    await clearAccountQueryCache();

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
    // CP-N2.3: mesmo corte do logout() (fila, Desfazer, refetch das missões) —
    // só agora, porque a exclusão que falha mantém a sessão.
    runSessionEndHandlers();

    const deletedUserId = get().user?.id ?? readSessionUserId();
    // CP-C2a: só na exclusão (no logout o progresso fica para retomar).
    if (deletedUserId) clearTutorialLocalState(deletedUserId);
    get().setUser(null);

    resetSessionRecovery();
    set({
      accessToken: null,
      isAuthenticated: false,
      isSessionPending: false,
      isNewUser: false,
    });

    // CP-N0.3a: mesma limpeza do logout().
    clearAccountDeviceData(deletedUserId, { accountDeleted: true });
    await clearAccountQueryCache();

    await logoutPurchasesUser();
    resetAnalyticsUser();
  },

  // ── restoreSession ────────────────────────────────────────────────────────

  restoreSession: async () => {
    set({ isLoading: true, isRestoringSession: true });
    try {
      let storedRefreshToken: string | null;
      try {
        storedRefreshToken = await readRefreshToken();
      } catch (readError) {
        // CP-N0.1a: SecureStore indisponível agora — a sessão pode estar lá.
        markSessionPending(readError, 'restore');
        return;
      }

      if (!storedRefreshToken) {
        // Nenhuma sessão prévia — usuário precisa fazer login. CP-N0.3b: sem
        // sessão, a marca global antiga e a conta da sessão não têm dono
        // (sobra de um logout de versão anterior) — não podem ir para a
        // próxima conta.
        authStorage.delete(LEGACY_ONBOARDING_COMPLETED_KEY);
        authStorage.delete(SESSION_USER_ID_KEY);
        return;
      }

      // Um refresh por vez; recusa do servidor já desloga lá dentro.
      const outcome = await refreshSession('restore');

      if (outcome.status === 'transient') {
        // CP-N0.1a: sem internet / API fora. Continua logado (perfil do
        // cache persistido via useSessionRecovery) e tenta de novo depois.
        set({ isNewUser: hasPendingOnboarding() });
        return;
      }

      if (outcome.status === 'rejected') {
        return;
      }

      get().setUser(null);
      set({ isNewUser: hasPendingOnboarding() });
      // CP-N3.4: decide o onboarding com o perfil do servidor ANTES de sair do
      // splash (isRestoringSession continua true até o finally).
      const restoredUser = await hydrateRestoredSession();
      set({ isNewUser: resolveOnboardingFor(restoredUser) });
    } catch (error) {
      // Erro inesperado (não do refresh): mesmo critério — só desloga se for
      // recusa do servidor; senão a sessão fica pendente.
      if (classifyRefreshFailure(error) === 'rejected') {
        await get().logout();
      } else {
        markSessionPending(error, 'restore');
      }
    } finally {
      set({ isLoading: false, isRestoringSession: false });
    }
  },

  // ── _setAccessToken ───────────────────────────────────────────────────────

  _setAccessToken: (token) => {
    set((state) => ({
      accessToken: token,
      // Token novo encerra a pendência; null não derruba uma sessão pendente.
      isSessionPending: token !== null ? false : state.isSessionPending,
      isAuthenticated: token !== null || state.isSessionPending,
    }));
  },

  // ── _setSession ───────────────────────────────────────────────────────────

  _setSession: async (data, signUpMethod = 'google') => {
    const isNewAccount = data.isNewUser === true;

    await setRefreshToken(data.refreshToken);

    if (isNewAccount) {
      persistOnboardingCompletion(false, data.user.id);
      trackEvent('sign_up', { method: signUpMethod });
    }

    resetSessionRecovery();
    // CP-N3.4 (C2): como no login — decide o onboarding com o perfil que
    // chegou (ou o da resposta do Google/Apple) antes de trocar de ramo.
    set({ accessToken: data.accessToken, isSessionPending: false });

    let hydratedUser = normalizeAuthUser(data.user);
    try {
      hydratedUser = await hydrateAuthenticatedUserAndPayments(data.user);
    } finally {
      get().setUser(hydratedUser);
      set({ isAuthenticated: true, isNewUser: resolveOnboardingFor(hydratedUser, { isNewAccount }) });
    }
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
    persistOnboardingCompletion(true, get().user?.id ?? readSessionUserId());
    set({ isNewUser: false });
    return Promise.resolve();
  },

  markOnboardingSavedOnServer: (updates = {}) => {
    bestEffort(() => persistOnboardingCompletion(true, get().user?.id ?? readSessionUserId()));
    get().updateUserProfile({ ...updates, onboardingStatus: 'completed' });
  },
}));

// CP-N2.3 — cada item novo da fila offline leva a conta que registrou.
setPendingLogOwnerResolver(() => useAuthStore.getState().user?.id);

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

// ─── CP-N0.1a: quando a falha do refresh desloga ─────────────────────────────

export type RefreshFailureKind = 'rejected' | 'transient';

/**
 * Regra única de "o refresh falhou: desloga ou não?".
 *
 * - 'rejected' (desloga): o servidor respondeu e recusou o token — 401/403
 *   (expirado, revogado por logout/troca de senha, conta desativada) — ou
 *   não há refresh token guardado. Outros 4xx (400, 404, 409, 422...) também
 *   contam como recusa: o servidor leu o pedido e disse não; repetir o mesmo
 *   token daria a mesma resposta para sempre e o app ficaria preso numa
 *   sessão que nunca volta.
 * - 'transient' (NÃO desloga): sem resposta (sem internet, DNS, timeout,
 *   cancelamento), 5xx, 429 (limite de requisições — passa sozinho) e falha
 *   ao LER o SecureStore. Também qualquer erro inesperado que não seja
 *   resposta do servidor: deslogar por um bug do app seria pior.
 */
export function classifyRefreshFailure(error: unknown): RefreshFailureKind {
  if (error instanceof MissingRefreshTokenError) return 'rejected';
  if (error instanceof RefreshTokenReadError) return 'transient';
  if (!axios.isAxiosError(error)) return 'transient';
  const status = error.response?.status;
  if (status === undefined) return 'transient';
  if (status === 429 || status >= 500) return 'transient';
  if (status >= 400) return 'rejected';
  return 'transient';
}

/** CP-N0.1: registra no PostHog só as falhas transitórias (a recusa do token é esperada). */
function reportRefreshFailure(error: unknown, operation: string): void {
  if (classifyRefreshFailure(error) !== 'transient') return;
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  // Só nome, mensagem e stack: o erro do axios carrega o config da
  // requisição, cujo corpo é o próprio refresh token.
  const safeError = new Error(error instanceof Error ? error.message : 'Refresh failed');
  safeError.name = error instanceof Error ? error.name : 'RefreshError';
  if (error instanceof Error && error.stack) safeError.stack = error.stack;
  reportAppError(safeError, { area: 'auth', operation, status });
}

// ─── CP-N0.1a: um refresh por vez + nova tentativa com backoff ───────────────

type RefreshSource = 'restore' | 'interceptor' | 'recovery';

export type RefreshOutcome =
  | { status: 'ok'; accessToken: string }
  | { status: 'rejected'; error: unknown }
  | { status: 'transient'; error: unknown };

/** Espera entre tentativas automáticas depois de cada falha transitória seguida. */
export const SESSION_RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000] as const;
/** Volta ao primeiro plano / volta da rede: no mínimo isto desde a última tentativa. */
const SESSION_RETRY_MIN_GAP_MS = SESSION_RETRY_DELAYS_MS[0];

let refreshInFlight: Promise<RefreshOutcome> | null = null;
let sessionExpiredHandler: (() => void) | null = null;
// Sessão restaurada sem rede: perfil, RevenueCat e PostHog ficam para
// depois do primeiro refresh bem-sucedido.
let needsRestoreHydration = false;

const recovery: {
  failures: number;
  lastAttemptAt: number;
  nextAttemptAt: number;
  lastError: unknown;
  timer: ReturnType<typeof setTimeout> | null;
} = { failures: 0, lastAttemptAt: 0, nextAttemptAt: 0, lastError: null, timer: null };

function clearRecoveryTimer(): void {
  if (recovery.timer !== null) {
    clearTimeout(recovery.timer);
    recovery.timer = null;
  }
}

/** Zera o backoff (login, logout, refresh bem-sucedido). Exportado para testes. */
export function resetSessionRecovery(): void {
  clearRecoveryTimer();
  recovery.failures = 0;
  recovery.lastAttemptAt = 0;
  recovery.nextAttemptAt = 0;
  recovery.lastError = null;
  needsRestoreHydration = false;
}

function isOffline(): boolean {
  const { isConnected, isInternetReachable } = useNetworkStore.getState();
  return !isConnected || !isInternetReachable;
}

function scheduleRecoveryTimer(delayMs: number): void {
  clearRecoveryTimer();
  recovery.timer = setTimeout(() => {
    recovery.timer = null;
    retryPendingSession('timer');
  }, delayMs);
}

function recordTransientFailure(error: unknown): void {
  recovery.failures += 1;
  recovery.lastError = error;
  const delay =
    SESSION_RETRY_DELAYS_MS[Math.min(recovery.failures, SESSION_RETRY_DELAYS_MS.length) - 1] ??
    SESSION_RETRY_DELAYS_MS[SESSION_RETRY_DELAYS_MS.length - 1];
  recovery.nextAttemptAt = Date.now() + delay;
  // Sem rede, o timer não adianta: a volta da rede dispara a tentativa.
  if (!isOffline()) scheduleRecoveryTimer(delay);
  else clearRecoveryTimer();
}

/** Sessão continua (isAuthenticated), aguardando um refresh que funcione. */
function markSessionPending(error: unknown, source: RefreshSource): void {
  reportRefreshFailure(error, `refresh-transient:${source}`);
  if (source === 'restore') needsRestoreHydration = true;
  recordTransientFailure(error);
  useAuthStore.setState({ isSessionPending: true, isAuthenticated: true });
}

/**
 * Perfil, RevenueCat e PostHog da sessão restaurada (melhor esforço).
 * Devolve o perfil que chegou (null se não chegou) para a decisão do onboarding.
 */
async function hydrateRestoredSession(): Promise<AuthUser | null> {
  needsRestoreHydration = false;
  let normalizedUser: AuthUser | null = null;
  try {
    normalizedUser = normalizeAuthUser(await fetchCurrentUserProfile());
    useAuthStore.getState().setUser(normalizedUser);
    await identifyPurchasesUser(normalizedUser.id);
    identifyAnalyticsUser(normalizedUser.id);
  } catch {
    // Preserva a sessão restaurada mesmo se o perfil não puder ser hidratado agora.
  }
  return normalizedUser;
}

/**
 * CP-N3.4 — Sessão restaurada SEM rede que volta depois (o app já abriu pelo
 * cache): o perfil chega e só atualiza o cache da marca e a migração
 * preguiçosa. A tela não muda — a decisão foi tomada na abertura —, exceto
 * para SOLTAR quem o cache prendeu no onboarding e o servidor diz que já
 * concluiu (nunca o contrário: ninguém é puxado do app para o onboarding).
 */
async function hydrateLateRestoredSession(): Promise<void> {
  const user = await hydrateRestoredSession();
  if (!user) return;
  const showOnboarding = resolveOnboardingFor(user);
  if (!showOnboarding && useAuthStore.getState().isNewUser && user.onboardingStatus === 'completed') {
    useOnboardingStore.getState().resetOnboarding();
    useAuthStore.setState({ isNewUser: false });
  }
}

async function performRefresh(): Promise<string> {
  const storedRefreshToken = await readRefreshToken();
  if (!storedRefreshToken) throw new MissingRefreshTokenError();
  const tokens = await AuthService.refreshTokens(storedRefreshToken);
  // Persiste o novo refresh token (rotação)
  await setRefreshToken(tokens.refreshToken);
  return tokens.accessToken;
}

async function runRefresh(source: RefreshSource): Promise<RefreshOutcome> {
  recovery.lastAttemptAt = Date.now();
  try {
    const accessToken = await performRefresh();
    const shouldHydrate = needsRestoreHydration;
    resetSessionRecovery();
    useAuthStore.getState()._setAccessToken(accessToken);
    if (shouldHydrate) void hydrateLateRestoredSession();
    return { status: 'ok', accessToken };
  } catch (error) {
    if (classifyRefreshFailure(error) === 'transient') {
      markSessionPending(error, source);
      return { status: 'transient', error };
    }

    // Token recusado pelo servidor: desloga UMA vez, aqui dentro (os 401
    // que esperavam este mesmo refresh só recebem o erro). O accessToken
    // sai ANTES do logout(): com ele, o POST /auth/logout iria com o token
    // vencido, levaria 401 e pediria outro refresh — que esperaria este
    // aqui, para sempre. Não há o que revogar: o servidor já recusou.
    useAuthStore.setState({ accessToken: null, isSessionPending: false });
    try {
      await useAuthStore.getState().logout();
    } catch {
      // logout() é melhor esforço.
    }
    if (source !== 'restore') sessionExpiredHandler?.();
    return { status: 'rejected', error };
  }
}

/**
 * Um único POST /auth/refresh por vez: quem chamar durante um refresh em
 * andamento recebe o mesmo resultado.
 */
export function refreshSession(source: RefreshSource): Promise<RefreshOutcome> {
  if (!refreshInFlight) {
    refreshInFlight = runRefresh(source).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export type SessionRetryTrigger = 'foreground' | 'network' | 'timer';

/**
 * Nova tentativa de uma sessão pendente. Volta ao primeiro plano e volta da
 * rede tentam na hora (respeitando um intervalo mínimo desde a última
 * tentativa); o timer respeita o backoff e não tenta sem rede.
 */
export function retryPendingSession(trigger: SessionRetryTrigger): void {
  if (!useAuthStore.getState().isSessionPending || refreshInFlight) return;
  const now = Date.now();
  if (trigger === 'timer') {
    if (isOffline()) return;
    if (now < recovery.nextAttemptAt) {
      scheduleRecoveryTimer(recovery.nextAttemptAt - now);
      return;
    }
  } else if (now - recovery.lastAttemptAt < SESSION_RETRY_MIN_GAP_MS) {
    return;
  }
  void refreshSession('recovery');
}

function readAuthorizationHeader(config: InternalAxiosRequestConfig): string | undefined {
  const value: unknown = (config.headers as Record<string, unknown> | undefined)?.['Authorization'];
  return typeof value === 'string' ? value : undefined;
}

export function setupAxiosInterceptors(
  onSessionExpired: () => void
): void {
  sessionExpiredHandler = onSessionExpired;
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

      // Outro refresh já trocou o token enquanto esta requisição estava no
      // ar: só refaz com o token atual, sem pedir outro refresh.
      const currentToken = useAuthStore.getState().accessToken;
      if (currentToken && readAuthorizationHeader(originalRequest) !== `Bearer ${currentToken}`) {
        originalRequest.headers['Authorization'] = `Bearer ${currentToken}`;
        return api(originalRequest);
      }

      // Sessão pendente ainda no backoff (sem refresh em andamento): devolve
      // o último erro de rede/servidor, sem martelar /auth/refresh.
      if (
        !refreshInFlight &&
        useAuthStore.getState().isSessionPending &&
        Date.now() < recovery.nextAttemptAt
      ) {
        // O erro original do refresh (pode não ser um Error: só repassa).
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(recovery.lastError ?? error);
      }

      const outcome = await refreshSession('interceptor');

      if (outcome.status === 'ok') {
        // Refaz a requisição original com o novo token
        originalRequest.headers['Authorization'] = `Bearer ${outcome.accessToken}`;
        return api(originalRequest);
      }

      // Transitória: o erro de rede/servidor do refresh (a tela mostra o
      // erro de sempre) e a sessão continua. Recusa: o logout já aconteceu.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject(outcome.status === 'transient' ? outcome.error : error);
    }
  );
}
