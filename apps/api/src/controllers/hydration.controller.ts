// apps/api/src/controllers/hydration.controller.ts
// Água: POST /hydration-logs, GET /today e GET /history.
//
// CP-N1.3 — Água no diário (regras em services/hydration.service.ts):
// • POST aceita clientRequestId e localDate (opcionais; build antigo manda só
//   amountMl). Reenvio do mesmo id → 200 com o registro existente, sem XP nem
//   missão de novo. localDate fora da janela → 400 'foodLog/date-out-of-window'.
// • /today e /history somam pelo localDate GRAVADO (sem conta de fuso aqui).
// • Formatos de resposta iguais aos de antes.

import {
  createHydrationLogSchema,
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  historyQuerySchema,
  type LocalDate,
} from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { HydrationLogModel } from '../models/HydrationLog';
import type { TargetUser } from '../services/dailyTarget.service';
import {
  createHydrationLog,
  findHydrationLogsForDay,
  sumHydrationByDay,
  type StoredHydrationLog,
} from '../services/hydration.service';
import { onDayChangedSafely } from '../services/dayEffects.service';
import { updateMissionProgress } from '../services/missionProgress.service';
import { awardXP } from '../services/xp.service';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { loadTargetUser } from './nutrition.controller';

interface HydrationLogResponseItem {
  id: string;
  amountMl: number;
  createdAt: Date;
}

interface HydrationHistoryDailyBreakdownItem {
  date: string;
  totalMl: number;
}

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

function sendInvalidAmountMl(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    errors: [
      {
        field: 'amountMl',
        message: 'errors.validation.integer',
      },
    ],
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

/** Meta de água do perfil (o padrão do shared quando a conta não tem). */
function hydrationGoalMl(user: TargetUser): number {
  return typeof user.dailyHydrationTarget === 'number' ? user.dailyHydrationTarget : DEFAULT_DAILY_HYDRATION_TARGET_ML;
}

function toResponseItem(log: StoredHydrationLog): HydrationLogResponseItem {
  return { id: String(log._id), amountMl: log.amountMl, createdAt: log.createdAt };
}

/** Erro de validação do POST: amountMl mantém a resposta de antes; o resto, campo + chave. */
function sendCreateValidationError(res: Response, err: ZodError): void {
  if (err.issues.some(issue => issue.path[0] === 'amountMl')) {
    sendInvalidAmountMl(res);
    return;
  }
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    // Só o caminho e a chave de i18n: nunca o valor enviado.
    errors: err.issues.map(issue => ({ field: issue.path.join('.') || 'root', message: issue.message })),
  });
}

async function getDaySummary(user: TargetUser, localDate: LocalDate): Promise<{
  totalMl: number;
  logs: HydrationLogResponseItem[];
}> {
  const logs = await findHydrationLogsForDay(user._id, localDate);
  return {
    totalMl: logs.reduce((sum, log) => sum + log.amountMl, 0),
    logs: logs.map(toResponseItem),
  };
}

export async function logWater(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createHydrationLogSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendCreateValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const userId = String(user._id);
    const goalMl = hydrationGoalMl(user);
    const now = new Date();
    const result = await createHydrationLog(user, parsed.data, now);
    // CP-N1.4a: só gravação nova passa pelo ponto único (o reenvio não).
    if (result.created && result.log.localDate) {
      await onDayChangedSafely({ userId: user._id, timeZone: user.timezone, localDates: [result.log.localDate], now });
    }
    const summary = await getDaySummary(user, result.today);
    let xpAwarded = 0;
    let leveledUp = false;
    let newLevel: number | null = null;

    // Efeitos só quando gravou agora e o registro é de HOJE: reenvio não
    // repete nada, e água de um dia passado não mexe na meta de hoje.
    const countsForToday = result.created && result.log.localDate === result.today;
    if (countsForToday && summary.totalMl >= goalMl) {
      // Aguarda o resultado real do award em vez de decidir xpAwarded por uma
      // pré-checagem de existência: awardXP já é idempotente via índice único
      // do XPLog (result.awarded=false em duplicata), então usar o resultado
      // real elimina a janela de corrida em que duas requisições quase
      // simultâneas viam "ainda não premiado" e as duas reportavam XP > 0.
      const xpResult = await awardXP(userId, 'hydrationGoal', user.timezone);
      xpAwarded = xpResult.awarded ? xpResult.amount : 0;
      leveledUp = xpResult.leveledUp;
      newLevel = xpResult.newLevel;

      Promise.resolve()
        .then(() => updateMissionProgress(userId, 'hitHydrationGoal', user.timezone))
        .catch(err => logger.error('background/task-failed', 'Mission update failed:', describeErrorForLog(err)));
    }

    res.status(result.created ? 201 : 200).json({
      success: true,
      data: {
        log: toResponseItem(result.log),
        totalMl: summary.totalMl,
        goalMl,
        xpAwarded,
        leveledUp,
        newLevel,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getTodayHydration(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const summary = await getDaySummary(user, todayLocalDateKey(user.timezone, new Date()));

    res.status(200).json({
      success: true,
      data: {
        totalMl: summary.totalMl,
        goalMl: hydrationGoalMl(user),
        logs: summary.logs,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getHydrationHistory(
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

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const { from, to, page, limit } = parsed.data;
    // Mesmos dias de antes (a parte de data de from/to), agora comparados
    // com o localDate gravado.
    const fromKey = getIsoDateKey(from) as LocalDate;
    const toKey = getIsoDateKey(to) as LocalDate;
    const matchQuery = { userId: user._id, localDate: { $gte: fromKey, $lte: toKey } };

    const [logs, total, totalsByDay] = await Promise.all([
      HydrationLogModel.find(matchQuery)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<StoredHydrationLog[]>(),
      HydrationLogModel.countDocuments(matchQuery),
      sumHydrationByDay(user._id, fromKey, toKey),
    ]);

    const totalMl = [...totalsByDay.values()].reduce((sum, value) => sum + value, 0);
    const dayKeys = getInclusiveDayKeys(from, to);
    const dailyBreakdown: HydrationHistoryDailyBreakdownItem[] = [...dayKeys]
      .reverse()
      .map(date => ({ date, totalMl: totalsByDay.get(date) ?? 0 }));
    const totalDays = Math.max(
      1,
      Math.floor(
        (new Date(`${toKey}T00:00:00.000Z`).getTime()
          - new Date(`${fromKey}T00:00:00.000Z`).getTime()) / MILLISECONDS_PER_DAY
      ) + 1
    );

    res.status(200).json({
      success: true,
      data: {
        logs: logs.map(toResponseItem),
        summary: {
          totalMl,
          averageDailyMl: roundToTwoDecimals(totalMl / totalDays),
        },
        dailyBreakdown,
        dailyHydrationTarget: hydrationGoalMl(user),
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}
