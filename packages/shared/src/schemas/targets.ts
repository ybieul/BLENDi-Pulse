// packages/shared/src/schemas/targets.ts
// CP-N3.4 — Contratos das metas (GET/PUT /users/me/targets e o aviso único),
// do consentimento de dados de saúde (POST /users/me/consents/health-data) e
// dos campos novos do perfil (onboarding no servidor). Tudo ADITIVO: campos
// novos de resposta são opcionais (o cache do app e builds antigos seguem
// válidos), e as rotas são novas.

import { z } from 'zod';

import { DAILY_TARGET_SOURCES } from '../calorieCounter';
import { localDateSchema } from '../dates/localDate';
import { DIET_AUTHORS } from '../diet/dietConstants';
import { DIET_TARGET_RANGES } from '../diet/dietConstants';
import { boundedNumber } from './nutrition';
import {
  DIET_TARGETS_BASIS,
  HEALTH_DATA_CONSENT_STATUSES,
  ONBOARDING_STATUSES,
  PLAN_FOLLOWING_ANSWERS,
  TARGET_MODES,
  TARGET_NOTICE_CODES,
  TARGET_WARNING_CODES,
} from '../targets/targetConstants';

const INVALID = 'errors.validation.invalid_option';
const REQUIRED = 'errors.validation.required';

// ─── Avisos ──────────────────────────────────────────────────────────────────

export const targetWarningSchema = z.union([
  z.object({ code: z.literal('belowFloor'), floorKcal: z.number(), requiresConfirmation: z.boolean() }),
  z.object({ code: z.literal('weeklyLossAboveLimit'), maxWeeklyLossPercent: z.number(), applied: z.boolean() }),
  // Código novo do servidor não derruba a resposta num app antigo.
  z.object({ code: z.string() }).passthrough(),
]);
export type TargetWarningResponse = z.infer<typeof targetWarningSchema>;

export const targetWarningCodeSchema = z.enum(TARGET_WARNING_CODES);

const targetValuesSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  hydrationMl: z.number(),
});

const derivedSchema = z.object({
  calories: z.boolean(),
  protein: z.boolean(),
  carbs: z.boolean(),
  fat: z.boolean(),
});

/** Uma meta resolvida (resolveTargetsForDay) como a API devolve. */
export const resolvedTargetsSchema = z.object({
  targets: targetValuesSchema,
  source: z.enum(DAILY_TARGET_SOURCES),
  effectiveMode: z.enum(TARGET_MODES),
  dayTypeId: z.string().nullable(),
  derived: derivedSchema,
  floorKcal: z.number(),
  warnings: z.array(targetWarningSchema),
  blocked: z.boolean(),
});
export type ResolvedTargetsResponse = z.infer<typeof resolvedTargetsSchema>;

// ─── PUT /users/me/targets ───────────────────────────────────────────────────

/** Metas do modo manual: kcal opcional quando P, C e G vêm (kcal calculado). Inteiros, faixas do perfil. */
export const manualTargetsSchema = z
  .object({
    calories: boundedNumber(DIET_TARGET_RANGES.calories.min, DIET_TARGET_RANGES.calories.max)
      .pipe(z.number().int('errors.validation.integer'))
      .optional(),
    protein: boundedNumber(DIET_TARGET_RANGES.protein.min, DIET_TARGET_RANGES.protein.max)
      .pipe(z.number().int('errors.validation.integer'))
      .optional(),
    carbs: boundedNumber(DIET_TARGET_RANGES.carbs.min, DIET_TARGET_RANGES.carbs.max)
      .pipe(z.number().int('errors.validation.integer'))
      .optional(),
    fat: boundedNumber(DIET_TARGET_RANGES.fat.min, DIET_TARGET_RANGES.fat.max)
      .pipe(z.number().int('errors.validation.integer'))
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasMacros = value.protein !== undefined && value.carbs !== undefined && value.fat !== undefined;
    if (value.calories === undefined && !hasMacros) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['calories'], message: REQUIRED });
    }
  });
export type ManualTargetsInput = z.input<typeof manualTargetsSchema>;

export const putTargetsSchema = z
  .object({
    mode: z.enum(TARGET_MODES, { required_error: REQUIRED, message: INVALID }),
    basis: z.enum(DIET_TARGETS_BASIS, { message: INVALID }).optional(),
    manual: manualTargetsSchema.optional(),
    /** A pessoa confirmou manter a meta abaixo do piso (depois do 409). */
    confirmFloor: z.literal(true, { message: INVALID }).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === 'manual' && value.manual === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['manual'], message: REQUIRED });
    }
  });
export type PutTargetsInput = z.input<typeof putTargetsSchema>;
export type PutTargetsData = z.output<typeof putTargetsSchema>;

// ─── GET /users/me/targets (e resposta do PUT) ───────────────────────────────

/** Prévia da dieta num tipo de dia: as duas bases lado a lado. */
export const dietTargetsPreviewSchema = z.object({
  dayTypeId: z.string(),
  name: z.string(),
  /** Totais declarados completados; null sem metas declaradas. */
  declared: targetValuesSchema.omit({ hydrationMl: true }).nullable(),
  /** Soma calculada; null quando incompleta (decisão 6). */
  calculated: targetValuesSchema.omit({ hydrationMl: true }).nullable(),
  /** (calculada − declarada) ÷ declarada em %, arredondado; null sem os dois. */
  differencePercent: z.number().nullable(),
  mealsComplete: z.boolean(),
  /** A base escolhida passa do teto (decisão 7). */
  aboveCap: z.boolean(),
});
export type DietTargetsPreview = z.infer<typeof dietTargetsPreviewSchema>;

export const targetsStateSchema = z.object({
  mode: z.enum(TARGET_MODES),
  basis: z.enum(DIET_TARGETS_BASIS),
  manual: z
    .object({
      calories: z.number().nullable(),
      protein: z.number().nullable(),
      carbs: z.number().nullable(),
      fat: z.number().nullable(),
    })
    .nullable(),
  floorConfirmedFor: z.number().nullable(),
  /** Menor de idade pela data real (para a tela explicar o bloqueio). */
  minor: z.boolean(),
  isPro: z.boolean(),
  /** Consentimento recusado: só o modo app com metas padrão (decisão 8). */
  personalizationAllowed: z.boolean(),
  /** A meta de HOJE (a que ficou gravada) com origem e avisos. */
  today: resolvedTargetsSchema.extend({ localDate: localDateSchema }),
  /** Prévia de cada modo para a tela (o que valeria hoje se escolhido). */
  previews: z.object({
    app: resolvedTargetsSchema,
    manual: resolvedTargetsSchema.nullable(),
    diet: z
      .object({
        author: z.enum(DIET_AUTHORS),
        declared: resolvedTargetsSchema.nullable(),
        calculated: resolvedTargetsSchema.nullable(),
        dayTypes: z.array(dietTargetsPreviewSchema),
        /** Tipo de dia de hoje (Pro); 'all_days' no grátis. */
        todayDayTypeId: z.string(),
      })
      .nullable(),
  }),
  /** Aviso para mostrar uma vez (ex.: dieta desativada → meta calculada). */
  notice: z.enum(TARGET_NOTICE_CODES).nullable(),
});
export type TargetsStateResponse = z.infer<typeof targetsStateSchema>;

export const targetsStateResponseSchema = z.object({ targets: targetsStateSchema });

/** POST /users/me/targets/notice/ack — confirma que o aviso foi visto. */
export const ackTargetNoticeSchema = z.object({ code: z.enum(TARGET_NOTICE_CODES, { message: INVALID }) }).strict();

// ─── Consentimento de dados de saúde ─────────────────────────────────────────

export const healthDataConsentInputSchema = z
  .object({
    status: z.enum(HEALTH_DATA_CONSENT_STATUSES, { required_error: REQUIRED, message: INVALID }),
    version: z.number({ required_error: REQUIRED, invalid_type_error: INVALID }).int(INVALID).min(1, INVALID),
  })
  .strict();
export type HealthDataConsentInput = z.infer<typeof healthDataConsentInputSchema>;

export const healthDataConsentStateSchema = z.object({
  status: z.enum(HEALTH_DATA_CONSENT_STATUSES),
  version: z.number().int(),
  /** Quando a resposta atual foi dada. */
  at: z.string(),
  /** Quando o status mudou pela última vez (histórico mínimo). */
  changedAt: z.string().nullable(),
  /** O status anterior, se houve troca. */
  previousStatus: z.enum(HEALTH_DATA_CONSENT_STATUSES).nullable(),
});
export type HealthDataConsentState = z.infer<typeof healthDataConsentStateSchema>;

export const healthDataConsentResponseSchema = z.object({
  healthDataConsent: healthDataConsentStateSchema,
  /** Campos de corpo/metas limpos agora (recusa), pelos nomes — nunca valores. */
  cleared: z.array(z.string()),
});

// ─── Campos novos do perfil (GET /users/me, PATCH, login) ────────────────────

/** Todos opcionais: builds antigos e o cache guardado continuam válidos. */
export const userProfileTargetsFieldsSchema = z.object({
  targetMode: z.enum(TARGET_MODES).optional(),
  dietTargetsBasis: z.enum(DIET_TARGETS_BASIS).optional(),
  planFollowing: z.enum(PLAN_FOLLOWING_ANSWERS).nullish(),
  onboardingStatus: z.enum(ONBOARDING_STATUSES).optional(),
  onboardingCompletedAt: z.string().nullish(),
  healthDataConsent: healthDataConsentStateSchema.nullish(),
  /** true = mostrar a tela de consentimento (nunca respondido ou versão antiga). */
  healthDataConsentRequired: z.boolean().optional(),
  targetNotice: z.enum(TARGET_NOTICE_CODES).nullish(),
  birthDateIsReal: z.boolean().optional(),
});
export type UserProfileTargetsFields = z.infer<typeof userProfileTargetsFieldsSchema>;
