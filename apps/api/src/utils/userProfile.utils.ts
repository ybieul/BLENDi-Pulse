// apps/api/src/utils/userProfile.utils.ts
// Serializador padrão do usuário para o app — o objeto `user` de
// GET /users/me. Extraído do user.controller.ts no CP-1.1.1d para que
// POST /auth/google/exchange devolva exatamente o mesmo usuário completo,
// sem uma segunda cópia da lista de campos para manter em sincronia.

import { calculateLevel, normalizeUserAllergies, resolveDailyTargets } from '@blendi/shared';
import type { IUser } from '../models/User';
import { serializeUserName } from './userName.utils';
import { getPantryScanStatus } from './pantryScanCycle.utils';
import { getEntitlement } from './entitlement.utils';
import { resolveEffectiveStreak } from './streak.utils';
import { serializeTargetProfileFields } from './targetProfile.utils';

type NotificationPreferencesState = {
  dailyPulse: boolean;
  streakReminder: boolean;
  supplementReminder: boolean;
  hydrationReminder: boolean;
  levelUp: boolean;
};

type DailyPulseTimeState = {
  hour: number;
  minute: number;
};

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesState = {
  dailyPulse: true,
  streakReminder: true,
  supplementReminder: true,
  hydrationReminder: true,
  levelUp: true,
};

const DEFAULT_DAILY_PULSE_TIME: DailyPulseTimeState = {
  hour: 7,
  minute: 0,
};

export function normalizeNotificationPreferences(
  preferences: Partial<NotificationPreferencesState> | null | undefined
) {
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...preferences,
  };
}

export function normalizeDailyPulseTime(
  dailyPulseTime: Partial<DailyPulseTimeState> | null | undefined
) {
  return {
    ...DEFAULT_DAILY_PULSE_TIME,
    ...dailyPulseTime,
  };
}

/** Usuário lido com `.lean()` (sem defaults do schema aplicados). */
export type SerializableUser = IUser & {
  _id: unknown;
  createdAt?: Date;
  updatedAt?: Date;
};

/**
 * Objeto `user` de GET /users/me, com todos os campos. CP-N1.4a: o streak é
 * o efetivo em `now` (zera quando o último dia ativo ficou para trás).
 */
export function serializeUserProfile(user: SerializableUser, now: Date = new Date()) {
  const totalXP = user.totalXP ?? 0;
  const streak = resolveEffectiveStreak(user, now);
  const levelInfo = calculateLevel(totalXP);

  return {
    id: String(user._id),
    // name + firstName/lastName (leitura tolerante) + nameNeedsConfirmation.
    ...serializeUserName(user),
    email: user.email,
    profilePhoto: user.profilePhoto,
    hasProfilePhoto: user.hasProfilePhoto ?? false,
    profilePhotoUpdatedAt: user.profilePhotoUpdatedAt ?? null,
    blendiModel: user.blendiModel,
    // .lean() não aplica defaults do schema — contas anteriores a estes
    // campos não os têm gravados, por isso o fallback explícito.
    blendiOwnership: user.blendiOwnership ?? 'blendi',
    otherBlenderModel: user.otherBlenderModel ?? null,
    dietaryPreferences: user.dietaryPreferences ?? [],
    // CP-B6: conta antiga sem o campo = sem alergia.
    allergies: normalizeUserAllergies(user.allergies),
    allergyInviteDismissed: Boolean(user.allergyInviteDismissedAt),
    goal: user.goal,
    weightGoal: user.weightGoal,
    weight: user.weight,
    height: user.height,
    targetWeight: user.targetWeight,
    activityLevel: user.activityLevel,
    birthDate: user.birthDate,
    biologicalSex: user.biologicalSex,
    hasRealBodyProfile: user.hasRealBodyProfile ?? false,
    preferredLanguage: user.locale,
    unitSystem: user.unitSystem,
    timezone: user.timezone,
    pushToken: user.pushToken ?? null,
    notificationPreferences: normalizeNotificationPreferences(user.notificationPreferences),
    dailyPulseTime: normalizeDailyPulseTime(user.dailyPulseTime),
    dailyProteinTarget: user.dailyProteinTarget,
    dailyCarbTarget: resolveDailyTargets(user).carbs,
    dailyCalorieTarget: user.dailyCalorieTarget,
    dailyFatTarget: resolveDailyTargets(user).fat,
    dailyHydrationTarget: resolveDailyTargets(user).hydrationMl,
    isPro: getEntitlement(user).isPro,
    subscriptionId: user.subscriptionId ?? null,
    subscriptionPlan: user.subscriptionPlan ?? null,
    subscriptionExpiresAt: user.subscriptionExpiresAt ?? null,
    subscriptionCancelRequestedAt: user.subscriptionCancelRequestedAt ?? null,
    revenueCatCustomerId: user.revenueCatCustomerId ?? null,
    // CP-D2: saldo do Pantry no ciclo (grátis; Pro = null), só leitura. A
    // Home e a aba do Pantry mostram antes da primeira leitura da sessão.
    pantryScans: getPantryScanStatus(user),
    createdAt: user.createdAt,
    currentStreak: streak,
    streakDays: streak,
    longestStreak: user.longestStreak ?? 0,
    blendCount: user.blendCount,
    totalXP,
    lastLevelUp: user.lastLevelUp ?? null,
    currentLevel: levelInfo.level,
    levelProgress: levelInfo.progress,
    totalBlends: user.blendCount,
    lastCleanedAt: user.lastCleanedAt ?? null,
    // CP-N3.4 — modo de meta, onboarding no servidor, consentimento e aviso único.
    ...serializeTargetProfileFields(user),
  };
}
