import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { XP_EVENTS, createBlendLogSchema, diffDays, historyQuerySchema } from '@blendi/shared';
import { BlendLogModel } from '../models/BlendLog';
import { UserModel, type UserGoal } from '../models/User';
import { awardXP, type AwardXPResult } from '../services/xp.service';
import { updateMissionProgress } from '../services/missionProgress.service';
import {
  createBlendWithFoodLog,
  deleteBlendLogForUser,
  findBlendByClientRequestId,
  resolveBlendMealSlot,
  type StoredBlendLog,
} from '../services/blendFoodLog.service';
import { TARGET_USER_FIELDS, ensureDailyTargetSafely, type TargetUser } from '../services/dailyTarget.service';
import { assertDailyCapacity, assertWithinWindow } from '../services/foodLog.service';
import {
  getMidnightUTC,
  toLocalDateKey,
  todayLocalDateKey,
  toUTC,
} from '../utils/timezone.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import {
  getCalorieGoalXpRange,
  isWithinCalorieGoalXpRange,
  type CalorieGoalXpRange,
} from '../utils/weightLossGoal.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

interface BlendUserContext {
  timezone: string;
  blendCount: number;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
  goal?: UserGoal;
  /** CP-N1.2 — estado atual, para a resposta do reenvio. */
  currentStreak: number;
  longestStreak: number;
  /** CP-N1.2 — metas da conta, para a meta do dia (DailyTarget). */
  targetUser: TargetUser;
}

/** CP-N1.2 — códigos de erro das rotas de blend. */
export const BLEND_LOG_ERROR_CODES = {
  notFound: 'blendLog/not-found',
} as const;

interface BlendHistorySummary {
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalCalories: number;
  blendCount: number;
  averageDailyProtein: number;
  averageDailyCalories: number;
}

interface BlendHistoryDailyBreakdownItem {
  date: string;
  count: number;
  protein: number;
  carbs: number;
  calories: number;
}

interface BlendGoalAggregateResult {
  total: number;
}

interface BlendGoalXPOutcome {
  goalHit: boolean;
  xpResult: AwardXPResult;
}

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const DAILY_BLEND_GOAL_XP_AMOUNTS = {
  proteinGoal: XP_EVENTS.proteinGoal,
  calorieGoal: XP_EVENTS.calorieGoal,
} as const;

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

function buildLocalDayUtcRange(from: string, to: string, timezone: string): {
  startAt: Date;
  endAtExclusive: Date;
} {
  const fromDate = new Date(from);
  const toDate = new Date(to);

  const startAt = toUTC(
    new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate(), 0, 0, 0)),
    timezone
  );

  const endAtExclusive = toUTC(
    new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate() + 1, 0, 0, 0)),
    timezone
  );

  return {
    startAt,
    endAtExclusive,
  };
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

// CP-N0.3a (achado A1 do CP-N0.3): a versão anterior tirava 1 dia de uma
// "data local codificada em UTC" e a tratava como instante, convertendo o
// fuso duas vezes — em SP, blend entre 00:00 e 02:59 zerava o streak e blend
// de anteontem contava como seguido. Agora compara os dias de calendário.
export function isPreviousDayInTimezone(previousDate: Date, currentDate: Date, timezone: string): boolean {
  return diffDays(toLocalDateKey(previousDate, timezone), toLocalDateKey(currentDate, timezone)) === 1;
}

export function isSameLocalDayInTimezone(dateA: Date, dateB: Date, timezone: string): boolean {
  return toLocalDateKey(dateA, timezone) === toLocalDateKey(dateB, timezone);
}

async function getBlendUserContext(userId: string): Promise<BlendUserContext | null> {
  const user = await UserModel.findById(userId)
    .select({
      ...TARGET_USER_FIELDS,
      blendCount: 1,
      currentStreak: 1,
      longestStreak: 1,
    })
    .lean<TargetUser & { blendCount?: number; currentStreak?: number; longestStreak?: number; goal?: UserGoal }>();

  if (!user) {
    return null;
  }

  return {
    timezone: user.timezone,
    blendCount: user.blendCount ?? 0,
    dailyProteinTarget: user.dailyProteinTarget,
    dailyCalorieTarget: user.dailyCalorieTarget,
    goal: user.goal ?? undefined,
    currentStreak: user.currentStreak ?? 0,
    longestStreak: user.longestStreak ?? 0,
    targetUser: user,
  };
}

function createSkippedXPResult(): AwardXPResult {
  return {
    awarded: false,
    amount: 0,
    newTotalXP: 0,
    leveledUp: false,
    newLevel: null,
  };
}

async function awardDailyBlendGoalXP(
  userId: string,
  timezone: string,
  startOfDay: Date,
  target: number,
  xpType: keyof typeof DAILY_BLEND_GOAL_XP_AMOUNTS,
  metricField: 'protein' | 'calories',
  // Teto opcional (CP-1.1.9): sem ele, como antes, basta chegar à meta.
  range: CalorieGoalXpRange = { min: target }
): Promise<BlendGoalXPOutcome> {
  if (target <= 0 || DAILY_BLEND_GOAL_XP_AMOUNTS[xpType] <= 0) {
    return {
      goalHit: false,
      xpResult: createSkippedXPResult(),
    };
  }

  const [aggregate] = await BlendLogModel.aggregate<BlendGoalAggregateResult>([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        createdAt: {
          $gte: startOfDay,
        },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: `$${metricField}` },
      },
    },
    {
      $project: {
        _id: 0,
        total: 1,
      },
    },
  ]);

  if (!isWithinCalorieGoalXpRange(aggregate?.total ?? 0, range)) {
    return {
      goalHit: false,
      xpResult: createSkippedXPResult(),
    };
  }

  return {
    goalHit: true,
    xpResult: await awardXP(userId, xpType, timezone),
  };
}

export async function updateCurrentStreak(
  userId: string,
  currentCreatedAt: Date,
  timezone: string
): Promise<{ currentStreak: number; longestStreak: number }> {
  const previousLog = await BlendLogModel.findOne({
    userId,
    createdAt: { $lt: currentCreatedAt },
  })
    .sort({ createdAt: -1 })
    .select({ createdAt: 1 })
    .lean();

  const isSameDay = previousLog
    ? isSameLocalDayInTimezone(previousLog.createdAt, currentCreatedAt, timezone)
    : false;
  const isPreviousDay = previousLog
    ? isPreviousDayInTimezone(previousLog.createdAt, currentCreatedAt, timezone)
    : false;

  let updatedUser: { currentStreak?: number; longestStreak?: number } | null;

  if (isSameDay) {
    // Já há blend hoje: só garante o piso de 1, nunca reduz. $max é idempotente
    // e seguro sob concorrência sem precisar reler o valor atual antes de escrever.
    updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      {
        $max: {
          currentStreak: 1,
          longestStreak: 1,
        },
      },
      { new: true }
    )
      .select({ currentStreak: 1, longestStreak: 1 })
      .lean();
  } else if (isPreviousDay) {
    // Sequência contínua: $inc é atômico (sem lost update). longestStreak
    // referencia o currentStreak já incrementado dentro do próprio pipeline
    // de update — não depende de um valor lido antes da escrita.
    updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      [
        {
          $set: {
            currentStreak: { $add: ['$currentStreak', 1] },
          },
        },
        {
          $set: {
            longestStreak: { $max: ['$longestStreak', '$currentStreak'] },
          },
        },
      ],
      { new: true }
    )
      .select({ currentStreak: 1, longestStreak: 1 })
      .lean();
  } else {
    // Gap: reset para 1 é idempotente sob concorrência.
    updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          currentStreak: 1,
        },
        $max: {
          longestStreak: 1,
        },
      },
      { new: true }
    )
      .select({ currentStreak: 1, longestStreak: 1 })
      .lean();
  }

  return {
    currentStreak: updatedUser?.currentStreak ?? 1,
    longestStreak: updatedUser?.longestStreak ?? 1,
  };
}

interface CreateBlendResponseState {
  currentStreak: number;
  longestStreak: number;
  blendCount: number;
  xpAwarded: number;
  leveledUp: boolean;
  newLevel: number | null;
}

/** Corpo do 201 da criação — e do 200 do reenvio (mesmo formato). */
function buildCreateBlendResponseData(log: StoredBlendLog, state: CreateBlendResponseState) {
  return {
    log: {
      id: String(log._id),
      recipeName: log.recipeName ?? null,
      protein: log.protein,
      carbs: log.carbs,
      fat: log.fat,
      calories: log.calories,
      blendiModel: log.blendiModel,
      durationSeconds: log.durationSeconds,
      rating: log.rating,
      createdAt: log.createdAt,
    },
    currentStreak: state.currentStreak,
    longestStreak: state.longestStreak,
    blendCount: state.blendCount,
    xpAwarded: state.xpAwarded,
    leveledUp: state.leveledUp,
    newLevel: state.newLevel,
    totalBlends: state.blendCount,
  };
}

/**
 * CP-N1.2 — Reenvio do mesmo clientRequestId: 200 com o blend já gravado e o
 * estado atual da conta. Nada de blendCount, streak, XP nem missões (já
 * rodaram no primeiro envio): xpAwarded 0, sem subir de nível.
 */
function sendBlendReplay(res: Response, log: StoredBlendLog, user: BlendUserContext): void {
  res.status(200).json({
    success: true,
    data: buildCreateBlendResponseData(log, {
      currentStreak: user.currentStreak,
      longestStreak: user.longestStreak,
      blendCount: user.blendCount,
      xpAwarded: 0,
      leveledUp: false,
      newLevel: null,
    }),
  });
}

export async function createBlendLog(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createBlendLogSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    // CP-N1.2: o contexto vem ANTES de gravar (fuso da conta para o dia e a
    // refeição, metas para o DailyTarget). Antes rodava em paralelo com a
    // criação, e um usuário sumido deixava um blend órfão para apagar.
    const user = await getBlendUserContext(userId);
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const now = new Date();
    // Fuso corrompido → 400 timezone/invalid (mesmo erro de antes).
    const today = todayLocalDateKey(user.timezone, now);
    const {
      clientRequestId: sentClientRequestId,
      localDate: sentLocalDate,
      portionFraction: sentPortionFraction,
      mealSlot: sentMealSlot,
      fromFavoriteId: _fromFavoriteId,
      ...blendFields
    } = parsed.data;

    // Idempotência ANTES de tudo (inclusive da janela e do teto): a resposta
    // do primeiro envio pode ter se perdido e o reenvio chegar depois da
    // meia-noite, ou com o dia já cheio.
    let clientRequestId = sentClientRequestId;
    if (clientRequestId) {
      const existing = await findBlendByClientRequestId(userId, clientRequestId);
      if (existing) {
        sendBlendReplay(res, existing, user);
        return;
      }
    } else {
      // Build antigo (decisão 3 do Gabriel): id do servidor, sem proteção
      // contra duplicar. Só a contagem no log.
      clientRequestId = randomUUID();
      logger.debug('blend/missing-client-id', '[blendLog.controller] blend without clientRequestId (old build)');
    }

    const localDate = sentLocalDate ?? today;
    if (sentLocalDate) assertWithinWindow(sentLocalDate, user.timezone, now);
    // CP-N1.2a: a refeição da hora em que o blend TERMINOU, calculada pelo
    // app (vale também para o blend que passou pela fila). Build antigo sem
    // o campo: hora do envio, 'other' quando o dia não é hoje.
    const mealSlot = sentMealSlot ?? resolveBlendMealSlot(localDate, user.timezone, now);
    await assertDailyCapacity(userId, localDate);

    const { created, blendLog: log } = await createBlendWithFoodLog({
      userId,
      clientRequestId,
      localDate,
      mealSlot,
      portionFraction: sentPortionFraction ?? 1,
      blend: blendFields,
    });

    if (!created) {
      // Corrida: outro envio com o mesmo id confirmou primeiro.
      sendBlendReplay(res, log, user);
      return;
    }

    // Meta do dia FORA da transação, em melhor esforço: é idempotente
    // ($setOnInsert), a leitura já cai na meta anterior/atual se faltar, e
    // uma colisão com o primeiro registro manual do dia não pode desfazer o
    // blend.
    await ensureDailyTargetSafely(user.targetUser, localDate, now);

    // ── Efeitos de sempre, uma vez só (regras inalteradas até o CP-N1.4) ──
    const [updatedUser, updatedStreaks] = await Promise.all([
      UserModel.findByIdAndUpdate(
        userId,
        {
          $inc: {
            blendCount: 1,
          },
        },
        {
          new: true,
        }
      )
        .select({ blendCount: 1 })
        .lean(),
      updateCurrentStreak(userId, log.createdAt, user.timezone),
    ]);

    const updatedBlendCount = updatedUser?.blendCount ?? user.blendCount + 1;
    const startOfDay = getMidnightUTC(user.timezone);
    const [blendXPResult, proteinGoalXPOutcome, calorieGoalXPOutcome] = await Promise.all([
      awardXP(userId, 'blend', user.timezone),
      awardDailyBlendGoalXP(
        userId,
        user.timezone,
        startOfDay,
        user.dailyProteinTarget,
        'proteinGoal',
        'protein'
      ),
      awardDailyBlendGoalXP(
        userId,
        user.timezone,
        startOfDay,
        user.dailyCalorieTarget,
        'calorieGoal',
        'calories',
        // WeightLoss: só entre 90% e 100% da meta (não premia passar dela).
        getCalorieGoalXpRange(user.goal, user.dailyCalorieTarget)
      ),
    ]);
    const xpResults = [blendXPResult, proteinGoalXPOutcome.xpResult, calorieGoalXPOutcome.xpResult];
    const fromFavoriteId =
      typeof req.body?.fromFavoriteId === 'string' && req.body.fromFavoriteId.trim().length > 0
        ? req.body.fromFavoriteId
        : undefined;

    // makeBlend é aguardado (rollback parcial e cirúrgico do FIX-1B) — é a
    // missão mais provável de ser completada em qualquer blend, e o mobile
    // invalida dailyMissions de forma síncrona e incondicional assim que a
    // resposta chega (handleMissionResponse). Sem aguardar aqui, esse refetch
    // quase sempre vencia a corrida contra o fire-and-forget e mostrava a
    // missão ainda incompleta. As demais missões condicionais (menos prováveis
    // neste blend específico) continuam em background — não há motivo pra a
    // requisição esperar por todas as cadeias de findOrCreate+increment+
    // reconcile de bônus só pra cobrir os casos menos comuns.
    await updateMissionProgress(userId, 'makeBlend', user.timezone).catch(err => {
      logger.error('background/task-failed', '[blendLog.controller] updateMissionProgress failed for makeBlend', describeErrorForLog(err));
    });

    const backgroundMissionTypesToUpdate: string[] = [
      ...(proteinGoalXPOutcome.goalHit ? ['hitProteinGoal'] : []),
      ...(calorieGoalXPOutcome.goalHit ? ['hitCalorieGoal'] : []),
      ...(fromFavoriteId !== undefined ? ['makeBlendFromFavorite'] : []),
    ];

    for (const missionType of backgroundMissionTypesToUpdate) {
      void updateMissionProgress(userId, missionType, user.timezone).catch(err => {
        logger.error('background/task-failed', '[blendLog.controller] updateMissionProgress failed in background', {
          missionType,
          ...describeErrorForLog(err),
        });
      });
    }

    const xpAwarded = xpResults
      .filter(result => result.awarded)
      .reduce((sum, result) => sum + result.amount, 0);
    const leveledUp = xpResults.some(result => result.leveledUp);
    const newLevel = xpResults.reduce<number | null>(
      (highestLevel, result) => {
        if (result.newLevel === null) {
          return highestLevel;
        }

        return highestLevel === null ? result.newLevel : Math.max(highestLevel, result.newLevel);
      },
      null
    );

    res.status(201).json({
      success: true,
      data: buildCreateBlendResponseData(log, {
        currentStreak: updatedStreaks.currentStreak,
        longestStreak: updatedStreaks.longestStreak,
        blendCount: updatedBlendCount,
        xpAwarded,
        leveledUp,
        newLevel,
      }),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * CP-N1.2 — DELETE /blend-logs/:id: apaga o blend do próprio usuário e o
 * registro dele no diário, na mesma transação. 204; de outra pessoa,
 * inexistente ou id inválido → 404 'blendLog/not-found'. Não devolve XP,
 * streak nem blendCount (decisão do Gabriel até o CP-N1.4).
 */
export async function deleteBlendLog(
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

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const deleted = await deleteBlendLogForUser(userId, id);
    if (!deleted) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: BLEND_LOG_ERROR_CODES.notFound,
        message: 'Blend log not found.',
      });
      return;
    }

    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function getTodayLogs(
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

    const user = await UserModel.findById(userId).select({ timezone: 1 }).lean();
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const startOfDay = getMidnightUTC(user.timezone);
    const logs = await BlendLogModel.find({
      userId,
      createdAt: { $gte: startOfDay },
    })
      .sort({ createdAt: -1 })
      .lean();

    const totals = logs.reduce(
      (acc, log) => ({
        totalProtein: acc.totalProtein + log.protein,
        totalCarbs: acc.totalCarbs + log.carbs,
        totalCalories: acc.totalCalories + log.calories,
      }),
      {
        totalProtein: 0,
        totalCarbs: 0,
        totalCalories: 0,
      }
    );

    res.status(200).json({
      success: true,
      data: {
        totalProtein: totals.totalProtein,
        totalCarbs: totals.totalCarbs,
        totalCalories: totals.totalCalories,
        blendCount: logs.length,
        logs: logs.map(log => ({
          id: String(log._id),
          recipeName: log.recipeName,
          protein: log.protein,
          carbs: log.carbs,
          fat: log.fat,
          calories: log.calories,
          blendiModel: log.blendiModel,
          durationSeconds: log.durationSeconds,
          rating: log.rating,
          createdAt: log.createdAt,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getBlendHistory(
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

    const user = await UserModel.findById(userId).select({ timezone: 1 }).lean();
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    const { from, to, page, limit } = parsed.data;
    const { startAt, endAtExclusive } = buildLocalDayUtcRange(from, to, user.timezone);
    const matchQuery = {
      userId,
      createdAt: {
        $gte: startAt,
        $lt: endAtExclusive,
      },
    };

    const [logs, aggregateResult] = await Promise.all([
      BlendLogModel.find(matchQuery)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      BlendLogModel.aggregate<{
        summary: Array<{
          totalProtein: number;
          totalCarbs: number;
          totalFat: number;
          totalCalories: number;
          blendCount: number;
        }>;
        dailyBreakdown: BlendHistoryDailyBreakdownItem[];
        total: Array<{ count: number }>;
      }>([
        {
          $match: {
            userId: new mongoose.Types.ObjectId(userId),
            createdAt: {
              $gte: startAt,
              $lt: endAtExclusive,
            },
          },
        },
        {
          $addFields: {
            logDate: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$createdAt',
                timezone: user.timezone,
              },
            },
          },
        },
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  totalProtein: { $sum: '$protein' },
                  totalCarbs: { $sum: '$carbs' },
                  totalFat: { $sum: '$fat' },
                  totalCalories: { $sum: '$calories' },
                  blendCount: { $sum: 1 },
                },
              },
              {
                $project: {
                  _id: 0,
                  totalProtein: 1,
                  totalCarbs: 1,
                  totalFat: 1,
                  totalCalories: 1,
                  blendCount: 1,
                },
              },
            ],
            dailyBreakdown: [
              {
                $group: {
                  _id: '$logDate',
                  count: { $sum: 1 },
                  protein: { $sum: '$protein' },
                  carbs: { $sum: '$carbs' },
                  calories: { $sum: '$calories' },
                },
              },
              { $sort: { _id: -1 } },
              {
                $project: {
                  _id: 0,
                  date: '$_id',
                  count: 1,
                  protein: 1,
                  carbs: 1,
                  calories: 1,
                },
              },
            ],
            total: [{ $count: 'count' }],
          },
        },
      ]),
    ]);

    const aggregate = aggregateResult[0];
    const total = aggregate?.total[0]?.count ?? 0;
    const dayKeys = getInclusiveDayKeys(from, to);
    const dailyBreakdownMap = new Map(
      (aggregate?.dailyBreakdown ?? []).map(item => [item.date, item])
    );
    const dailyBreakdown = [...dayKeys]
      .reverse()
      .map(date => dailyBreakdownMap.get(date) ?? {
        date,
        count: 0,
        protein: 0,
        carbs: 0,
        calories: 0,
      });

    const totals = aggregate?.summary[0] ?? {
      totalProtein: 0,
      totalCarbs: 0,
      totalFat: 0,
      totalCalories: 0,
      blendCount: 0,
    };
    const totalDays = Math.max(
      1,
      Math.floor(
        (new Date(`${getIsoDateKey(to)}T00:00:00.000Z`).getTime()
          - new Date(`${getIsoDateKey(from)}T00:00:00.000Z`).getTime()) / MILLISECONDS_PER_DAY
      ) + 1
    );
    const summary: BlendHistorySummary = {
      ...totals,
      averageDailyProtein: roundToTwoDecimals(totals.totalProtein / totalDays),
      averageDailyCalories: roundToTwoDecimals(totals.totalCalories / totalDays),
    };

    res.status(200).json({
      success: true,
      data: {
        logs: logs.map(log => ({
          id: String(log._id),
          recipeName: log.recipeName ?? null,
          protein: log.protein,
          carbs: log.carbs,
          fat: log.fat,
          calories: log.calories,
          blendiModel: log.blendiModel,
          durationSeconds: log.durationSeconds,
          rating: log.rating,
          createdAt: log.createdAt,
        })),
        summary,
        dailyBreakdown,
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}