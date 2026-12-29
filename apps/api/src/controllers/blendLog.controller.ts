import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  createBlendLogSchema,
  historyQuerySchema,
  isLocalDate,
  type LocalDate,
  isStreakEligible,
  resolveBlendEligibilityInstant,
  resolveLoggedAt,
} from '@blendi/shared';
import { BlendLogModel } from '../models/BlendLog';
import { FoodLogModel } from '../models/FoodLog';
import { UserModel, type UserGoal } from '../models/User';
import { updateMissionProgress } from '../services/missionProgress.service';
import { awardBlendXP, mergeXpResults, revokeBlendXPSafely } from '../services/dayGoals.service';
import {
  createBlendWithFoodLog,
  deleteBlendLogForUser,
  findBlendByClientRequestId,
  resolveBlendMealSlot,
  type StoredBlendLog,
} from '../services/blendFoodLog.service';
import { TARGET_USER_FIELDS, ensureDailyTargetSafely, type TargetUser } from '../services/dailyTarget.service';
import { assertDailyCapacity, assertWithinWindow } from '../services/foodLog.service';
import { onDayChangedSafely, type StreakState } from '../services/dayEffects.service';
import { resolveEffectiveStreak, STREAK_READ_FIELDS } from '../utils/streak.utils';
import { ENTITLEMENT_PROJECTION } from '../utils/entitlement.utils';
import { planHistoryWindow } from '../utils/planHistory.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

interface BlendUserContext {
  timezone: string;
  blendCount: number;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
  goal?: UserGoal;
  /**
   * CP-N1.4a — streak efetivo (resolveEffectiveStreak) no instante do pedido:
   * a resposta do reenvio, e a da criação se o recálculo falhar.
   */
  streak: StreakState;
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

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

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

type BlendUserRecord = TargetUser & {
  blendCount?: number;
  currentStreak?: number;
  longestStreak?: number;
  lastStreakDate?: string;
  goal?: UserGoal;
};

async function getBlendUserContext(userId: string, now: Date): Promise<BlendUserContext | null> {
  const user = await UserModel.findById(userId)
    .select({
      ...TARGET_USER_FIELDS,
      ...STREAK_READ_FIELDS,
      blendCount: 1,
      longestStreak: 1,
    })
    .lean<BlendUserRecord>();

  if (!user) {
    return null;
  }

  return {
    timezone: user.timezone,
    blendCount: user.blendCount ?? 0,
    dailyProteinTarget: user.dailyProteinTarget,
    dailyCalorieTarget: user.dailyCalorieTarget,
    goal: user.goal ?? undefined,
    streak: { currentStreak: resolveEffectiveStreak(user, now), longestStreak: user.longestStreak ?? 0 },
    targetUser: user,
  };
}

interface CreateBlendResponseState {
  streak: StreakState;
  blendCount: number;
  xpAwarded: number;
  leveledUp: boolean;
  newLevel: number | null;
}

function pickStreak({ currentStreak, longestStreak }: StreakState): StreakState {
  return { currentStreak, longestStreak };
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
    // currentStreak, longestStreak (mesma posição e chaves de antes).
    ...pickStreak(state.streak),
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
/**
 * Reenvio (200) do mesmo clientRequestId. CP-N2.3: passa também pelo ponto
 * único de efeitos — se a 1ª vez caiu entre gravar e recalcular, o dia e o
 * streak se acertam aqui. Idempotente (dia derivado, XP com chave fixa); a
 * elegibilidade é a GRAVADA no FoodLog do blend. Não repete blendCount, XP
 * do blend nem missão por evento.
 */
async function sendBlendReplay(res: Response, log: StoredBlendLog, user: BlendUserContext, now: Date): Promise<void> {
  let streak: StreakState = user.streak;
  let goals = { xpAwarded: 0, leveledUp: false, newLevel: null as number | null };
  if (log.localDate && isLocalDate(log.localDate)) {
    const foodLog = await FoodLogModel.findOne({ userId: log.userId, blendLogId: log._id })
      .select({ streakEligible: 1 })
      .lean<{ streakEligible?: boolean }>();
    const effects = await onDayChangedSafely({
      userId: log.userId,
      timeZone: user.timezone,
      localDates: [log.localDate],
      now,
      eligibleLocalDate: foodLog && foodLog.streakEligible !== false ? log.localDate : null,
    });
    if (effects) {
      // Mesmo formato da criação (updatedStreak = dayEffects): o resultado
      // inteiro, sem ler o streak à parte (guarda do CP-N1.4a).
      streak = effects;
      // Só não é 0 quando a 1ª vez caiu antes de dar o XP da meta do dia.
      goals = { xpAwarded: effects.goals.xpAwarded, leveledUp: effects.goals.leveledUp, newLevel: effects.goals.newLevel };
    }
  }
  res.status(200).json({
    success: true,
    data: buildCreateBlendResponseData(log, {
      streak,
      blendCount: user.blendCount,
      ...goals,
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
    const now = new Date();
    const user = await getBlendUserContext(userId, now);
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // Fuso corrompido → 400 timezone/invalid (mesmo erro de antes).
    const today = todayLocalDateKey(user.timezone, now);
    const {
      clientRequestId: sentClientRequestId,
      localDate: sentLocalDate,
      portionFraction: sentPortionFraction,
      mealSlot: sentMealSlot,
      completedAt: sentCompletedAt,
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
        await sendBlendReplay(res, existing, user, now);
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

    // CP-N1.4a: decidido agora (o fuso já foi validado pelo `today`).
    // CP-N1.4b: pela hora em que o blend TERMINOU (completedAt), se ela está
    // nas últimas 36 h; senão, agora. Vale para o streak, o XP e as missões.
    const streakEligible = isStreakEligible(
      localDate,
      user.timezone,
      resolveBlendEligibilityInstant(sentCompletedAt, now)
    );
    const { created, blendLog: log } = await createBlendWithFoodLog({
      userId,
      clientRequestId,
      localDate,
      mealSlot,
      portionFraction: sentPortionFraction ?? 1,
      streakEligible,
      // CP-N4.5 — o fim do blend é a hora do toque do registro (Diário e Ritmo).
      loggedAt: resolveLoggedAt(sentCompletedAt, localDate, user.timezone, now),
      blend: blendFields,
    });

    if (!created) {
      // Corrida: outro envio com o mesmo id confirmou primeiro.
      await sendBlendReplay(res, log, user, now);
      return;
    }

    // Meta do dia FORA da transação, em melhor esforço: é idempotente
    // ($setOnInsert), a leitura já cai na meta anterior/atual se faltar, e
    // uma colisão com o primeiro registro manual do dia não pode desfazer o
    // blend.
    await ensureDailyTargetSafely(user.targetUser, localDate, now);

    // ── Efeitos, uma vez só ──
    // CP-N1.4a: o streak sai do ponto único de efeitos (dias com registro).
    // CP-N1.4b: as metas do dia também (dayGoals, pela parte bebida no
    // diário); aqui fica só o XP do blend (chave ligada a ele) e as missões
    // por evento. Blend não elegível (atrasado): nada de XP nem missão.
    const [updatedUser, dayEffects] = await Promise.all([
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
      onDayChangedSafely({
        userId,
        timeZone: user.timezone,
        localDates: [localDate],
        now,
        eligibleLocalDate: streakEligible ? localDate : null,
      }),
    ]);
    // Recálculo falhou (já logado): o streak efetivo que a conta tinha.
    const updatedStreak = dayEffects ?? user.streak;
    const updatedBlendCount = updatedUser?.blendCount ?? user.blendCount + 1;

    const blendXPResult = streakEligible ? await awardBlendXP(userId, user.timezone, localDate, log._id) : null;
    const goals = dayEffects?.goals;
    const { xpAwarded, leveledUp, newLevel } = mergeXpResults([
      ...(blendXPResult ? [blendXPResult] : []),
      ...(goals ? [{ awarded: true, amount: goals.xpAwarded, leveledUp: goals.leveledUp, newLevel: goals.newLevel }] : []),
    ]);

    const fromFavoriteId =
      typeof req.body?.fromFavoriteId === 'string' && req.body.fromFavoriteId.trim().length > 0
        ? req.body.fromFavoriteId
        : undefined;

    // CP-N1.4c (decisão do Gabriel, 08/12): as missões são do dia de HOJE —
    // blend elegível de ontem (fila, até o meio-dia) dá streak e o XP do
    // blend, mas não conclui a missão de hoje.
    if (streakEligible && localDate === today) {
      // makeBlend é aguardado (rollback parcial e cirúrgico do FIX-1B) — é a
      // missão mais provável de ser completada em qualquer blend, e o mobile
      // invalida dailyMissions de forma síncrona e incondicional assim que a
      // resposta chega (handleMissionResponse). Sem aguardar aqui, esse
      // refetch quase sempre vencia a corrida contra o fire-and-forget e
      // mostrava a missão ainda incompleta. As missões de meta já rodaram no
      // dayGoals (aguardadas); makeBlendFromFavorite segue em background.
      await updateMissionProgress(userId, 'makeBlend', user.timezone).catch(err => {
        logger.error('background/task-failed', '[blendLog.controller] updateMissionProgress failed for makeBlend', describeErrorForLog(err));
      });

      if (fromFavoriteId !== undefined) {
        void updateMissionProgress(userId, 'makeBlendFromFavorite', user.timezone).catch(err => {
          logger.error('background/task-failed', '[blendLog.controller] updateMissionProgress failed in background', {
            missionType: 'makeBlendFromFavorite',
            ...describeErrorForLog(err),
          });
        });
      }
    }

    res.status(201).json({
      success: true,
      data: buildCreateBlendResponseData(log, {
        streak: updatedStreak,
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
 * inexistente ou id inválido → 404 'blendLog/not-found'. Não devolve
 * blendCount (decisão do Gabriel). CP-N1.4a: os dias que mudaram passam
 * pelo ponto único de efeitos (o streak é recalculado pelos dias que ainda
 * têm registro), em melhor esforço. CP-N1.4b: tira o XP do blend (só o do
 * blend com localDate, com chave ligada a ele) e o ponto único reconfere as
 * metas do dia (pode tirar XP de meta). CP-N1.5: blend sem localDate não
 * toca dia nenhum (localDates vazio) — o ponto único não roda.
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

    const owner = await UserModel.findById(userId).select({ timezone: 1 }).lean<{ timezone: string }>();
    if (!owner) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: BLEND_LOG_ERROR_CODES.notFound,
        message: 'Blend log not found.',
      });
      return;
    }

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const now = new Date();
    const deleted = await deleteBlendLogForUser(userId, id, { timezone: owner.timezone, now });
    if (!deleted) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: BLEND_LOG_ERROR_CODES.notFound,
        message: 'Blend log not found.',
      });
      return;
    }

    await revokeBlendXPSafely(userId, deleted.blendLocalDate, id);
    if (deleted.localDates.length > 0) {
      await onDayChangedSafely({ userId, timeZone: owner.timezone, localDates: deleted.localDates, now });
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

    // CP-N1.4a: pelo dia GRAVADO no blend (hoje no fuso da conta). CP-N1.5:
    // só por ele — blend sem localDate (dado de teste antigo) não entra.
    const today = todayLocalDateKey(user.timezone, new Date());
    const logs = await BlendLogModel.find({ userId, localDate: today })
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
          // CP-N2.1: null sem nome (antes a chave sumia), como no POST e no /history.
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

    const user = await UserModel.findById(userId)
      .select({ timezone: 1, ...ENTITLEMENT_PROJECTION })
      .lean<{ timezone: string; isPro?: boolean }>();
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // CP-N1.5 — pelo DIA GRAVADO no blend (localDate), não pelo createdAt: o
    // app manda from/to como o dia local em UTC ('YYYY-MM-DDT00:00:00.000Z' e
    // '…T23:59:59.999Z'), como nos históricos de água e de suplementos. Blend
    // sem localDate (dado de teste antigo) fica de fora. Mesmo formato.
    const { from: requestedFrom, to, page, limit } = parsed.data;
    // CP-N4.1 — o grátis só recebe os dias do plano (o mesmo corte do
    // /nutrition/history); pedido inteiro fora do limite → nenhum dia.
    const window = planHistoryWindow(user, getIsoDateKey(requestedFrom) as LocalDate, new Date());
    const from = `${window.from}T00:00:00.000Z`;
    const localDateRange = { $gte: getIsoDateKey(from), $lte: getIsoDateKey(to) };
    const matchQuery = { userId, localDate: localDateRange };

    const [logs, aggregateResult] = await Promise.all([
      BlendLogModel.find(matchQuery)
        .sort({ localDate: -1, createdAt: -1 })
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
            localDate: localDateRange,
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
                  _id: '$localDate',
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