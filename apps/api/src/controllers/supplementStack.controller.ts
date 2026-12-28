import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  SUPPLEMENT_CHECK_REQUEST_IDS_MAX,
  isStreakEligible,
  supplementCheckSchema,
  updateSupplementStackSchema,
  type SupplementCheckInput,
} from '@blendi/shared';
import { SupplementLogModel, type ISupplementLog } from '../models/SupplementLog';
import { UserModel, type IUserSupplement, type IUserSupplementPeriod } from '../models/User';
import { onDayChangedSafely, onTodayChangedSafely } from '../services/dayEffects.service';
import { EMPTY_DAY_GOALS_RESULT } from '../services/dayGoals.service';
import { assertWithinWindow } from '../services/foodLog.service';
import { buildStackChange, ensureStackAddedAt } from '../services/supplementStackHistory.service';
import {
  getSupplementConsumedCount,
  getSupplementDailyTargetCount,
} from '../utils/supplementProgress.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import { toLocalDate, todayLocalDateKey } from '../utils/timezone.utils';

interface SupplementStackContext {
  timezone: string;
  supplementStack: IUserSupplement[];
  supplementStackHistory: IUserSupplementPeriod[];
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
 * CP-N1.4a — ponto único de efeitos depois de um check/uncheck, em
 * melhor esforço. CP-N1.4b: o check passa `eligibleDate` (hoje; o check é
 * sempre elegível) e usa o XP da meta de suplementos na resposta; uncheck
 * não passa (só pode tirar XP). CP-N1.5: a remoção usa onTodayChangedSafely,
 * como o PUT.
 */
async function supplementDaysChanged(
  userId: string,
  timezone: string,
  logDates: readonly string[],
  now: Date,
  eligibleDate: string | null = null
) {
  const effects = await onDayChangedSafely({
    userId,
    timeZone: timezone,
    localDates: logDates,
    now,
    eligibleLocalDate: eligibleDate,
  });
  return effects?.goals ?? EMPTY_DAY_GOALS_RESULT;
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
    .select({ timezone: 1, supplementStack: 1, supplementStackHistory: 1 })
    .lean();

  if (!user) {
    return null;
  }

  return {
    timezone: user.timezone,
    supplementStack: user.supplementStack ?? [],
    supplementStackHistory: user.supplementStackHistory ?? [],
  };
}

// ─── CP-N4.2 — check pela fila offline ───────────────────────────────────────
//
// Corpo opcional { localDate?, clientRequestId? } (supplementCheckSchema).
// • Sem corpo (build antigo): hoje no fuso da conta, como antes.
// • localDate: passa pela janela do diário (assertWithinWindow: o mesmo 400
//   'foodLog/date-out-of-window' da água e da comida).
// • clientRequestId: cada check/uncheck aplicado fica em requestIds do
//   SupplementLog do dia (os SUPPLEMENT_CHECK_REQUEST_IDS_MAX mais novos). O
//   reenvio do mesmo id responde 200 sem mudar a contagem e passa de novo
//   pelo ponto único de efeitos (idempotente, como a água). Uncheck com id e
//   sem registro no dia = nada a desfazer → 200 (o build antigo continua
//   recebendo 404).
// • Elegibilidade: a do dia do registro (isStreakEligible), decidida quando
//   o registro é criado.

type CheckBody = { ok: true; value: SupplementCheckInput } | { ok: false; error: ZodError };

function readCheckBody(req: Request): CheckBody {
  const parsed = supplementCheckSchema.safeParse(req.body ?? {});
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: parsed.error };
}

function withRequestId(ids: readonly string[] | undefined, id: string | undefined): string[] | undefined {
  if (!id) return ids ? [...ids] : undefined;
  return [...(ids ?? []), id].slice(-SUPPLEMENT_CHECK_REQUEST_IDS_MAX);
}

function alreadyApplied(log: Pick<ISupplementLog, 'requestIds'> | null, id: string | undefined): boolean {
  return Boolean(id && log?.requestIds?.includes(id));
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
          // CP-N4.2 — o app não soma duas vezes um check da fila que já chegou.
          ...(log?.requestIds && log.requestIds.length > 0 && { todayRequestIds: [...log.requestIds] }),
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
      .select({ supplementStack: 1, supplementStackHistory: 1, timezone: 1 })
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

    const requested: IUserSupplement[] = parsed.data.map((item, index) => ({
      supplementId: getExistingSupplementId(rawItems[index], existingIds, usedIds) ?? randomUUID(),
      name: item.name,
      dosage: item.dosage,
      dailyTargetCount: getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount),
      timing: item.timing,
      isActive: item.isActive,
      order: index,
    }));

    // CP-N4.2 — quem entrou, saiu, pausou ou voltou (histórico do stack).
    const now = new Date();
    const today = todayLocalDateKey(currentUser.timezone, now);
    const previous = await ensureStackAddedAt(userId, currentUser.supplementStack ?? [], today);
    const change = buildStackChange(previous, currentUser.supplementStackHistory ?? [], requested, today);

    const updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          supplementStack: change.supplementStack,
          supplementStackHistory: change.supplementStackHistory,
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

    // CP-N1.4c (decisão do Gabriel, 08/12): o stack mudou → as metas de HOJE
    // são reconferidas (acrescentar um suplemento pode tirar o XP de
    // suplementos; completar o stack pode dar). Melhor esforço; a resposta
    // não muda de formato.
    await onTodayChangedSafely(userId, currentUser.timezone, now);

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

    const body = readCheckBody(req);
    if (!body.ok) {
      sendValidationError(res, body.error);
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
    const { clientRequestId } = body.value;
    if (body.value.localDate !== undefined) assertWithinWindow(body.value.localDate, context.timezone, now);
    const logDate = body.value.localDate ?? formatLocalDateKey(toLocalDate(now, context.timezone));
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
        const streakEligible = isStreakEligible(logDate, context.timezone, now);
        const createdLog = await SupplementLogModel.create({
          userId,
          supplementId,
          supplementName: supplement.name,
          snapshotDosage: supplement.dosage,
          snapshotDailyTargetCount: supplement.dailyTargetCount,
          logDate,
          consumedCount: 1,
          // CP-N1.4a: elegível pelo dia do registro (sem localDate, hoje → conta).
          streakEligible,
          ...(clientRequestId && { requestIds: [clientRequestId] }),
        });
        // CP-N1.4b: XP e missão da meta (todos os ativos com a dose do dia)
        // saem do ponto único de efeitos.
        const { xpAwarded, leveledUp, newLevel } = await supplementDaysChanged(
          userId,
          context.timezone,
          [logDate],
          now,
          streakEligible ? logDate : null
        );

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

    // CP-N4.2: o reenvio do mesmo id não conta de novo.
    if (!alreadyApplied(log, clientRequestId)) {
      const currentConsumedCount = getSupplementConsumedCount(log);
      if (currentConsumedCount < dailyTargetCount) {
        log.consumedCount = currentConsumedCount + 1;
        log.supplementName = supplement.name;
        log.snapshotDosage = supplement.dosage;
        log.snapshotDailyTargetCount = supplement.dailyTargetCount;
      }
      const requestIds = withRequestId(log.requestIds, clientRequestId);
      if (requestIds) log.requestIds = requestIds;
      await log.save();
    }
    // CP-N1.4b: a segunda dose (ou a seguinte) também pode completar o stack
    // — antes este caminho nunca dava XP. Mesmo formato ({ log, xpAwarded }).
    const goals = await supplementDaysChanged(
      userId,
      context.timezone,
      [logDate],
      now,
      log.streakEligible !== false ? logDate : null
    );

    res.status(200).json({
      success: true,
      data: {
        log: serializeSupplementLog(log.toObject() as SupplementLogRecord),
        xpAwarded: goals.xpAwarded,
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

    const body = readCheckBody(req);
    if (!body.ok) {
      sendValidationError(res, body.error);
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
    const { clientRequestId } = body.value;
    if (body.value.localDate !== undefined) assertWithinWindow(body.value.localDate, context.timezone, now);
    const logDate = body.value.localDate ?? formatLocalDateKey(toLocalDate(now, context.timezone));

    const existingLog = await SupplementLogModel.findOne({
      userId,
      supplementId,
      logDate,
    });

    if (!existingLog && !clientRequestId) {
      sendSupplementLogNotFound(res);
      return;
    }

    if (existingLog && !alreadyApplied(existingLog, clientRequestId)) {
      const currentConsumedCount = getSupplementConsumedCount(existingLog);

      if (currentConsumedCount <= 1) {
        await existingLog.deleteOne();
      } else {
        existingLog.consumedCount = currentConsumedCount - 1;
        const requestIds = withRequestId(existingLog.requestIds, clientRequestId);
        if (requestIds) existingLog.requestIds = requestIds;
        await existingLog.save();
      }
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

    // CP-N1.5 (decisão do Gabriel, 09/12): remover do stack NÃO apaga o
    // histórico — os SupplementLog ficam e continuam contando para o
    // histórico, os dias ativos e o relatório (pelo snapshot de cada
    // registro); o suplemento só sai do "planejado" dali em diante. Nenhum
    // dia deixa de ser ativo, então só HOJE passa pelo ponto único (é mudança
    // de stack, como no PUT: o stack pode ter ficado completo e dar o XP de
    // suplementos).
    // CP-N4.2 — o período dele no stack fecha hoje (histórico do stack).
    const now = new Date();
    const today = todayLocalDateKey(context.timezone, now);
    const previous = await ensureStackAddedAt(userId, context.supplementStack, today);
    const change = buildStackChange(
      previous,
      context.supplementStackHistory,
      previous.filter(item => item.supplementId !== supplementId),
      today
    );
    const updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          supplementStack: change.supplementStack,
          supplementStackHistory: change.supplementStackHistory,
        },
      },
      { new: true, runValidators: true }
    )
      .select({ supplementStack: 1 })
      .lean();

    if (!updatedUser) {
      sendUserNotFound(res);
      return;
    }

    await onTodayChangedSafely(userId, context.timezone, now);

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