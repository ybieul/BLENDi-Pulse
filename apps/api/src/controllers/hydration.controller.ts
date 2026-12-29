// apps/api/src/controllers/hydration.controller.ts
// Água: POST /hydration-logs, GET /today e GET /history.
//
// CP-N1.3 — Água no diário (regras em services/hydration.service.ts):
// • POST aceita clientRequestId e localDate (opcionais; build antigo manda só
//   amountMl). Reenvio do mesmo id → 200 com o registro existente, sem XP nem
//   missão de novo. localDate fora da janela → 400 'foodLog/date-out-of-window'.
// • CP-N1.4b: XP e missão da meta de água vêm do ponto único de efeitos
//   (dayGoals, pelo dia inteiro e só registros elegíveis); xpAwarded = XP
//   ganho nesta ação.
// • /today e /history somam pelo localDate GRAVADO (sem conta de fuso aqui).
// • Formatos de resposta iguais aos de antes.
// • CP-N2.1: DELETE /hydration-logs/:id (204; só o dono — o resto 404) passa
//   pelo ponto único de efeitos com o dia gravado do registro: XP da meta de
//   água, missão e streak se recalculam como em qualquer exclusão.

import {
  effectiveLoggedAt,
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
  deleteHydrationLog,
  findHydrationLogsForDay,
  sumHydrationByDay,
  type StoredHydrationLog,
} from '../services/hydration.service';
import { onDayChangedSafely } from '../services/dayEffects.service';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { planHistoryWindow } from '../utils/planHistory.utils';
import { loadTargetUser } from './nutrition.controller';

interface HydrationLogResponseItem {
  id: string;
  amountMl: number;
  createdAt: Date;
  /** CP-N4.5 — a hora que vale (toque aceito, senão createdAt). */
  loggedAt: Date;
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
  return { id: String(log._id), amountMl: log.amountMl, createdAt: log.createdAt, loggedAt: effectiveLoggedAt(log) };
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

    const goalMl = hydrationGoalMl(user);
    const now = new Date();
    const result = await createHydrationLog(user, parsed.data, now);
    let xpAwarded = 0;
    let leveledUp = false;
    let newLevel: number | null = null;
    // CP-N1.4a: só gravação nova passa pelo ponto único (o reenvio não, e
    // não repete XP nem missão). CP-N1.4b: as metas do dia do registro (não
    // só de hoje) saem de lá; só registro elegível dá XP/missão.
    // CP-N2.3: o reenvio (200) também passa pelo ponto único — se a 1ª vez
    // caiu entre gravar e recalcular, o dia se acerta aqui. Idempotente (dia
    // derivado, XP com chave fixa do dia); elegibilidade = a GRAVADA.
    if (result.log.localDate) {
      const { localDate } = result.log;
      const effects = await onDayChangedSafely({
        userId: user._id,
        timeZone: user.timezone,
        localDates: [localDate],
        now,
        eligibleLocalDate: result.log.streakEligible !== false ? localDate : null,
      });
      if (effects) ({ xpAwarded, leveledUp, newLevel } = effects.goals);
    }
    const summary = await getDaySummary(user, result.today);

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
    // com o localDate gravado. CP-N4.1 — o grátis só recebe os dias do plano
    // (planHistoryWindow, o mesmo corte do /nutrition/history).
    const window = planHistoryWindow(user, getIsoDateKey(from) as LocalDate, new Date());
    const fromKey = window.from;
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
    const dayKeys = getInclusiveDayKeys(`${fromKey}T00:00:00.000Z`, to);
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
        ...(window.lockedBefore && { lockedBefore: window.lockedBefore }),
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * CP-N2.1 — DELETE /hydration-logs/:id → 204 sem corpo. Sem janela de datas
 * (a mesma regra do DELETE /food-logs): apagar um registro antigo só pode
 * TIRAR — o ponto único roda sem dia elegível, então nada dá XP.
 */
export async function deleteWater(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const now = new Date();
    const { localDate } = await deleteHydrationLog(user, id, now);
    if (localDate) {
      await onDayChangedSafely({ userId: user._id, timeZone: user.timezone, localDates: [localDate], now });
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
