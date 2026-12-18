// packages/shared/src/schemas/userProfile.ts
// CP-N2.2 — Resposta de GET /users/me (objeto `data.user`), usada pelo teste
// de contrato da API e pela conferência do cache guardado no aparelho.
//
// Tolerante de propósito, porque o perfil em cache sustenta a abertura do
// app sem internet (useSessionRecovery): campo que uma conta antiga pode não
// ter é opcional, campo que a API devolve vazio aceita null e campo extra é
// ignorado. Obrigatório é só o que as telas leem sem conferir.
//
// ⚠️ `blendiModel` é lista fechada. Quando entrar um modelo novo (Burst),
// subir CACHE_SCHEMA_VERSION no app: uma versão antiga do app descarta o
// perfil guardado com um modelo que ela não conhece e busca de novo.

import { z } from 'zod';

import { BLENDI_MODELS } from '../blenderLimits';

import {
  BLENDI_OWNERSHIP_VALUES,
  USER_GOAL_VALUES,
  WEIGHT_GOAL_VALUES,
  dailyPulseTimeSchema,
  notificationPreferencesSchema,
} from './user';
import { userProfileTargetsFieldsSchema } from './targets';

export const userProfileSchema = z.object({
  id: z.string().min(1),
  email: z.string(),
  name: z.string(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  nameNeedsConfirmation: z.boolean().optional(),
  profilePhoto: z.string().nullish(),
  hasProfilePhoto: z.boolean().optional(),
  profilePhotoUpdatedAt: z.string().nullish(),

  blendiModel: z.enum(BLENDI_MODELS),
  blendiOwnership: z.enum(BLENDI_OWNERSHIP_VALUES),
  otherBlenderModel: z.string().nullable(),
  // Códigos como texto: um código novo do servidor não derruba o perfil.
  dietaryPreferences: z.array(z.string()),
  allergies: z.object({ common: z.array(z.string()), custom: z.array(z.string()) }).optional(),
  allergyInviteDismissed: z.boolean().optional(),

  goal: z.enum(USER_GOAL_VALUES),
  weightGoal: z.enum(WEIGHT_GOAL_VALUES).nullish(),
  weight: z.number().nullish(),
  height: z.number().nullish(),
  targetWeight: z.number().nullish(),
  activityLevel: z.string().nullish(),
  birthDate: z.string().nullish(),
  biologicalSex: z.string().nullish(),
  hasRealBodyProfile: z.boolean().optional(),

  preferredLanguage: z.enum(['en', 'pt-BR']),
  unitSystem: z.enum(['metric', 'imperial']),
  timezone: z.string().min(1),
  pushToken: z.string().nullish(),
  notificationPreferences: notificationPreferencesSchema,
  dailyPulseTime: dailyPulseTimeSchema,

  dailyProteinTarget: z.number(),
  dailyCarbTarget: z.number(),
  dailyCalorieTarget: z.number(),
  dailyFatTarget: z.number(),
  dailyHydrationTarget: z.number(),

  isPro: z.boolean(),
  subscriptionId: z.string().nullish(),
  subscriptionPlan: z.enum(['monthly', 'annual']).nullish(),
  subscriptionExpiresAt: z.string().nullish(),
  subscriptionCancelRequestedAt: z.string().nullish(),
  revenueCatCustomerId: z.string().nullish(),
  pantryScans: z
    .object({ scansUsed: z.number(), scansLimit: z.number(), resetDate: z.string() })
    .nullish(),

  createdAt: z.string().optional(),
  currentStreak: z.number(),
  streakDays: z.number(),
  longestStreak: z.number(),
  // Conta antiga lida sem os padrões do banco pode não ter o contador.
  blendCount: z.number().optional(),
  totalBlends: z.number().optional(),
  totalXP: z.number(),
  lastLevelUp: z.object({ level: z.number(), awardedAt: z.string() }).nullish(),
  currentLevel: z.number(),
  levelProgress: z.number(),
  lastCleanedAt: z.string().nullish(),
})
  // CP-N3.4 — modo de meta, onboarding no servidor e consentimento (opcionais).
  .merge(userProfileTargetsFieldsSchema);
export type UserProfile = z.infer<typeof userProfileSchema>;

/** `data` de GET /users/me. */
export const userProfileResponseSchema = z.object({ user: userProfileSchema });
export type UserProfileResponseData = z.infer<typeof userProfileResponseSchema>;
