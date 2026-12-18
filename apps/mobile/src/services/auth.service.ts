// apps/mobile/src/services/auth.service.ts
// Cliente HTTP para os endpoints de autenticação da API BLENDi Pulse.
//
// Este serviço é STATELESS — não sabe nada sobre tokens ou sessão.
// O gerenciamento de estado é responsabilidade exclusiva de auth.store.ts.
//
// Tipagem de entrada: schemas compartilhados de @blendi/shared.
// Tipagem de saída: interfaces locais alinhadas ao contrato da API.

import type {
  AppleSignInInput,
  BlendiOwnership,
  HealthDataConsentState,
  OnboardingStatus,
  PlanFollowingAnswer,
  DietaryPreference,
  ForgotPasswordInput,
  BlendiModel,
  GoogleExchangeInput,
  RegisterInput,
  LoginInput,
  PreferredLanguage,
  UserAllergies,
  UserGoal,
  ResetPasswordInput,
  VerifyOtpInput,
} from '@blendi/shared';
import { normalizeUserAllergies } from '@blendi/shared';
import { api } from '../config/api';

// ─── Tipos de resposta da API ─────────────────────────────────────────────────
// Espelham a estrutura retornada pelos controllers (apps/api/src/controllers/auth.controller.ts)

/**
 * CP-D2 — Saldo do Pantry Scanner no ciclo (plano grátis), como GET /users/me
 * devolve (null no Pro). Ler sempre por usePantryScanStatus, que junta com o
 * resultado da última leitura da sessão.
 */
export interface PantryScanStatus {
  scansUsed: number;
  scansLimit: number;
  resetDate?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  /** Nome completo ("firstName lastName"), montado pelo backend. */
  name: string;
  /**
   * Nome e sobrenome. Opcionais: usuário salvo antes destes campos (ou uma
   * resposta antiga) não os tem — ler sempre por resolvePersonNameParts /
   * getDisplayFirstName (@blendi/shared), que derivam do `name`.
   */
  firstName?: string;
  lastName?: string;
  /** true = o nome é só o começo do e-mail (Apple/Google sem nome real). */
  nameNeedsConfirmation?: boolean;
  profilePhoto?: string;
  hasProfilePhoto?: boolean;
  profilePhotoUpdatedAt?: string | null;
  lastCleanedAt?: string | null;
  pushToken?: string | null;
  blendiModel: BlendiModel;
  /**
   * Opcionais: um usuário salvo localmente antes destes campos existirem não
   * os tem até a próxima hidratação via GET /users/me. Ausente = 'blendi' / [].
   */
  blendiOwnership?: BlendiOwnership;
  otherBlenderModel?: string | null;
  dietaryPreferences?: DietaryPreference[];
  /**
   * CP-B6: alergias (dado de saúde — nunca em log nem analytics). Opcional:
   * usuário salvo antes do CP-B6 não tem até o próximo GET /users/me.
   * Ausente = sem alergia.
   */
  allergies?: UserAllergies;
  /** CP-B6: o convite único "Isso é alergia?" já foi fechado. */
  allergyInviteDismissed?: boolean;
  goal: UserGoal;
  locale: 'en' | 'pt-BR';
  unitSystem: 'metric' | 'imperial';
  /** Timezone IANA do usuário (ex: 'America/Sao_Paulo'). Sincronizado com o dispositivo. */
  timezone: string;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
  dailyCarbTarget: number;
  dailyFatTarget?: number;
  dailyHydrationTarget?: number;
  isPro?: boolean;
  subscriptionId?: string | null;
  subscriptionPlan?: 'monthly' | 'annual' | null;
  subscriptionExpiresAt?: string | null;
  subscriptionCancelRequestedAt?: string | null;
  revenueCatCustomerId?: string | null;
  /** CP-D2: opcional — usuário salvo antes do campo não tem até o próximo GET /users/me. */
  pantryScans?: PantryScanStatus | null;
  longestStreak: number;
  totalXP?: number;
  createdAt: string;
  updatedAt?: string;
  notificationPreferences?: {
    dailyPulse: boolean;
    streakReminder: boolean;
    supplementReminder: boolean;
    hydrationReminder: boolean;
    levelUp: boolean;
  };
  dailyPulseTime?: {
    hour: number;
    minute: number;
  };
  /**
   * CP-N3.4 (decisão 10, C2) — onboarding decidido pelo servidor: completed,
   * pending (conta nova que ainda não concluiu) ou unknown (conta antiga, sem
   * o campo — vale a marca do aparelho). Ausente = API anterior ou resposta
   * que não chegou: segue o cache do aparelho (auth.store).
   */
  onboardingStatus?: OnboardingStatus;
  onboardingCompletedAt?: string | null;
  /** CP-N3.4 — "Você segue um plano alimentar?" (nunca vai para analytics além do valor). */
  planFollowing?: PlanFollowingAnswer | null;
  /** CP-N3.4 (decisão 8) — resposta ao consentimento de dados de saúde. */
  healthDataConsent?: HealthDataConsentState | null;
  /** true = pedir o consentimento (nunca respondido ou versão antiga). */
  healthDataConsentRequired?: boolean;
}

/**
 * Usuário completo como GET /users/me (e POST /auth/google/exchange) o
 * devolvem — `preferredLanguage` em vez de `locale`. Convertido para
 * AuthUser por mapCurrentUserProfile.
 */
export type CurrentUserProfile = {
  id: string;
  email: string;
  name: string;
  firstName?: string;
  lastName?: string;
  nameNeedsConfirmation?: boolean;
  profilePhoto?: string;
  hasProfilePhoto?: boolean;
  profilePhotoUpdatedAt?: string | null;
  lastCleanedAt?: string | null;
  pushToken?: string | null;
  blendiModel: AuthUser['blendiModel'];
  blendiOwnership: NonNullable<AuthUser['blendiOwnership']>;
  otherBlenderModel: string | null;
  dietaryPreferences: NonNullable<AuthUser['dietaryPreferences']>;
  allergies?: UserAllergies;
  allergyInviteDismissed?: boolean;
  goal: AuthUser['goal'];
  preferredLanguage: AuthUser['locale'];
  unitSystem: AuthUser['unitSystem'];
  timezone: string;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
  dailyCarbTarget: number;
  dailyFatTarget?: number;
  dailyHydrationTarget?: number;
  isPro: boolean;
  subscriptionId?: string | null;
  subscriptionPlan?: 'monthly' | 'annual' | null;
  subscriptionExpiresAt?: string | null;
  subscriptionCancelRequestedAt?: string | null;
  revenueCatCustomerId?: string | null;
  /** CP-D2: ausente em API anterior ao campo. */
  pantryScans?: PantryScanStatus | null;
  longestStreak: number;
  totalXP: number;
  createdAt: string;
  updatedAt?: string;
  notificationPreferences?: {
    dailyPulse: boolean;
    streakReminder: boolean;
    supplementReminder: boolean;
    hydrationReminder: boolean;
    levelUp: boolean;
  };
  dailyPulseTime?: {
    hour: number;
    minute: number;
  };
  /** CP-N3.4 — campos opcionais (API anterior não os manda). */
  onboardingStatus?: OnboardingStatus;
  onboardingCompletedAt?: string | null;
  planFollowing?: PlanFollowingAnswer | null;
  healthDataConsent?: HealthDataConsentState | null;
  healthDataConsentRequired?: boolean;
};

export interface CurrentUserProfileResponse {
  success: true;
  data: {
    user: CurrentUserProfile;
  };
}

/** Converte o usuário do GET /users/me no AuthUser usado pelo store. */
export function mapCurrentUserProfile(user: CurrentUserProfile): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    nameNeedsConfirmation: user.nameNeedsConfirmation ?? false,
    profilePhoto: user.profilePhoto,
    hasProfilePhoto: user.hasProfilePhoto ?? false,
    profilePhotoUpdatedAt: user.profilePhotoUpdatedAt ?? null,
    lastCleanedAt: user.lastCleanedAt ?? null,
    pushToken: user.pushToken ?? null,
    blendiModel: user.blendiModel,
    blendiOwnership: user.blendiOwnership,
    otherBlenderModel: user.otherBlenderModel,
    dietaryPreferences: user.dietaryPreferences,
    allergies: normalizeUserAllergies(user.allergies),
    allergyInviteDismissed: user.allergyInviteDismissed ?? false,
    goal: user.goal,
    locale: user.preferredLanguage,
    unitSystem: user.unitSystem,
    timezone: user.timezone,
    dailyProteinTarget: user.dailyProteinTarget,
    dailyCalorieTarget: user.dailyCalorieTarget,
    dailyCarbTarget: user.dailyCarbTarget,
    dailyFatTarget: user.dailyFatTarget,
    dailyHydrationTarget: user.dailyHydrationTarget,
    isPro: user.isPro,
    subscriptionId: user.subscriptionId ?? null,
    subscriptionPlan: user.subscriptionPlan ?? null,
    subscriptionExpiresAt: user.subscriptionExpiresAt ?? null,
    subscriptionCancelRequestedAt: user.subscriptionCancelRequestedAt ?? null,
    revenueCatCustomerId: user.revenueCatCustomerId ?? null,
    pantryScans: user.pantryScans ?? null,
    longestStreak: user.longestStreak,
    totalXP: user.totalXP ?? 0,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    notificationPreferences: user.notificationPreferences,
    dailyPulseTime: user.dailyPulseTime,
    // CP-N3.4 (C8): antes a lista fixa descartava campo novo do servidor.
    // Ausente continua ausente (não vira 'unknown' nem false por engano).
    ...(user.onboardingStatus !== undefined && { onboardingStatus: user.onboardingStatus }),
    ...(user.onboardingCompletedAt !== undefined && { onboardingCompletedAt: user.onboardingCompletedAt }),
    ...(user.planFollowing !== undefined && { planFollowing: user.planFollowing }),
    ...(user.healthDataConsent !== undefined && { healthDataConsent: user.healthDataConsent }),
    ...(user.healthDataConsentRequired !== undefined && {
      healthDataConsentRequired: user.healthDataConsentRequired,
    }),
  };
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse {
  success: true;
  data: {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
  };
}

export interface AppleSignInResponse {
  success: true;
  data: {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
    isNewUser: boolean;
  };
}

export interface RefreshResponse {
  success: true;
  data: AuthTokens;
}

export interface ForgotPasswordResponse {
  success: true;
  data: {
    message: string;
  };
}

export interface VerifyOtpResponse {
  success: true;
  data: {
    resetToken: string;
  };
}

export interface ResetPasswordResponse {
  success: true;
  data: {
    message: string;
  };
}

// ─── Funções do serviço ───────────────────────────────────────────────────────

/**
 * Registra um novo usuário.
 * POST /auth/register → 201 { user, accessToken, refreshToken }
 *
 * O timezone é capturado automaticamente via Intl e injetado no body,
 * garantindo que o servidor armazene o fuso correto desde o primeiro registro —
 * independente do que o formulário de cadastro tenha passado no input.
 */
export async function register(input: RegisterInput): Promise<AuthResponse['data']> {
  const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const response = await api.post<AuthResponse>('/auth/register', {
    ...input,
    timezone: deviceTimezone,
  });
  return response.data.data;
}

/**
 * Autentica um usuário existente.
 * POST /auth/login → 200 { user, accessToken, refreshToken }
 */
export async function login(input: LoginInput): Promise<AuthResponse['data']> {
  const response = await api.post<AuthResponse>('/auth/login', input);
  return response.data.data;
}

/**
 * Troca um refresh token por um novo par de tokens (Refresh Token Rotation).
 * POST /auth/refresh → 200 { accessToken, refreshToken }
 *
 * Chamada diretamente pelo interceptor do Axios no auth.store.ts — não chame
 * esta função em componentes ou outros stores.
 */
export async function refreshTokens(refreshToken: string): Promise<AuthTokens> {
  const response = await api.post<RefreshResponse>('/auth/refresh', { refreshToken });
  return response.data.data;
}

/**
 * Revoga a sessão atual no servidor (incrementa `tokenVersion`, invalidando
 * todos os refresh tokens já emitidos para o usuário).
 * POST /auth/logout → 200 { message }
 *
 * Chamada pelo auth.store.ts antes de limpar o refresh token local — melhor
 * esforço, o caller decide como lidar com falha (ex: sem rede).
 */
export async function logout(): Promise<void> {
  await api.post('/auth/logout');
}

/**
 * Exclui permanentemente a conta autenticada e todos os dados relacionados.
 * DELETE /users/me → 200 { message }
 *
 * Diferente de logout(): não é melhor esforço. Se a chamada falhar, o caller
 * (auth.store.ts) NÃO pode limpar a sessão local — uma exclusão que falhou
 * nunca pode deixar o app fingindo que a conta sumiu enquanto ela ainda
 * existe no servidor.
 */
export async function deleteAccount(): Promise<void> {
  await api.delete('/users/me');
}

/**
 * Inicia o fluxo de recuperação de senha.
 * POST /auth/forgot-password → 200 { message }
 *
 * O backend sempre retorna sucesso para evitar enumeração de emails.
 */
export async function forgotPassword(input: ForgotPasswordInput): Promise<void> {
  await api.post<ForgotPasswordResponse>('/auth/forgot-password', input);
}

/**
 * Valida o OTP de 6 dígitos e retorna o resetToken para a próxima etapa.
 * POST /auth/verify-otp → 200 { resetToken }
 */
export async function verifyOtp(input: VerifyOtpInput): Promise<string> {
  const response = await api.post<VerifyOtpResponse>('/auth/verify-otp', input);
  return response.data.data.resetToken;
}

/**
 * Redefine a senha usando o resetToken emitido após a verificação do OTP.
 * PATCH /auth/reset-password → 200 { message }
 */
export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  await api.patch<ResetPasswordResponse>('/auth/reset-password', input);
}

// ─── Google OAuth ─────────────────────────────────────────────────────────────

/**
 * Obtém a URL de autorização do Google via backend.
 * GET /auth/google/url?codeChallenge=... → 200 { url: string }
 *
 * `codeChallenge` é o SHA-256 (base64url) do verificador que o hook guarda
 * em memória. A URL inclui o state JWT (CSRF + desafio) gerado pelo backend.
 * O app abre essa URL no browser via expo-web-browser.
 *
 * `preferredLanguage`: idioma do aparelho (o mesmo do cadastro por e-mail).
 * O backend o guarda no state e só usa se o login CRIAR a conta.
 */
export async function getGoogleAuthUrl(
  codeChallenge: string,
  preferredLanguage: PreferredLanguage,
): Promise<string> {
  const response = await api.get<{ success: true; data: { url: string } }>('/auth/google/url', {
    params: { codeChallenge, preferredLanguage },
  });
  return response.data.data.url;
}

interface GoogleExchangeResponse {
  success: true;
  data: {
    user: CurrentUserProfile;
    accessToken: string;
    refreshToken: string;
    isNewUser: boolean;
  };
}

/**
 * Troca o código de uso único do deep link + o verificador pela sessão.
 * POST /auth/google/exchange → 200 { user, accessToken, refreshToken, isNewUser }
 *
 * O usuário vem no formato do GET /users/me e é convertido para AuthUser.
 * Qualquer falha (código usado, expirado, verificador errado) volta como
 * erro genérico 401 do backend.
 */
export async function exchangeGoogleCode(
  input: GoogleExchangeInput
): Promise<AppleSignInResponse['data']> {
  const response = await api.post<GoogleExchangeResponse>('/auth/google/exchange', input);
  const { user, accessToken, refreshToken, isNewUser } = response.data.data;
  return { user: mapCurrentUserProfile(user), accessToken, refreshToken, isNewUser };
}

// ─── Apple Sign In ────────────────────────────────────────────────────────────

/**
 * Autentica (ou cria conta) via Sign in with Apple.
 * POST /auth/apple → 200/201 { user, accessToken, refreshToken, isNewUser }
 *
 * Fluxo nativo (expo-apple-authentication): o identityToken e o
 * authorizationCode já vêm prontos do SDK, sem browser/redirect.
 */
export async function signInWithApple(
  input: AppleSignInInput
): Promise<AppleSignInResponse['data']> {
  const response = await api.post<AppleSignInResponse>('/auth/apple', input);
  return response.data.data;
}
