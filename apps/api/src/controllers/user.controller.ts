import type { NextFunction, Request, Response } from 'express';
import { ZodError, z } from 'zod';
import {
  calculateMacrosSchema,
  dailyPulseTimeSchema,
  normalizeUserAllergies,
  notificationPreferencesSchema,
  resolveDailyTargets,
  updateUserSchema,
  isWeightGoalAllowedForGoal,
  WEIGHT_LOSS_GOAL,
  WEIGHT_LOSS_REQUIRED_WEIGHT_GOAL,
  PLAN_FOLLOWING_ANSWERS,
  TARGETS_ERROR_CODES,
  isMinor,
  isRealBirthDate,
} from '@blendi/shared';
import { UserModel } from '../models/User';
import { UserPhotoModel } from '../models/UserPhoto';
import { BlendLogModel } from '../models/BlendLog';
import { ConversationModel } from '../models/Conversation';
import { FavoriteModel } from '../models/Favorite';
import { HydrationLogModel } from '../models/HydrationLog';
import { NotificationLogModel } from '../models/NotificationLog';
import { ShoppingListModel } from '../models/ShoppingList';
import { SupplementLogModel } from '../models/SupplementLog';
import { WeeklyReportModel } from '../models/WeeklyReport';
import { XPLogModel } from '../models/XPLog';
import { DailyMissionModel } from '../models/DailyMission';
import { GoogleAuthCodeModel } from '../models/GoogleAuthCode';
import { LockedPreviewModel } from '../models/LockedPreview';
import { OtpModel } from '../models/Otp';
import { PantryReadModel } from '../models/PantryRead';
import { TutorialProgressModel } from '../models/TutorialProgress';
import { AiUsageModel } from '../models/AiUsage';
import { UsageCounterModel } from '../models/UsageCounter';
import { FoodLogModel } from '../models/FoodLog';
import { DailyTargetModel } from '../models/DailyTarget';
import { ActivityDayModel } from '../models/ActivityDay';
import { UserFoodModel } from '../models/UserFood';
import { SavedMealModel } from '../models/SavedMeal';
import { DietPlanModel } from '../models/DietPlan';
import { recordTargetChangeSafely, touchesDailyTargets } from '../services/dailyTarget.service';
import { onTodayChangedSafely } from '../services/dayEffects.service';
import { invalidateUserCache } from '../services/cache.service';
import { revokeAppleRefreshToken } from '../services/apple.service';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import {
  calculateMacroTargets,
  calculateWeightTargetEta,
  evaluateManualMacroEditWarnings,
  type MacroEditWarning,
} from '../utils/macroCalculation.utils';
import { resolveBlenderOwnershipUpdates } from '../utils/blenderOwnership.utils';
import { buildNameUpdate, serializeUserName } from '../utils/userName.utils';
import {
  WEIGHT_LOSS_REQUIRES_LOSE_ERROR_CODE,
  WEIGHT_LOSS_REQUIRES_LOSE_MESSAGE,
  resolveWeightLossGoalCoherence,
} from '../utils/weightLossGoal.utils';
import {
  normalizeDailyPulseTime,
  normalizeNotificationPreferences,
  serializeUserProfile,
} from '../utils/userProfile.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { serializeTargetProfileFields } from '../utils/targetProfile.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';

import { getEntitlement } from '../utils/entitlement.utils';
const MAX_PROFILE_PHOTO_BASE64_LENGTH = 530_000;

const POUNDS_PER_KILOGRAM = 2.205;
const CENTIMETERS_PER_INCH = 2.54;
const NOTIFICATION_PREFERENCE_KEYS = [
  'dailyPulse',
  'streakReminder',
  'supplementReminder',
  'hydrationReminder',
  'levelUp',
] as const;
const expoPushTokenPattern = /^ExponentPushToken\[[^\]]+\]$/;
const nativePushTokenPattern = /^\S{20,}$/;
const pushTokenSchema = z.object({
  pushToken: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.required',
    })
    .trim()
    .min(1, 'errors.validation.required')
    .refine(
      token =>
        token.startsWith('ExponentPushToken[')
          ? expoPushTokenPattern.test(token)
          : nativePushTokenPattern.test(token),
      'errors.validation.invalid_option'
    ),
});
const profilePhotoBodySchema = z.object({
  imageBase64: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.required',
    })
    .trim()
    .min(1, 'errors.validation.required'),
  fileType: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.required',
    })
    .trim()
    .transform(value => value.toLowerCase())
    .pipe(z.enum(['jpeg', 'png'])),
});

type ProfilePhotoFileType = z.infer<typeof profilePhotoBodySchema>['fileType'];

/**
 * CP-N3.4 (decisão 10) — campos do PATCH /users/me que o updateUserSchema do
 * shared não conhece (ele descarta chave desconhecida): lidos À PARTE do
 * mesmo corpo, para o app novo e sem mexer no contrato dos builds antigos.
 * • completingOnboarding: true → grava onboardingCompletedAt (idempotente);
 * • planFollowing: "Você segue um plano alimentar?".
 */
const onboardingPatchSchema = z.object({
  completingOnboarding: z.literal(true, { message: 'errors.validation.invalid_option' }).optional(),
  planFollowing: z.enum(PLAN_FOLLOWING_ANSWERS, { message: 'errors.validation.invalid_option' }).nullable().optional(),
});

/**
 * CP-N3.4 (decisão 8) — enquanto o consentimento de dados de saúde estiver
 * RECUSADO, o PATCH ignora (não recusa: builds antigos precisam concluir o
 * onboarding, C6) estes campos de corpo e de meta e não recalcula nada.
 * dailyHydrationTarget fica editável: a recusa não mexe na água.
 */
const CONSENT_DECLINED_IGNORED_FIELDS = [
  'weight',
  'height',
  'targetWeight',
  'activityLevel',
  'birthDate',
  'biologicalSex',
  'weightGoal',
  'dailyCalorieTarget',
  'dailyProteinTarget',
  'dailyCarbTarget',
  'dailyFatTarget',
] as const;

function sendMinorDeficitBlocked(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: TARGETS_ERROR_CODES.minorDeficitBlocked,
    message: 'A weight-loss target is not available for users under 18.',
  });
}

const JPEG_MAGIC_BYTES = [0xff, 0xd8, 0xff];
const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47];

/**
 * Confirma que os bytes reais do arquivo — não apenas o `fileType`
 * declarado pelo cliente — correspondem à assinatura de um JPEG ou PNG
 * válido. Antes desta checagem, `fileType` era um rótulo puramente
 * confiado: um SVG com `<script>` embutido, por exemplo, era aceito e
 * servido de volta rotulado como `image/png` sem nenhuma rejeição
 * (achado M8 do diagnóstico de segurança, confirmado com um payload real).
 *
 * 16 caracteres base64 (múltiplo de 4 — decodifica sem padding parcial)
 * cobrem os 12 primeiros bytes do arquivo, suficiente para as duas
 * assinaturas verificadas aqui.
 */
function hasValidImageMagicBytes(imageBase64: string, fileType: ProfilePhotoFileType): boolean {
  const headerBytes = Buffer.from(imageBase64.slice(0, 16), 'base64');
  const signature = fileType === 'jpeg' ? JPEG_MAGIC_BYTES : PNG_MAGIC_BYTES;

  return signature.every((byte, index) => headerBytes[index] === byte);
}
type UserPhotoProfileResponse = {
  _id: unknown;
  email: string;
  name: string;
  profilePhoto?: string | null;
  hasProfilePhoto?: boolean | null;
  profilePhotoUpdatedAt?: Date | null;
  updatedAt?: Date | null;
};

function formatZodErrors(err: ZodError) {
  return err.issues.map(issue => ({
    field: issue.path.join('.') || 'root',
    message: issue.message,
    ...(issue.code === 'too_small' && { minimum: (issue as { minimum?: number }).minimum }),
    ...(issue.code === 'too_big' && { maximum: (issue as { maximum?: number }).maximum }),
  }));
}

function sendValidationError(res: Response, err: ZodError): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    errors: formatZodErrors(err),
  });
}

function sendWeightLossRequiresLose(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: WEIGHT_LOSS_REQUIRES_LOSE_ERROR_CODE,
    message: WEIGHT_LOSS_REQUIRES_LOSE_MESSAGE,
  });
}

function sendUnauthorized(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 401,
    code: 'auth/unauthorized',
    message: 'Unauthorized.',
  });
}

function getProfilePhotoMimeType(fileType: ProfilePhotoFileType): string {
  return fileType === 'png' ? 'image/png' : 'image/jpeg';
}

function buildUserPhotoProfileResponse(user: UserPhotoProfileResponse) {
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    profilePhoto: user.profilePhoto ?? null,
    hasProfilePhoto: user.hasProfilePhoto ?? false,
    profilePhotoUpdatedAt: user.profilePhotoUpdatedAt ?? null,
    updatedAt: user.updatedAt ?? null,
  };
}

export async function getMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // CP-N3.4 (decisão 10) — migração preguiçosa: conta antiga (campo
    // AUSENTE) com corpo real já concluiu o onboarding de fato → grava a
    // data (updatedAt, senão agora). Condicionada ao campo continuar ausente
    // (nunca sobrescreve um null/data gravado no meio).
    if (user.onboardingCompletedAt === undefined && user.hasRealBodyProfile === true) {
      const completedAt = user.updatedAt ?? new Date();
      await UserModel.updateOne(
        { _id: user._id, onboardingCompletedAt: { $exists: false } },
        { $set: { onboardingCompletedAt: completedAt } }
      );
      user.onboardingCompletedAt = completedAt;
    }

    res.status(200).json({
      success: true,
      data: {
        user: serializeUserProfile(user),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function uploadProfilePhoto(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = profilePhotoBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    if (parsed.data.imageBase64.length > MAX_PROFILE_PHOTO_BASE64_LENGTH) {
      sendErrorResponse(res, {
        statusCode: 413,
        code: 'profilePhoto/file-too-large',
        message: 'Profile photo exceeds the maximum allowed size.',
      });
      return;
    }

    if (!hasValidImageMagicBytes(parsed.data.imageBase64, parsed.data.fileType)) {
      sendErrorResponse(res, {
        statusCode: 400,
        code: 'profilePhoto/invalid-content',
        message: 'Invalid image content.',
      });
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const session = await UserModel.db.startSession();
    let user: UserPhotoProfileResponse | null = null;

    try {
      const operationTimestamp = new Date();

      await session.withTransaction(async () => {
        await UserPhotoModel.findOneAndUpdate(
          { userId },
          {
            $set: {
              imageBase64: parsed.data.imageBase64,
              fileType: parsed.data.fileType,
            },
          },
          {
            new: true,
            upsert: true,
            runValidators: true,
            session,
          }
        ).lean();

        user = await UserModel.findByIdAndUpdate(
          userId,
          {
            $set: {
              hasProfilePhoto: true,
              profilePhotoUpdatedAt: operationTimestamp,
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        ).lean<UserPhotoProfileResponse>();

        if (!user) {
          throw new Error('USER_NOT_FOUND');
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'USER_NOT_FOUND') {
        sendErrorResponse(res, {
          statusCode: 404,
          code: 'resource/not-found',
          message: 'User not found.',
        });
        return;
      }

      throw err;
    } finally {
      await session.endSession();
    }

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: buildUserPhotoProfileResponse(user),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyProfilePhoto(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId).select({ _id: 1 }).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const profilePhoto = await UserPhotoModel.findOne({ userId })
      .select({ imageBase64: 1, fileType: 1 })
      .lean();

    if (!profilePhoto) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'profilePhoto/not-found',
        message: 'Profile photo not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        imageBase64: profilePhoto.imageBase64,
        mimeType: getProfilePhotoMimeType(profilePhoto.fileType),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteProfilePhoto(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const session = await UserModel.db.startSession();
    let user: UserPhotoProfileResponse | null = null;

    try {
      const operationTimestamp = new Date();

      await session.withTransaction(async () => {
        await UserPhotoModel.deleteOne({ userId }, { session });

        user = await UserModel.findByIdAndUpdate(
          userId,
          {
            $set: {
              hasProfilePhoto: false,
              profilePhotoUpdatedAt: operationTimestamp,
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        ).lean<UserPhotoProfileResponse>();

        if (!user) {
          throw new Error('USER_NOT_FOUND');
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'USER_NOT_FOUND') {
        sendErrorResponse(res, {
          statusCode: 404,
          code: 'resource/not-found',
          message: 'User not found.',
        });
        return;
      }

      throw err;
    } finally {
      await session.endSession();
    }

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: buildUserPhotoProfileResponse(user),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /users/me — exclusão permanente e atômica da conta do usuário
 * autenticado e de todos os documentos relacionados. Requisito de loja
 * (Apple Guideline 5.1.1(v) / Google Play): usuário precisa poder iniciar
 * a exclusão de dentro do app. Não é soft-delete — os dados são removidos
 * de verdade, sem depender de TTL futuro.
 */
export async function deleteAccount(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    // Revogação do acesso na Apple — melhor esforço, nunca bloqueia nem
    // atrasa a exclusão da conta (ver apple.service.ts, revokeAppleRefreshToken).
    // appleRefreshToken é select: false — precisa ser buscado explicitamente,
    // e precisa ser lido ANTES da transação abaixo apagar o usuário, ou o
    // valor se perde. Esta LEITURA também está isolada em try/catch: sem
    // isso, uma falha transitória só nesta query (ex: timeout do Mongo)
    // abortaria a exclusão inteira antes mesmo de chegar na transação —
    // para TODO usuário, não só os vinculados à Apple. A chamada de
    // revogação em si não é esperada (void): o `.catch` trata a falha só
    // com log, sem nunca repassar pro fluxo principal de exclusão.
    let appleRefreshToken: string | undefined;
    try {
      const userWithAppleToken = await UserModel.findById(userId)
        .select('+appleRefreshToken')
        .lean();
      appleRefreshToken = userWithAppleToken?.appleRefreshToken;
    } catch (err) {
      // CP-L1: sem userId nem objeto bruto (só nome/código do erro).
      logger.error('background/task-failed', '[user.controller] failed to read appleRefreshToken before deletion', describeErrorForLog(err));
    }

    if (appleRefreshToken) {
      void revokeAppleRefreshToken(appleRefreshToken).catch(err => {
        // CP-L1: só o motivo (a mensagem é montada em apple.service com o
        // código de erro da Apple ou o status HTTP; sem token, e-mail ou corpo).
        logger.error('auth/provider-failure', '[user.controller] Apple token revocation failed', describeErrorForLog(err, { includeMessage: true }));
      });
    }

    const session = await UserModel.db.startSession();

    try {
      let deletedUser: { _id: unknown } | null = null;

      await session.withTransaction(async () => {
        // CP-B8a: o código de verificação (Otp) é ligado pelo e-mail, não pelo id.
        const owner = await UserModel.findById(userId).select({ email: 1 }).session(session).lean();

        await Promise.all([
          BlendLogModel.deleteMany({ userId }, { session }),
          ConversationModel.deleteMany({ userId }, { session }),
          FavoriteModel.deleteMany({ userId }, { session }),
          HydrationLogModel.deleteMany({ userId }, { session }),
          NotificationLogModel.deleteMany({ userId }, { session }),
          ShoppingListModel.deleteMany({ userId }, { session }),
          SupplementLogModel.deleteMany({ userId }, { session }),
          UserPhotoModel.deleteMany({ userId }, { session }),
          WeeklyReportModel.deleteMany({ userId }, { session }),
          XPLogModel.deleteMany({ userId }, { session }),
          DailyMissionModel.deleteMany({ userId }, { session }),
          // Código de login Google ainda não trocado (vive ~2 min por TTL).
          // Apagado junto para não sobrar documento ligado à conta excluída.
          GoogleAuthCodeModel.deleteMany({ userId }, { session }),
          // CP-1.1.4a/b: prévias bloqueadas guardam as receitas completas (24h no
          // Pulse AI, 7 dias no Pantry Scanner). O filtro só por userId apaga
          // todos os kinds.
          LockedPreviewModel.deleteMany({ userId }, { session }),
          // CP-B8a: leituras da foto do Pantry Scanner (antes sumiam só pelo
          // TTL de 30 min) e códigos de verificação pendentes do e-mail.
          PantryReadModel.deleteMany({ userId }, { session }),
          // CP-C2: progresso do tutorial guiado (1 documento por usuário).
          TutorialProgressModel.deleteMany({ userId }, { session }),
          // CP-N0.4: linhas de custo da IA (guardam userId; sem conteúdo) e
          // contadores de cota do contador de calorias.
          AiUsageModel.deleteMany({ userId }, { session }),
          UsageCounterModel.deleteMany({ userId }, { session }),
          // CP-N1.1 — contador de calorias: registros e meta de cada dia.
          FoodLogModel.deleteMany({ userId }, { session }),
          DailyTargetModel.deleteMany({ userId }, { session }),
          // CP-N1.4a — dias de atividade do streak.
          ActivityDayModel.deleteMany({ userId }, { session }),
          // CP-N3.1 — dieta (todas as versões), Meus alimentos (inclusive
          // arquivados) e refeições salvas.
          DietPlanModel.deleteMany({ userId }, { session }),
          UserFoodModel.deleteMany({ userId }, { session }),
          SavedMealModel.deleteMany({ userId }, { session }),
          ...(owner?.email ? [OtpModel.deleteMany({ email: owner.email }, { session })] : []),
          invalidateUserCache(userId, session),
        ]);

        deletedUser = await UserModel.findByIdAndDelete(userId, { session }).lean();

        if (!deletedUser) {
          throw new Error('USER_NOT_FOUND');
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'USER_NOT_FOUND') {
        sendErrorResponse(res, {
          statusCode: 404,
          code: 'resource/not-found',
          message: 'User not found.',
        });
        return;
      }

      throw err;
    } finally {
      await session.endSession();
    }

    res.status(200).json({
      success: true,
      data: {
        message: 'Account deleted.',
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updatePushToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = pushTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const currentUser = await UserModel.findById(userId).lean();

    if (!currentUser) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    if (currentUser.pushToken === parsed.data.pushToken) {
      res.status(200).json({
        success: true,
        data: {
          user: {
            id: String(currentUser._id),
            pushToken: currentUser.pushToken ?? null,
            updatedAt: currentUser.updatedAt,
          },
        },
      });
      return;
    }

    const user = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          pushToken: parsed.data.pushToken,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(user._id),
          pushToken: user.pushToken ?? null,
          updatedAt: user.updatedAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateNotificationPreferences(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = notificationPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const currentUser = await UserModel.findById(userId).lean();

    if (!currentUser) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const preferenceUpdates: Record<string, boolean> = {};

    for (const key of NOTIFICATION_PREFERENCE_KEYS) {
      const value = parsed.data[key];
      if (value !== undefined) {
        preferenceUpdates[`notificationPreferences.${key}`] = value;
      }
    }

    if (Object.keys(preferenceUpdates).length === 0) {
      res.status(200).json({
        success: true,
        data: {
          user: {
            id: String(currentUser._id),
            notificationPreferences: normalizeNotificationPreferences(currentUser.notificationPreferences),
            updatedAt: currentUser.updatedAt,
          },
        },
      });
      return;
    }

    const user = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: preferenceUpdates,
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(user._id),
          notificationPreferences: normalizeNotificationPreferences(user.notificationPreferences),
          updatedAt: user.updatedAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateDailyPulseTime(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = dailyPulseTimeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          dailyPulseTime: parsed.data,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(user._id),
          dailyPulseTime: normalizeDailyPulseTime(user.dailyPulseTime),
          updatedAt: user.updatedAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function markCleaned(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          lastCleanedAt: new Date(),
        },
      },
      {
        new: true,
      }
    ).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(user._id),
          lastCleanedAt: user.lastCleanedAt ?? null,
          updatedAt: user.updatedAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const onboardingParsed = onboardingPatchSchema.safeParse(req.body ?? {});
    if (!onboardingParsed.success) {
      sendValidationError(res, onboardingParsed.error);
      return;
    }
    const { completingOnboarding, planFollowing } = onboardingParsed.data;

    // CP-N3.4 — consentimento recusado: campos de corpo/meta são ignorados
    // (ver CONSENT_DECLINED_IGNORED_FIELDS). Lido antes de montar o update.
    const consentState = await UserModel.findById(userId)
      .select({ healthDataConsent: 1, onboardingCompletedAt: 1, hasRealBodyProfile: 1, birthDateSetAt: 1, timezone: 1 })
      .lean();
    const consentDeclined = consentState?.healthDataConsent?.status === 'declined';
    if (consentDeclined) {
      for (const field of CONSENT_DECLINED_IGNORED_FIELDS) delete parsed.data[field];
    }

    const {
      firstName,
      lastName,
      blendiModel,
      blendiOwnership,
      otherBlenderModel,
      dietaryPreferences,
      allergies,
      allergyInviteDismissed,
      goal,
      weightGoal,
      dailyProteinTarget,
      dailyCalorieTarget,
      dailyCarbTarget,
      dailyFatTarget,
      dailyHydrationTarget,
      weight,
      height,
      targetWeight,
      activityLevel,
      birthDate,
      biologicalSex,
      preferredLanguage,
      unitSystem,
      completingBodyOnboarding,
    } = parsed.data;

    const updates: Record<string, unknown> = {
      ...(dietaryPreferences !== undefined && { dietaryPreferences }),
      // CP-B6: alergias substituem o campo inteiro (já limpas e sem duplicados
      // pelo userAllergiesSchema). Nunca entram em log.
      ...(allergies !== undefined && { allergies }),
      ...(allergyInviteDismissed === true && { allergyInviteDismissedAt: new Date() }),
      ...(goal !== undefined && { goal }),
      ...(dailyProteinTarget !== undefined && { dailyProteinTarget }),
      ...(dailyCalorieTarget !== undefined && { dailyCalorieTarget }),
      ...(dailyCarbTarget !== undefined && { dailyCarbTarget }),
      ...(dailyFatTarget !== undefined && { dailyFatTarget }),
      ...(dailyHydrationTarget !== undefined && { dailyHydrationTarget }),
      ...(weight !== undefined && { weight }),
      ...(height !== undefined && { height }),
      ...(targetWeight !== undefined && { targetWeight }),
      ...(activityLevel !== undefined && { activityLevel }),
      ...(birthDate !== undefined && { birthDate }),
      ...(biologicalSex !== undefined && { biologicalSex }),
      ...(preferredLanguage !== undefined && { locale: preferredLanguage }),
      ...(unitSystem !== undefined && { unitSystem }),
      // CP-B.1 — flag sticky de "perfil completo". Só setada para true, nunca
      // resetada: a ausência do sinal (qualquer PATCH que não seja o fluxo
      // real de conclusão do onboarding de corpo) simplesmente não toca neste
      // campo, igual a todo outro campo acima.
      // CP-N3.4: com o consentimento recusado, o corpo não vira "real".
      ...(completingBodyOnboarding === true && !consentDeclined && { hasRealBodyProfile: true }),
      // CP-N3.4 (C7): data de nascimento informada pela pessoa = data REAL.
      ...(birthDate !== undefined && { birthDateSetAt: new Date() }),
      ...(planFollowing !== undefined && { planFollowing }),
      // CP-N3.4 (decisão 10, C4): conclusão do onboarding — o sinal novo e o
      // dos builds antigos (completingBodyOnboarding). Idempotente: a data da
      // primeira conclusão nunca é trocada.
      // Conta NOVA (null explícito = pending) criada por build antigo que pulou
      // o corpo: esse build não manda completingBodyOnboarding nem
      // completingOnboarding, mas `goal` só vai no PATCH final do onboarding
      // (OnboardingMacrosScreen; a tela de modelo manda só o nome e as telas
      // de perfil/metas não mandam goal) — então goal com o campo null também
      // conclui. Sem isso a conta ficaria "pending" para sempre.
      ...((completingOnboarding === true ||
        completingBodyOnboarding === true ||
        (goal !== undefined && consentState?.onboardingCompletedAt === null)) &&
        !consentState?.onboardingCompletedAt && { onboardingCompletedAt: new Date() }),
    };

    // Buscado incondicionalmente (não só quando um campo-gatilho vem no
    // body) porque a previsão de prazo (targetWeight) precisa do estado
    // atual de weight/weightGoal mesmo quando nenhuma meta de macro está
    // sendo recalculada neste request. A leitura continua incondicional —
    // só os campos foram reduzidos (CP-A.2.1) à lista exata usada abaixo
    // (mergedX e a comparação de weightHistoryEntry), auditada por grep,
    // mais _id (incluído por padrão pelo Mongoose, não excluído aqui).
    const currentUser = await UserModel.findById(userId)
      .select({
        weight: 1,
        height: 1,
        birthDate: 1,
        biologicalSex: 1,
        activityLevel: 1,
        weightGoal: 1,
        goal: 1,
        targetWeight: 1,
        blendiOwnership: 1,
        // Nome: só para remontar `name` quando firstName/lastName vêm sozinhos.
        name: 1,
        firstName: 1,
        lastName: 1,
        email: 1,
      })
      .lean();

    if (!currentUser) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // Nome e sobrenome: `name` é sempre remontado aqui ("firstName lastName");
    // o que não veio no corpo sai do estado atual (leitura tolerante de conta
    // antiga). firstName no corpo tira a marca de "nome a confirmar".
    if (firstName !== undefined || lastName !== undefined) {
      const nameUpdate = buildNameUpdate(currentUser, { firstName, lastName });

      if (!nameUpdate.firstName) {
        sendErrorResponse(res, {
          statusCode: 400,
          code: VALIDATION_ERROR_CODE,
          message: VALIDATION_ERROR_MESSAGE,
          errors: [{ field: 'firstName', message: 'errors.validation.required' }],
        });
        return;
      }

      Object.assign(updates, nameUpdate);
    }

    // CP-1.1.9 — WeightLoss sempre com weightGoal 'lose', sobre o estado final
    // (corpo + salvo). Recusa antes de qualquer escrita; o 'lose' imposto vai
    // no mesmo $set do goal (ver utils/weightLossGoal.utils.ts).
    const weightLossCoherence = resolveWeightLossGoalCoherence({
      bodyGoal: goal,
      bodyWeightGoal: weightGoal,
      savedGoal: currentUser.goal,
      savedWeightGoal: currentUser.weightGoal,
    });

    if (!weightLossCoherence.ok) {
      sendWeightLossRequiresLose(res);
      return;
    }

    const effectiveWeightGoal = weightLossCoherence.weightGoalToSet;
    if (effectiveWeightGoal !== undefined) {
      updates.weightGoal = effectiveWeightGoal;
    }

    // CP-N3.4 (decisão 1) — menor de 18 pela data REAL não recebe meta de
    // déficit no modo "O BLENDi calcula": weightGoal 'lose' (ou goal
    // WeightLoss, que impõe 'lose') → 400. Só quando o PATCH mexe em algo
    // que decide isso (objetivo, data de nascimento ou conclusão do corpo);
    // sem data real = adulto. Antes de qualquer escrita.
    const touchesMinorRule =
      weightGoal !== undefined || goal !== undefined || birthDate !== undefined || completingBodyOnboarding === true;
    const finalWeightGoal = effectiveWeightGoal ?? currentUser.weightGoal;
    if (touchesMinorRule && finalWeightGoal === 'lose') {
      const birthDateIsReal =
        birthDate !== undefined || completingBodyOnboarding === true || isRealBirthDate(consentState ?? {});
      const today = todayLocalDateKey(consentState?.timezone ?? 'UTC', new Date());
      if (isMinor(birthDate ?? currentUser.birthDate, today, birthDateIsReal)) {
        sendMinorDeficitBlocked(res);
        return;
      }
    }

    // Filtro do update: com requireGoalNotWeightLoss, um 'maintain'/'gain'
    // enviado sozinho só grava se o goal salvo continuar não sendo WeightLoss
    // no instante da escrita (corrida com outro PATCH que troca o goal).
    const weightLossGuardFilter = weightLossCoherence.requireGoalNotWeightLoss
      ? { goal: { $ne: WEIGHT_LOSS_GOAL } }
      : {};

    // blendiModel/blendiOwnership/otherBlenderModel — regras de coerência
    // centralizadas em resolveBlenderOwnershipUpdates. blendiModel não é
    // gatilho de recálculo de macro (ver shouldRecalculateMacroTargets).
    const ownershipUpdates = resolveBlenderOwnershipUpdates(
      { blendiModel, blendiOwnership, otherBlenderModel },
      currentUser.blendiOwnership ?? 'blendi'
    );
    Object.assign(updates, ownershipUpdates.set);

    const mergedWeight = weight ?? currentUser.weight;
    const mergedHeight = height ?? currentUser.height;
    const mergedBirthDate = birthDate ?? currentUser.birthDate;
    const mergedBiologicalSex = biologicalSex ?? currentUser.biologicalSex;
    const mergedActivityLevel = activityLevel ?? currentUser.activityLevel;
    const mergedWeightGoal = effectiveWeightGoal ?? currentUser.weightGoal;
    const mergedGoal = goal ?? currentUser.goal;
    const mergedTargetWeight = targetWeight ?? currentUser.targetWeight;

    // Gatilhos de recálculo automático das 3 metas — ver diagnostico-macros.md
    // (Tarefa 8) e cp-a-macros.md (achado 3, Tarefa 6): `goal` (proposta do
    // blend) não afeta mais dailyCalorieTarget (isso migrou pra weightGoal),
    // mas ainda alimenta PROTEIN_MULTIPLIERS — por isso também é gatilho:
    // trocar só `goal` recalcula proteína/carboidrato, calorias não muda.
    //
    // CP-1.1.9: o weightGoal trocado pela regra do WeightLoss (sem vir no
    // corpo) também conta como mudança.
    const shouldRecalculateMacroTargets =
      weight !== undefined ||
      height !== undefined ||
      activityLevel !== undefined ||
      weightGoal !== undefined ||
      weightLossCoherence.weightGoalChangedByRule ||
      birthDate !== undefined ||
      biologicalSex !== undefined ||
      goal !== undefined;

    // Preenchido só quando o recálculo de fato acontece — usado pra incluir
    // o IMC atualizado na resposta (Tarefa 3 do CP-A.2: IMC sempre derivado
    // na hora, nunca armazenado, mas retornado também por updateMe, não só
    // por calculateMacros).
    let recalculatedMacros: ReturnType<typeof calculateMacroTargets> | null = null;

    // Só recalcula se TODO dado necessário já existir (ex.: weight/height
    // continuam opcionais até o onboarding os preencher) — sem isso,
    // aplica só os campos que vieram no body, sem recalcular nada.
    if (
      shouldRecalculateMacroTargets &&
      typeof mergedWeight === 'number' &&
      typeof mergedHeight === 'number' &&
      mergedBirthDate &&
      mergedBiologicalSex &&
      mergedActivityLevel &&
      mergedWeightGoal &&
      mergedGoal
    ) {
      const recalculated = calculateMacroTargets({
        weight: mergedWeight,
        height: mergedHeight,
        birthDate: mergedBirthDate,
        biologicalSex: mergedBiologicalSex,
        activityLevel: mergedActivityLevel,
        goal: mergedGoal,
        weightGoal: mergedWeightGoal,
      });
      recalculatedMacros = recalculated;

      // O valor recalculado prevalece sobre um valor manual de
      // dailyProteinTarget/dailyCalorieTarget/dailyCarbTarget enviado no
      // MESMO request (ex.: weight e dailyProteinTarget juntos no body) —
      // decisão explícita do prompt desta correção, não alterada aqui.
      updates.dailyProteinTarget = recalculated.dailyProteinTarget;
      updates.dailyCalorieTarget = recalculated.dailyCalorieTarget;
      updates.dailyCarbTarget = recalculated.dailyCarbTarget;
      updates.dailyFatTarget = recalculated.dailyFatTarget;
    }

    // Previsão de prazo (targetWeight) — independente de
    // shouldRecalculateMacroTargets, porque depende só de weight/weightGoal/
    // targetWeight já salvos ou recém-patchados, nunca da meta de macro em
    // si. Omitida inteiramente (undefined) se targetWeight não existir.
    const weightTargetEta =
      typeof mergedWeight === 'number' && typeof mergedTargetWeight === 'number' && mergedWeightGoal
        ? calculateWeightTargetEta(mergedWeight, mergedTargetWeight, mergedWeightGoal)
        : undefined;

    // Avisos de edição manual de proteína/calorias/carboidrato/gordura
    // (CP-A.2 Tarefa 6; carboidrato adicionado no CP-A.2.3; gordura nesta
    // correção) — só quando NENHUM campo-gatilho vem no mesmo body. Se
    // viesse, o valor recalculado prevaleceria (ver acima) e o manual nem
    // chegaria a ser salvo — avaliar aqui seria avaliar um valor que não
    // vai pro banco.
    const isManualMacroEdit =
      !shouldRecalculateMacroTargets &&
      (dailyProteinTarget !== undefined ||
        dailyCalorieTarget !== undefined ||
        dailyCarbTarget !== undefined ||
        dailyFatTarget !== undefined);

    let macroEditWarnings: MacroEditWarning[] = [];

    if (isManualMacroEdit) {
      // Mesma lógica/função de BMR+TDEE já existente — não duplicada. Como
      // shouldRecalculateMacroTargets é false aqui, os 7 campos abaixo são
      // exatamente os valores já salvos (mergedX === currentUser.X neste
      // caminho, já que nenhum deles veio no body).
      const currentBmrAndTdee =
        typeof mergedWeight === 'number' &&
        typeof mergedHeight === 'number' &&
        mergedBirthDate &&
        mergedBiologicalSex &&
        mergedActivityLevel &&
        mergedWeightGoal &&
        mergedGoal
          ? calculateMacroTargets({
              weight: mergedWeight,
              height: mergedHeight,
              birthDate: mergedBirthDate,
              biologicalSex: mergedBiologicalSex,
              activityLevel: mergedActivityLevel,
              goal: mergedGoal,
              weightGoal: mergedWeightGoal,
            })
          : null;

      macroEditWarnings = evaluateManualMacroEditWarnings({
        dailyProteinTarget,
        dailyCalorieTarget,
        dailyCarbTarget,
        dailyFatTarget,
        currentWeight: mergedWeight,
        bmr: currentBmrAndTdee?.bmr,
        tdee: currentBmrAndTdee?.tdee,
      });
    }

    // Histórico de peso — uma entrada nova só quando `weight` vem no body E
    // é diferente do valor atualmente salvo (currentUser.weight, de ANTES
    // deste PATCH). `weight !== currentUser.weight` já cobre a primeira
    // definição também, já que undefined !== qualquer número.
    const weightHistoryEntry =
      weight !== undefined && weight !== currentUser.weight
        ? { weight, recordedAt: new Date() }
        : null;

    // Texto de "outro modelo" enviado sozinho: escrita atômica condicionada à
    // posse ainda ser 'other' (ver blenderOwnership.utils.ts, RACE01). Se outra
    // requisição trocou a posse no meio, o filtro não casa e o texto é
    // descartado — o mesmo resultado de enviá-lo a uma conta que não é 'other'.
    if (ownershipUpdates.onlyIfOwnershipIsOther) {
      await UserModel.updateOne(
        { _id: userId, blendiOwnership: 'other', ...weightLossGuardFilter },
        { $set: ownershipUpdates.onlyIfOwnershipIsOther },
        { runValidators: true }
      );
    }

    const user = await UserModel.findOneAndUpdate(
      { _id: userId, ...weightLossGuardFilter },
      {
        $set: updates,
        ...(ownershipUpdates.unsetOtherBlenderModel && { $unset: { otherBlenderModel: 1 } }),
        ...(weightHistoryEntry && { $push: { weightHistory: weightHistoryEntry } }),
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!user) {
      // Com o filtro do WeightLoss, "não casou" pode ser o goal que virou
      // WeightLoss entre a leitura e a escrita — não um usuário inexistente.
      if (weightLossCoherence.requireGoalNotWeightLoss && (await UserModel.exists({ _id: userId }))) {
        sendWeightLossRequiresLose(res);
        return;
      }

      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // CP-N1.1 — metas (ou goal) mudaram: grava a meta de hoje para o
    // contador de calorias. Depois da gravação; melhor esforço (só loga).
    if (touchesDailyTargets(updates)) {
      const changedAt = new Date();
      await recordTargetChangeSafely(user, changedAt);
      // CP-N1.4c (decisão do Gabriel, 08/12): a meta de hoje mudou → as
      // metas de hoje são reconferidas (subir a meta pode tirar XP; baixar
      // pode dar). Só aqui: a criação de conta não chama. Melhor esforço.
      await onTodayChangedSafely(user._id, user.timezone, changedAt);
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(user._id),
          email: user.email,
          ...serializeUserName(user),
          profilePhoto: user.profilePhoto,
          blendiModel: user.blendiModel,
          blendiOwnership: user.blendiOwnership ?? 'blendi',
          otherBlenderModel: user.otherBlenderModel ?? null,
          dietaryPreferences: user.dietaryPreferences ?? [],
          allergies: normalizeUserAllergies(user.allergies),
          allergyInviteDismissed: Boolean(user.allergyInviteDismissedAt),
          goal: user.goal,
          weightGoal: user.weightGoal,
          locale: user.locale,
          unitSystem: user.unitSystem,
          timezone: user.timezone,
          dailyProteinTarget: user.dailyProteinTarget,
          dailyCalorieTarget: user.dailyCalorieTarget,
          dailyCarbTarget: resolveDailyTargets(user).carbs,
          dailyFatTarget: resolveDailyTargets(user).fat,
          dailyHydrationTarget: resolveDailyTargets(user).hydrationMl,
          isPro: getEntitlement(user).isPro,
          longestStreak: user.longestStreak ?? 0,
          weight: user.weight,
          height: user.height,
          targetWeight: user.targetWeight,
          activityLevel: user.activityLevel,
          birthDate: user.birthDate,
          biologicalSex: user.biologicalSex,
          hasRealBodyProfile: user.hasRealBodyProfile ?? false,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          // CP-N3.4 (C8) — modo de meta, onboarding, consentimento e aviso único.
          ...serializeTargetProfileFields(user),
          ...(recalculatedMacros && {
            imc: recalculatedMacros.imc,
            imcUnit: recalculatedMacros.imcUnit,
            imcClassification: recalculatedMacros.imcClassification,
          }),
          ...(weightTargetEta && { weightTargetEta }),
          ...(macroEditWarnings.length > 0 && { warnings: macroEditWarnings }),
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getWeightHistory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId).select({ weightHistory: 1 }).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // Ordenado explicitamente por recordedAt ascendente — não confia só na
    // ordem de inserção do $push, embora na prática já saia nessa ordem.
    const weightHistory = [...(user.weightHistory ?? [])].sort(
      (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime()
    );

    res.status(200).json({
      success: true,
      data: { weightHistory },
    });
  } catch (err) {
    next(err);
  }
}

export async function calculateMacros(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // CP-1.1.9 — WeightLoss sempre com weightGoal 'lose': sem weightGoal no
    // corpo, usa 'lose' (e não o weightGoal salvo do fallback abaixo); com um
    // weightGoal diferente, 400 depois da validação do Zod.
    const requestBody: Record<string, unknown> | undefined =
      req.body?.goal === WEIGHT_LOSS_GOAL && req.body?.weightGoal === undefined
        ? { ...req.body, weightGoal: WEIGHT_LOSS_REQUIRED_WEIGHT_GOAL }
        : req.body;

    // Stopgap até o CP-B coletar birthDate/biologicalSex/weightGoal numa
    // tela própria do onboarding mobile (ver
    // docs/fixes/cp-a.7-fallback-onboarding-calculate-macros.md). Hoje
    // OnboardingBodyScreen não envia esses 3 campos, e os 3 são obrigatórios
    // em calculateMacrosSchema — sem este fallback, toda chamada real do
    // mobile recebe 400. Um valor realmente enviado no corpo (mesmo
    // diferente do salvo) sempre prevalece; o perfil salvo só entra quando o
    // campo vem undefined.
    const needsProfileFallback =
      requestBody?.birthDate === undefined ||
      requestBody?.biologicalSex === undefined ||
      requestBody?.weightGoal === undefined;

    let body: unknown = requestBody;

    if (needsProfileFallback) {
      const userId = req.user?.sub;
      if (!userId) {
        sendUnauthorized(res);
        return;
      }

      const user = await UserModel.findById(userId)
        .select({ birthDate: 1, biologicalSex: 1, weightGoal: 1 })
        .lean();

      if (!user) {
        sendErrorResponse(res, {
          statusCode: 404,
          code: 'resource/not-found',
          message: 'User not found.',
        });
        return;
      }

      body = {
        ...requestBody,
        birthDate:
          requestBody?.birthDate !== undefined
            ? requestBody.birthDate
            : user.birthDate.toISOString().slice(0, 10),
        biologicalSex:
          requestBody?.biologicalSex !== undefined ? requestBody.biologicalSex : user.biologicalSex,
        weightGoal: requestBody?.weightGoal !== undefined ? requestBody.weightGoal : user.weightGoal,
      };
    }

    const parsed = calculateMacrosSchema.safeParse(body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { weight, height, birthDate, biologicalSex, activityLevel, goal, weightGoal, targetWeight, unitSystem } =
      parsed.data;

    if (!isWeightGoalAllowedForGoal(goal, weightGoal)) {
      sendWeightLossRequiresLose(res);
      return;
    }

    const metricWeight = unitSystem === 'imperial' ? weight / POUNDS_PER_KILOGRAM : weight;
    const metricHeight = unitSystem === 'imperial' ? height * CENTIMETERS_PER_INCH : height;
    const metricTargetWeight =
      targetWeight === undefined
        ? undefined
        : unitSystem === 'imperial'
          ? targetWeight / POUNDS_PER_KILOGRAM
          : targetWeight;

    const result = calculateMacroTargets({
      weight: metricWeight,
      height: metricHeight,
      birthDate,
      biologicalSex,
      activityLevel,
      goal,
      weightGoal,
    });

    // O fallback de perfil acima (quando usado) cobre só birthDate/
    // biologicalSex/weightGoal — nunca o peso. Por isso a previsão de prazo
    // continua existindo só quando o próprio payload traz targetWeight.
    const weightTargetEta =
      metricTargetWeight === undefined
        ? undefined
        : calculateWeightTargetEta(metricWeight, metricTargetWeight, weightGoal);

    res.status(200).json({
      success: true,
      data: {
        ...result,
        ...(weightTargetEta && { weightTargetEta }),
      },
    });
  } catch (err) {
    next(err);
  }
}