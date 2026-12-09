import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { BACKDATE_MAX_DAYS, addDays, isLocalDate, updateSupplementStackSchema } from '@blendi/shared';
import { SupplementLogModel, type ISupplementLog } from '../models/SupplementLog';
import { UserModel, type IUserSupplement } from '../models/User';
import { onDayChangedSafely } from '../services/dayEffects.service';
import { updateMissionProgress } from '../services/missionProgress.service';
import { awardXP } from '../services/xp.service';
import {
  getSupplementConsumedCount,
  getSupplementDailyTargetCount,
} from '../utils/supplementProgress.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import { toLocalDate } from '../utils/timezone.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

interface SupplementStackContext {
  timezone: string;
  supplementStack: IUserSupplement[];
}

type SupplementLogRecord = ISupplementLog & {
  _id: unknown;
};

function sendUnauthorized(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 401,
    code: 'auth/unauthorized',
    message: 'Unauthorized.',
  });
}

function sendUserNotFound(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 404,
    code: 'resource/not-found',
    message: 'User not found.',
  });
}

function sendSupplementNotFound(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 404,
    code: 'supplement/not-found',
    message: 'Supplement not found.',
  });
}

function sendSupplementLogNotFound(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 404,
    code: 'supplement-log/not-found',
    message: 'Supplement log not found.',
  });
}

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

function isDuplicateKeyError(err: unknown): err is { code: number } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

function sortByOrder(stack: IUserSupplement[]): IUserSupplement[] {
  return [...stack].sort((left, right) => left.order - right.order);
}

function formatLocalDateKey(localDate: Date): string {
  const year = localDate.getUTCFullYear();
  const month = String(localDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(localDate.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

/**
 * CP-N1.4a — ponto único de efeitos depois de um check/uncheck/remoção, em
 * melhor esforço (a resposta não depende dele).
 */
function supplementDaysChanged(userId: string, timezone: string, logDates: readonly string[], now: Date) {
  return onDayChangedSafely({ userId, timeZone: timezone, localDates: logDates, now });
}

function serializeSupplementItem(item: IUserSupplement) {
  const dailyTargetCount = getSupplementDailyTargetCount(
    item.dosage,
    item.dailyTargetCount,
  );

  return {
    supplementId: item.supplementId,
    name: item.name,
    dosage: item.dosage,
    timing: item.timing,
    isActive: item.isActive,
    order: item.order,
    dailyTargetCount,
  };
}

function serializeSupplementLog(log: SupplementLogRecord) {
  return {
    id: String(log._id),
    supplementId: log.supplementId,
    supplementName: log.supplementName,
    logDate: log.logDate,
    consumedCount: getSupplementConsumedCount(log),
    createdAt: log.createdAt,
  };
}

function getExistingSupplementId(
  rawItem: unknown,
  existingIds: Set<string>,
  usedIds: Set<string>
): string | null {
  if (typeof rawItem !== 'object' || rawItem === null || !('supplementId' in rawItem)) {
    return null;
  }

  const supplementId = (rawItem as { supplementId?: unknown }).supplementId;
  if (typeof supplementId !== 'string') {
    return null;
  }

  const normalizedId = supplementId.trim();
  if (!normalizedId || !existingIds.has(normalizedId) || usedIds.has(normalizedId)) {
    return null;
  }

  usedIds.add(normalizedId);
  return normalizedId;
}

function getSupplementRouteId(req: Request): string | undefined {
  const routeId = req.params.id ?? req.params.supplementId;

  return Array.isArray(routeId) ? routeId[0] : routeId;
}

async function getSupplementStackContext(userId: string): Promise<SupplementStackContext | null> {
  const user = await UserModel.findById(userId)
    .select({ timezone: 1, supplementStack: 1 })
    .lean();

  if (!user) {
    return null;
  }

  return {
    timezone: user.timezone,
    supplementStack: user.supplementStack ?? [],
  };
}

export async function getStack(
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

    const context = await getSupplementStackContext(userId);
    if (!context) {
      sendUserNotFound(res);
      return;
    }

    // CP-N1.3: marcados de hoje pelo logDate (o mesmo dia que o check/uncheck
    // grava e que o /nutrition soma), não por createdAt.
    const todayLogDate = formatLocalDateKey(toLocalDate(new Date(), context.timezone));
    const todayLogs = await SupplementLogModel.find({
      userId,
      logDate: todayLogDate,
    })
      .sort({ createdAt: -1 })
      .lean();

    const logsBySupplementId = new Map<string, SupplementLogRecord>();
    for (const log of todayLogs as SupplementLogRecord[]) {
      if (!logsBySupplementId.has(log.supplementId)) {
        logsBySupplementId.set(log.supplementId, log);
      }
    }

    const stack = sortByOrder(context.supplementStack)
      .map(item => {
        const log = logsBySupplementId.get(item.supplementId);
        const dailyTargetCount = getSupplementDailyTargetCount(
          item.dosage,
          item.dailyTargetCount,
        );
        const consumedTodayCount = getSupplementConsumedCount(log);

        return {
          ...serializeSupplementItem(item),
          consumedTodayCount,
          checkedToday: consumedTodayCount >= dailyTargetCount,
          checkedAt: log ? log.createdAt.toISOString() : null,
        };
      });

    res.status(200).json({
      success: true,
      data: {
        stack,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateStack(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = updateSupplementStackSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const currentUser = await UserModel.findById(userId)
      .select({ supplementStack: 1 })
      .lean();

    if (!currentUser) {
      sendUserNotFound(res);
      return;
    }

    const rawItems = Array.isArray(req.body) ? req.body : [];
    const existingIds = new Set(
      (currentUser.supplementStack ?? []).map(item => item.supplementId)
    );
    const usedIds = new Set<string>();

    const supplementStack = parsed.data.map((item, index) => ({
      supplementId: getExistingSupplementId(rawItems[index], existingIds, usedIds) ?? randomUUID(),
      name: item.name,
      dosage: item.dosage,
      dailyTargetCount: getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount),
      timing: item.timing,
      isActive: item.isActive,
      order: index,
    }));

    const updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          supplementStack,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    )
      .select({ supplementStack: 1 })
      .lean();

    if (!updatedUser) {
      sendUserNotFound(res);
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        stack: sortByOrder(updatedUser.supplementStack ?? []).map(serializeSupplementItem),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function checkSupplement(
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

    const supplementId = getSupplementRouteId(req);
    const context = await getSupplementStackContext(userId);
    if (!context) {
      sendUserNotFound(res);
      return;
    }

    if (!supplementId) {
      sendSupplementNotFound(res);
      return;
    }

    const supplement = context.supplementStack.find(item => item.supplementId === supplementId);
    if (!supplement) {
      sendSupplementNotFound(res);
      return;
    }

    const now = new Date();
    const localDate = toLocalDate(now, context.timezone);
    const logDate = formatLocalDateKey(localDate);
    const dailyTargetCount = getSupplementDailyTargetCount(
      supplement.dosage,
      supplement.dailyTargetCount,
    );
    let log = await SupplementLogModel.findOne({
      userId,
      supplementId,
      logDate,
    });

    if (!log) {
      try {
        const createdLog = await SupplementLogModel.create({
          userId,
          supplementId,
          supplementName: supplement.name,
          snapshotDosage: supplement.dosage,
          snapshotDailyTargetCount: supplement.dailyTargetCount,
          logDate,
          consumedCount: 1,
          // CP-N1.4a: o check é sempre de hoje no fuso da conta → conta.
          streakEligible: true,
        });
        await supplementDaysChanged(userId, context.timezone, [logDate], now);

        let xpAwarded = 0;
        let leveledUp = false;
        let newLevel: number | null = null;
        const activeSupplementCount = context.supplementStack.filter(item => item.isActive).length;

        if (activeSupplementCount > 0) {
          const todayLogs = await SupplementLogModel.find({
            userId,
            logDate,
          })
            .select({ supplementId: 1, consumedCount: 1 })
            .lean();

          const todayLogsBySupplementId = new Map(
            todayLogs.map(item => [item.supplementId, item])
          );
          const allActiveSupplementsChecked = context.supplementStack
            .filter(item => item.isActive)
            .every(item => {
              const todayLog = todayLogsBySupplementId.get(item.supplementId);
              const consumedCount = getSupplementConsumedCount(todayLog);
              const targetCount = getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount);

              return consumedCount >= targetCount;
            });

          if (allActiveSupplementsChecked) {
            // Aguarda o resultado real do award em vez de decidir xpAwarded por
            // uma pré-checagem de existência — mesma correção aplicada em
            // hydration.controller.ts (logWater): elimina a janela de corrida
            // em que duas requisições quase simultâneas viam "ainda não
            // premiado" e ambas reportavam XP > 0 enquanto o banco credita
            // só uma vez (índice único do XPLog).
            const xpResult = await awardXP(userId, 'supplementGoal', context.timezone);
            xpAwarded = xpResult.awarded ? xpResult.amount : 0;
            leveledUp = xpResult.leveledUp;
            newLevel = xpResult.newLevel;

            Promise.resolve()
              .then(() => updateMissionProgress(userId, 'completeSuppStack', context.timezone))
              .catch(err => logger.error('background/task-failed', 'Mission update failed:', describeErrorForLog(err)));
          }
        }

        res.status(201).json({
          success: true,
          data: {
            log: serializeSupplementLog(createdLog.toObject() as SupplementLogRecord),
            xpAwarded,
            leveledUp,
            newLevel,
          },
        });
        return;
      } catch (err) {
        if (!isDuplicateKeyError(err)) {
          throw err;
        }

        log = await SupplementLogModel.findOne({
          userId,
          supplementId,
          logDate,
        });
      }
    }

    if (!log) {
      sendSupplementLogNotFound(res);
      return;
    }

    const currentConsumedCount = getSupplementConsumedCount(log);
    if (currentConsumedCount < dailyTargetCount) {
      log.consumedCount = currentConsumedCount + 1;
      log.supplementName = supplement.name;
      log.snapshotDosage = supplement.dosage;
      log.snapshotDailyTargetCount = supplement.dailyTargetCount;
      await log.save();
    }
    await supplementDaysChanged(userId, context.timezone, [logDate], now);

    res.status(200).json({
      success: true,
      data: {
        log: serializeSupplementLog(log.toObject() as SupplementLogRecord),
        xpAwarded: 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function uncheckSupplement(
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

    const context = await getSupplementStackContext(userId);
    if (!context) {
      sendUserNotFound(res);
      return;
    }

    const supplementId = getSupplementRouteId(req);
    if (!supplementId) {
      sendSupplementLogNotFound(res);
      return;
    }

    const now = new Date();
    const localDate = toLocalDate(now, context.timezone);
    const logDate = formatLocalDateKey(localDate);

    const existingLog = await SupplementLogModel.findOne({
      userId,
      supplementId,
      logDate,
    });

    if (!existingLog) {
      sendSupplementLogNotFound(res);
      return;
    }

    const currentConsumedCount = getSupplementConsumedCount(existingLog);

    if (currentConsumedCount <= 1) {
      await existingLog.deleteOne();
    } else {
      existingLog.consumedCount = currentConsumedCount - 1;
      await existingLog.save();
    }
    await supplementDaysChanged(userId, context.timezone, [logDate], now);

    res.status(200).json({
      success: true,
      data: {
        message: 'Supplement progress decremented successfully.',
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteFromStack(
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

    const supplementId = getSupplementRouteId(req);
    const context = await getSupplementStackContext(userId);
    if (!context) {
      sendUserNotFound(res);
      return;
    }

    if (!supplementId) {
      sendSupplementNotFound(res);
      return;
    }

    if (!context.supplementStack.some(item => item.supplementId === supplementId)) {
      sendSupplementNotFound(res);
      return;
    }

    // CP-N1.4a (decisão do Gabriel, 08/12): remover do stack apaga o
    // histórico do suplemento (como antes) e os dias da janela de registro
    // (BACKDATE_MAX_DAYS) que ele tocava passam pelo ponto único de efeitos —
    // um dia que só tinha esse suplemento deixa de ser ativo.
    const now = new Date();
    const todayKey = formatLocalDateKey(toLocalDate(now, context.timezone));
    const windowStart = isLocalDate(todayKey) ? addDays(todayKey, -BACKDATE_MAX_DAYS) : todayKey;
    const touchedDates = (
      await SupplementLogModel.find({ userId, supplementId, logDate: { $gte: windowStart } })
        .select({ logDate: 1 })
        .lean<Array<{ logDate: string }>>()
    )
      .map(row => row.logDate)
      .filter(isLocalDate);

    const [updatedUser] = await Promise.all([
      UserModel.findByIdAndUpdate(
        userId,
        {
          $pull: {
            supplementStack: {
              supplementId,
            },
          },
        },
        {
          new: true,
          runValidators: true,
        }
      )
        .select({ supplementStack: 1 })
        .lean(),
      SupplementLogModel.deleteMany({
        userId,
        supplementId,
      }),
    ]);

    if (!updatedUser) {
      sendUserNotFound(res);
      return;
    }

    if (touchedDates.length > 0) await supplementDaysChanged(userId, context.timezone, touchedDates, now);

    res.status(200).json({
      success: true,
      data: {
        stack: sortByOrder(updatedUser.supplementStack ?? []).map(serializeSupplementItem),
      },
    });
  } catch (err) {
    next(err);
  }
}