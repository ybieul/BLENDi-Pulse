import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { historyQuerySchema, type LocalDate } from '@blendi/shared';
import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel, type IUserSupplement } from '../models/User';
import { ENTITLEMENT_PROJECTION } from '../utils/entitlement.utils';
import { planHistoryWindow } from '../utils/planHistory.utils';
import {
  getSupplementConsumedCount,
  getSupplementDailyTargetCount,
} from '../utils/supplementProgress.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';

interface SupplementHistoryDay {
  date: string;
  checkedSupplements: Array<ReturnType<typeof serializeSupplementItem>>;
  missedSupplements: Array<ReturnType<typeof serializeSupplementItem>>;
  adherenceRate: number;
}

function sendUnauthorized(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 401,
    code: 'auth/unauthorized',
    message: 'Unauthorized.',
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

function getFirstQueryValue(value: unknown): string | undefined {
  const rawValue = Array.isArray(value) ? value[0] : value;

  return typeof rawValue === 'string' ? rawValue : undefined;
}

function coerceHistoryQueryInput(query: Request['query']) {
  const page = getFirstQueryValue(query.page);
  const limit = getFirstQueryValue(query.limit);

  return {
    from: getFirstQueryValue(query.from),
    to: getFirstQueryValue(query.to),
    ...(page !== undefined && { page: Number(page) }),
    ...(limit !== undefined && { limit: Number(limit) }),
  };
}

function getIsoDateKey(value: string): string {
  const date = new Date(value);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getInclusiveDayKeys(from: string, to: string): string[] {
  const dayKeys: string[] = [];
  const current = new Date(`${getIsoDateKey(from)}T00:00:00.000Z`);
  const end = new Date(`${getIsoDateKey(to)}T00:00:00.000Z`);

  while (current.getTime() <= end.getTime()) {
    dayKeys.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dayKeys;
}

function roundToTwoDecimals(value: number): number {
  return Number(value.toFixed(2));
}

function serializeSupplementItem(item: IUserSupplement) {
  return {
    supplementId: item.supplementId,
    name: item.name,
    dosage: item.dosage,
    timing: item.timing,
    isActive: item.isActive,
    order: item.order,
    dailyTargetCount: getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount),
  };
}

export async function getSupplementHistory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = historyQuerySchema.safeParse(coerceHistoryQueryInput(req.query));
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId)
      .select({ timezone: 1, supplementStack: 1, ...ENTITLEMENT_PROJECTION })
      .lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const { from: requestedFrom, to } = parsed.data;
    // CP-N4.1 — o grátis só recebe os dias do plano (o mesmo corte do
    // /nutrition/history); pedido inteiro fora do limite → nenhum dia.
    const window = planHistoryWindow(user, getIsoDateKey(requestedFrom) as LocalDate, new Date());
    const from = `${window.from}T00:00:00.000Z`;
    const activeStack = (user.supplementStack ?? [])
      .filter(item => item.isActive)
      .sort((left, right) => left.order - right.order);
    const activeStackById = new Map(
      activeStack.map(item => [item.supplementId, item] as const)
    );
    // CP-N1.4c — pelo DIA gravado (logDate), não pelo createdAt: o app manda
    // from/to como o dia local em UTC ('YYYY-MM-DDT00:00:00.000Z' e
    // '…T23:59:59.999Z'), como no histórico de água (CP-N1.3).
    const logs = await SupplementLogModel.find({
      userId,
      logDate: {
        $gte: getIsoDateKey(from),
        $lte: getIsoDateKey(to),
      },
    })
      .select({
        supplementId: 1,
        logDate: 1,
        consumedCount: 1,
        supplementName: 1,
        snapshotDosage: 1,
        snapshotDailyTargetCount: 1,
      })
      .sort({ logDate: -1, createdAt: -1 })
      .lean();

    // updateStack (PUT /supplement-stack) faz replace total do array — um
    // suplemento removido some de user.supplementStack sem cascata de exclusão
    // dos SupplementLog já gravados. Sem reconstruir uma entrada sintética a
    // partir do snapshot do próprio log, esses dias "esqueciam" silenciosamente
    // que o suplemento foi tomado, mesmo com o registro intacto no banco.
    const historyStack: IUserSupplement[] = [...activeStack];
    const historyStackById = new Map(activeStackById);

    for (const log of logs) {
      if (historyStackById.has(log.supplementId)) {
        continue;
      }

      if (!log.supplementName || !log.snapshotDosage) {
        // Log legado (anterior ao snapshot, FIX-4 Tarefa 9) de um suplemento
        // que não existe mais no stack atual — sem dado suficiente para
        // reconstruir a meta com segurança, mesmo comportamento de antes.
        continue;
      }

      const removedItem: IUserSupplement = {
        supplementId: log.supplementId,
        name: log.supplementName,
        dosage: log.snapshotDosage,
        dailyTargetCount: log.snapshotDailyTargetCount,
        timing: 'morning',
        isActive: false,
        order: historyStack.length,
      };

      historyStack.push(removedItem);
      historyStackById.set(log.supplementId, removedItem);
    }

    const checkedByDate = new Map<string, Set<string>>();

    for (const log of logs) {
      const supplement = historyStackById.get(log.supplementId);
      if (!supplement) {
        continue;
      }

      // Prefere o snapshot gravado no log (dosagem/meta vigente no momento do
      // registro) — cobre tanto o suplemento removido (só existe via snapshot)
      // quanto o redosado (ainda ativo, mas com dosagem diferente hoje).
      // Sem snapshot (log legado), cai no suplemento atual, como antes.
      const dosage = log.snapshotDosage ?? supplement.dosage;
      const dailyTargetCount = log.snapshotDailyTargetCount ?? supplement.dailyTargetCount;

      if (
        getSupplementConsumedCount(log)
        < getSupplementDailyTargetCount(dosage, dailyTargetCount)
      ) {
        continue;
      }

      if (!checkedByDate.has(log.logDate)) {
        checkedByDate.set(log.logDate, new Set<string>());
      }

      checkedByDate.get(log.logDate)?.add(log.supplementId);
    }

    const history: SupplementHistoryDay[] = [...getInclusiveDayKeys(from, to)]
      .reverse()
      .map(date => {
        const checkedIds = checkedByDate.get(date) ?? new Set<string>();
        const checkedSupplements = historyStack
          .filter(item => checkedIds.has(item.supplementId))
          .map(serializeSupplementItem);
        const missedSupplements = historyStack
          .filter(item => !checkedIds.has(item.supplementId))
          .map(serializeSupplementItem);
        const adherenceRate = historyStack.length === 0
          ? 0
          : roundToTwoDecimals((checkedSupplements.length / historyStack.length) * 100);

        return {
          date,
          checkedSupplements,
          missedSupplements,
          adherenceRate,
        };
      });

    const averageAdherence = history.length === 0
      ? 0
      : roundToTwoDecimals(
        history.reduce((sum, day) => sum + day.adherenceRate, 0) / history.length
      );

    res.status(200).json({
      success: true,
      data: {
        history,
        summary: {
          averageAdherence,
        },
        ...(window.lockedBefore && { lockedBefore: window.lockedBefore }),
      },
    });
  } catch (err) {
    next(err);
  }
}