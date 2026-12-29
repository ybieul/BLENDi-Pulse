// CP-N4.4 — Relatório semanal no redesign:
// • grátis (decisão 4): a resposta leva só a capa e a Nutrição por dia; os
//   dados das outras seções NÃO saem (corte aqui, na serialização) e
//   `lockedSections` diz quais são. Os blocos antigos obrigatórios (água,
//   suplementos, gamificação) vão zerados para o app antigo não quebrar —
//   nenhum número real. Semanas fora de FREE_HISTORY_DAYS: fora de /dates e
//   403 'plan/pro-required' no ?weekStart= (o mesmo corte do Progresso,
//   planHistoryWindow).
// • regeneração na leitura (decisão 3): relatório das últimas
//   WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS semanas com versão anterior é
//   refeito na hora pelo gerador novo (mesmo documento, foto da geração
//   preservada, sem notificar) e a resposta já é o novo. Falhou: responde o
//   guardado (as seções sem dado somem no app).
import {
  DAYS_PER_WEEK,
  WEEKLY_HEADLINE_FREE_SKIPPED,
  weeklyReportLockedSections,
  type LocalDate,
  type WeeklyHeadlineKey,
  type WeeklyCoverComparison,
  type WeeklyReportCover,
  type WeeklyReportData,
} from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';

import { WeeklyReportModel, type IWeeklyReport } from '../models/WeeklyReport';
import { UserModel } from '../models/User';
import {
  WEEKLY_REPORT_GENERATOR_VERSION,
} from '../services/weeklyReportGenerator.service';
import {
  needsComparisonRefresh,
  isStaleOnRead,
  needsRegenerationOnRead,
  refreshReportComparison,
  regenerateWeeklyReport,
} from '../services/weeklyReportStore.service';
import { ENTITLEMENT_PROJECTION, PRO_REQUIRED_CODE, getEntitlement, type EntitlementSource } from '../utils/entitlement.utils';
import { sendErrorResponse, VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE } from '../utils/error.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { planHistoryWindow } from '../utils/planHistory.utils';
import { toLocalDate, toUTC } from '../utils/timezone.utils';

const WEEKLY_REPORT_LOCAL_HOUR = 9;
const weekDatePattern = /^\d{4}-\d{2}-\d{2}$/;

type WeeklyReportLean = IWeeklyReport & { _id: mongoose.Types.ObjectId };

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

function getFirstQueryValue(value: unknown): string | undefined {
  const rawValue = Array.isArray(value) ? value[0] : value;
  return typeof rawValue === 'string' ? rawValue : undefined;
}

// Omite campos que o mobile nunca lê (auditados via grep em apps/mobile/src):
// data.nutrition.calorieGoalHitDays, data.supplements.bySupplementName
// (mapa dinâmico que cresce com o supplementStack do usuário, o maior dos
// seis), data.gamification.blendDaysInWeek, previousWeekComparison.avgDailyMlDeltaPercent
// e .adherenceRateDeltaPercent, e isProAtGeneration no topo do documento.
// CP-N4.5: previousWeekComparison.cover (os 4 números da capa) vai para todos.
// O schema armazenado e as interfaces do shared continuam com todos os
// campos — só a resposta da API é reduzida.

/** CP-N4.4 — Os blocos antigos obrigatórios, zerados, para o grátis (app antigo lê sem quebrar). */
const LOCKED_HYDRATION = { totalMl: 0, avgDailyMl: 0, goalHitDays: 0, dailyBreakdown: new Array<number>(DAYS_PER_WEEK).fill(0) };
const LOCKED_SUPPLEMENTS = { adherenceRate: 0, perfectDays: 0, topSupplement: '', bottomSupplement: '' };
const LOCKED_GAMIFICATION = { xpEarned: 0, currentLevel: 1, missionsCompleted: 0, currentStreak: 0, levelUpOccurred: false };

/** Um dia sem o que pertence às seções bloqueadas (água, dieta, nível do dia). */
function freeDay(day: NonNullable<WeeklyReportData['days']>[number]) {
  return {
    localDate: day.localDate,
    logged: day.logged,
    calories: day.calories,
    protein: day.protein,
    carbs: day.carbs,
    fat: day.fat,
    targets: { calories: day.targets.calories, protein: day.targets.protein },
    calorieGoalHit: day.calorieGoalHit,
  };
}

/**
 * CP-N4.4 — A capa pelo plano de quem LÊ: o grátis recebe a frase sem as
 * regras de seção bloqueada (freeHeadline). `freeHeadline` nunca vai na
 * resposta. Relatório guardado sem ela e com frase de seção bloqueada: cai
 * na frase neutra ("started").
 */
function coverFor(cover: WeeklyReportCover, isPro: boolean) {
  const { freeHeadline, ...rest } = cover;
  if (isPro) return rest;
  const skipped = (WEEKLY_HEADLINE_FREE_SKIPPED as readonly string[]).includes(cover.headline.key);
  const headline =
    freeHeadline ?? (skipped ? { key: FREE_FALLBACK_HEADLINE, params: { days: cover.loggedDays, total: DAYS_PER_WEEK } } : cover.headline);
  return { ...rest, headline };
}
const FREE_FALLBACK_HEADLINE: WeeklyHeadlineKey = 'started';

function serializeData(data: WeeklyReportData, isPro: boolean) {
  const { calorieGoalHitDays: _calorieGoalHitDays, ...nutritionResponse } = data.nutrition;
  const { bySupplementName: _bySupplementName, ...supplementsResponse } = data.supplements;
  const { blendDaysInWeek: _blendDaysInWeek, ...gamificationResponse } = data.gamification;
  const common = {
    nutrition: nutritionResponse,
    ...(data.days && { days: isPro ? data.days : data.days.map(freeDay) }),
    ...(data.cover && { cover: coverFor(data.cover, isPro) }),
    ...(data.blendCaloriesShare !== undefined && { blendCaloriesShare: data.blendCaloriesShare }),
  };
  if (!isPro) {
    return { ...common, hydration: LOCKED_HYDRATION, supplements: LOCKED_SUPPLEMENTS, gamification: LOCKED_GAMIFICATION };
  }
  return {
    ...common,
    hydration: data.hydration,
    supplements: supplementsResponse,
    gamification: gamificationResponse,
    ...(data.dietMap !== undefined && { dietMap: data.dietMap }),
    ...(data.bestDayByGoals !== undefined && { bestDayByGoals: data.bestDayByGoals }),
    ...(data.supplementItems && { supplementItems: data.supplementItems }),
  };
}

function serializeWeeklyReport(report: WeeklyReportLean, isPro: boolean) {
  const lockedSections = weeklyReportLockedSections(isPro);
  return {
    id: String(report._id),
    weekStartDate: report.weekStartDate,
    weekEndDate: report.weekEndDate,
    data: serializeData(report.data, isPro),
    ...(report.previousWeekComparison && {
      previousWeekComparison: {
        avgProteinPerDayDeltaPercent: report.previousWeekComparison.avgProteinPerDayDeltaPercent,
        // CP-N4.5 — a comparação dos 4 números da capa. A capa é visível ao
        // grátis (decisão 4 do N4.4), então a comparação dela também.
        ...(report.previousWeekComparison.cover && { cover: coverComparisonOf(report.previousWeekComparison.cover) }),
      },
    }),
    createdAt: report.createdAt.toISOString(),
    ...(lockedSections.length > 0 && { lockedSections }),
  };
}

/** Só os 4 campos (o subdocumento gravado pode trazer outros do Mongoose). */
function coverComparisonOf(cover: WeeklyCoverComparison): WeeklyCoverComparison {
  return {
    avgCaloriesDeltaPercent: cover.avgCaloriesDeltaPercent ?? null,
    dietFollowedDeltaPoints: cover.dietFollowedDeltaPoints ?? null,
    avgProteinDeltaPercent: cover.avgProteinDeltaPercent ?? null,
    xpEarnedDeltaPercent: cover.xpEarnedDeltaPercent ?? null,
  };
}

/** Qualquer dia antes de todos: só para ler o limite do plano. */
const EARLIEST_DATE = '0000-01-01' as LocalDate;

type ReportReader = EntitlementSource & { _id: unknown; timezone: string };

/**
 * CP-N4.4 (decisão 3) — Refaz na hora o relatório recente de versão
 * anterior. A gravação só casa se o documento ainda não está na versão nova
 * (duas leituras ao mesmo tempo: a segunda não regrava). Depois, relê (a
 * comparação também foi refeita). Falhou: o guardado, sem erro na rota.
 * CP-N4.5 — e o marcado para refazer (staleAt) da mesma janela: editar um
 * dia de semana fechada e abrir o relatório já mostra os números novos.
 */
async function freshReport(report: WeeklyReportLean, user: ReportReader, now: Date): Promise<WeeklyReportLean> {
  const oldVersion = needsRegenerationOnRead(report, user.timezone, now);
  // CP-N4.5 — também o marcado para refazer (staleAt): a marca só sai se não
  // mudou entre a leitura e a gravação (outra edição no meio fica para o job).
  const stale = !oldVersion && isStaleOnRead(report, user.timezone, now);
  if (!oldVersion && !stale) return withCoverComparison(report);
  try {
    if (oldVersion) {
      await regenerateWeeklyReport(report, now, { generatorVersion: { $ne: WEEKLY_REPORT_GENERATOR_VERSION } }, { clearStale: false });
    } else {
      await regenerateWeeklyReport(report, now, { staleAt: report.staleAt }, { clearStale: true });
    }
    return withCoverComparison((await WeeklyReportModel.findById(report._id).lean<WeeklyReportLean>()) ?? report);
  } catch (err) {
    logger.error('background/task-failed', '[weeklyReport] Regeneration on read failed', describeErrorForLog(err));
    return report;
  }
}

/**
 * CP-N4.5 — Relatório da versão atual cuja comparação ainda não tem os
 * números da capa (gravada antes do CP-N4.5, ou a semana anterior não
 * existia quando foi gerado): recalcula na leitura, sem refazer o relatório
 * e sem subir a versão do gerador. Só compara com a semana anterior da MESMA
 * versão (buildPreviousWeekComparison). Falhou: segue sem a comparação nova.
 */
async function withCoverComparison(report: WeeklyReportLean): Promise<WeeklyReportLean> {
  if (report.generatorVersion !== WEEKLY_REPORT_GENERATOR_VERSION || !needsComparisonRefresh(report)) return report;
  try {
    const comparison = await refreshReportComparison(report);
    return comparison ? { ...report, previousWeekComparison: comparison } : report;
  } catch (err) {
    logger.error('background/task-failed', '[weeklyReport] Comparison refresh on read failed', describeErrorForLog(err));
    return report;
  }
}

/** Grátis: a semana mais antiga que abre (o mesmo corte do Progresso); null = Pro. */
function oldestReadableWeek(user: ReportReader, now: Date): string | null {
  return planHistoryWindow(user, EARLIEST_DATE, now).oldestReadable;
}

// Não existe utilitário genérico de "próxima ocorrência de um dia da semana +
// horário" em timezone.utils.ts (só de horário, via getNextOccurrenceUTC) —
// mantido local por ser a única tela que precisa disso.
function getNextMondayReportDateUTC(timezone: string): Date {
  const localNow = toLocalDate(new Date(), timezone);
  const currentWeekday = localNow.getUTCDay(); // 0 = domingo … 6 = sábado
  const isMondayBeforeReportHour = currentWeekday === 1 && localNow.getUTCHours() < WEEKLY_REPORT_LOCAL_HOUR;
  const daysUntilMonday = isMondayBeforeReportHour ? 0 : ((8 - currentWeekday) % 7) || 7;

  const targetLocalDay = new Date(
    Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + daysUntilMonday)
  );

  return toUTC(
    new Date(
      Date.UTC(
        targetLocalDay.getUTCFullYear(),
        targetLocalDay.getUTCMonth(),
        targetLocalDay.getUTCDate(),
        WEEKLY_REPORT_LOCAL_HOUR,
        0,
        0
      )
    ),
    timezone
  );
}

export async function getLatestReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId).select({ timezone: 1, ...ENTITLEMENT_PROJECTION }).lean<ReportReader>();
    if (!user) {
      sendUserNotFound(res);
      return;
    }
    const now = new Date();
    const isPro = getEntitlement(user).isPro;
    const oldest = oldestReadableWeek(user, now);
    const latestReport = await WeeklyReportModel.findOne({ userId, ...(oldest && { weekStartDate: { $gte: oldest } }) })
      .sort({ weekStartDate: -1 })
      .lean<WeeklyReportLean>();

    if (!latestReport) {
      res.status(200).json({
        success: true,
        data: {
          hasReport: false,
          nextReportDate: getNextMondayReportDateUTC(user.timezone).toISOString(),
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        hasReport: true,
        ...serializeWeeklyReport(await freshReport(latestReport, user, now), isPro),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getReportByWeek(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const weekStart = getFirstQueryValue(req.query.weekStart);
    if (!weekStart || !weekDatePattern.test(weekStart)) {
      sendErrorResponse(res, {
        statusCode: 400,
        code: VALIDATION_ERROR_CODE,
        message: VALIDATION_ERROR_MESSAGE,
      });
      return;
    }

    const user = await UserModel.findById(userId).select({ timezone: 1, ...ENTITLEMENT_PROJECTION }).lean<ReportReader>();
    if (!user) {
      sendUserNotFound(res);
      return;
    }
    const now = new Date();
    const oldest = oldestReadableWeek(user, now);
    if (oldest && weekStart < oldest) {
      sendErrorResponse(res, {
        statusCode: 403,
        code: PRO_REQUIRED_CODE,
        message: 'This week is older than the free plan history.',
      });
      return;
    }

    const report = await WeeklyReportModel.findOne({ userId, weekStartDate: weekStart }).lean<WeeklyReportLean>();

    if (!report) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'weeklyReport/not-found',
        message: 'Weekly report not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: serializeWeeklyReport(await freshReport(report, user, now), getEntitlement(user).isPro),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllReportDates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendUnauthorized(res);
      return;
    }

    const user = await UserModel.findById(userId).select({ timezone: 1, ...ENTITLEMENT_PROJECTION }).lean<ReportReader>();
    if (!user) {
      sendUserNotFound(res);
      return;
    }
    // CP-N4.4 — o grátis só navega pelas semanas dentro do limite do plano.
    const oldest = oldestReadableWeek(user, new Date());
    const reports = await WeeklyReportModel.find({ userId, ...(oldest && { weekStartDate: { $gte: oldest } }) })
      .sort({ weekStartDate: 1 })
      .select({ weekStartDate: 1, _id: 0 })
      .lean<Array<{ weekStartDate: string }>>();

    res.status(200).json({
      success: true,
      data: {
        dates: reports.map((report) => report.weekStartDate),
      },
    });
  } catch (error) {
    next(error);
  }
}
