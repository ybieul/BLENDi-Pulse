// CP-R2 (decisão 3) — Tipos e funções puras do Perfil, tirados do MeScreen sem
// mudança de comportamento: a leitura do GET /users/me, as metas devolvidas
// pelo PATCH, o horário do Daily Pulse e as chaves de texto de objetivo e
// idioma.
import type { BlendiModel, BlendiOwnership, DietaryPreference, UserAllergies, UserGoal } from '@blendi/shared';

import { api } from '../../config/api';
import type { TranslationKey } from '../../locales/i18n';

export interface UserProfileData {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  nameNeedsConfirmation?: boolean;
  email: string;
  blendiModel: BlendiModel;
  blendiOwnership?: BlendiOwnership;
  otherBlenderModel?: string | null;
  dietaryPreferences?: DietaryPreference[];
  /** CP-B6 */
  allergies?: UserAllergies;
  allergyInviteDismissed?: boolean;
  goal: UserGoal;
  preferredLanguage: string;
  timezone: string;
  unitSystem: 'metric' | 'imperial';
  dailyProteinTarget: number;
  dailyCarbTarget: number;
  dailyCalorieTarget: number;
  dailyFatTarget?: number;
  dailyHydrationTarget: number;
  profilePhoto?: string;
  hasProfilePhoto?: boolean;
  profilePhotoUpdatedAt?: string | null;
  currentStreak: number;
  longestStreak: number;
  blendCount: number;
  totalXP: number;
  isPro: boolean;
  createdAt: string;
  hasRealBodyProfile?: boolean;
}

export interface UserProfileResponse {
  success: true;
  data: {
    user: UserProfileData;
  };
}

export async function fetchUserProfile(): Promise<UserProfileResponse> {
  const response = await api.get<UserProfileResponse>('/users/me');
  return response.data;
}

/** Só as metas da resposta do PATCH /users/me (usadas ao trocar de objetivo). */
export interface GoalPatchResponse {
  data?: {
    user?: ReturnedTargets;
  };
}

const RETURNED_TARGET_FIELDS = ['dailyProteinTarget', 'dailyCalorieTarget', 'dailyCarbTarget', 'dailyFatTarget'] as const;

export type ReturnedTargets = Partial<Pick<UserProfileData, (typeof RETURNED_TARGET_FIELDS)[number]>>;

export function pickReturnedTargets(user: ReturnedTargets | undefined): ReturnedTargets {
  const targets: ReturnedTargets = {};
  for (const field of RETURNED_TARGET_FIELDS) {
    const value = user?.[field];
    if (typeof value === 'number' && Number.isFinite(value)) {
      targets[field] = value;
    }
  }
  return targets;
}

const NOON = 12;

export function formatDailyPulseTime(hour: number, minute: number, unitSystem: 'metric' | 'imperial'): string {
  const mm = String(minute).padStart(2, '0');
  if (unitSystem === 'metric') {
    return `${String(hour).padStart(2, '0')}:${mm}`;
  }
  const period = hour < NOON ? 'AM' : 'PM';
  const h12 = hour % NOON === 0 ? NOON : hour % NOON;
  return `${h12}:${mm} ${period}`;
}

export function getGoalKey(goal: UserGoal): TranslationKey {
  const keys: Record<UserGoal, TranslationKey> = {
    Muscle: 'onboarding.goalMuscle',
    Wellness: 'onboarding.goalWellness',
    Energy: 'onboarding.goalEnergy',
    Recovery: 'onboarding.goalRecovery',
    WeightLoss: 'onboarding.goalWeightLoss',
  };
  return keys[goal];
}

export function getLanguageKey(language: string): TranslationKey {
  return language === 'pt-BR' ? 'profile.language.pt_BR' : 'profile.language.en';
}

export function getLocalDateKey(value: Date | string, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(value));
}
