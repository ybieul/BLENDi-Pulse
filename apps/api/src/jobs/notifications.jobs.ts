import cron from 'node-cron';
import {
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  type WeeklyReportComparison,
  type WeeklyReportData,
} from '@blendi/shared';
import { ActivityDayModel } from '../models/ActivityDay';
import { HydrationLogModel } from '../models/HydrationLog';
import { NotificationLogModel, type NotificationType } from '../models/NotificationLog';
import { SupplementLogModel } from '../models/SupplementLog';
import { WeeklyReportModel } from '../models/WeeklyReport';
import {
  UserModel,
  type IUserSupplement,
  type UserGoal,
  type UserLocale,
  type UserUnitSystem,
} from '../models/User';
import {
  getDailyPulseContent,
  getHydrationReminderContent,
  getStreakReminderContent,
  getSupplementReminderContent,
  getWeeklyReportContent,
} from '../services/notificationContent.service';
import {
  WEEKLY_REPORT_GENERATOR_VERSION,
  WeeklyReportUserNotFoundError,
  generateWeeklyReport,
  mergeRegeneratedReportData,
} from '../services/weeklyReportGenerator.service';
import {
  cleanInvalidTokens,
  sendNotificationBatch,
  type PushNotificationPayload,
} from '../services/pushNotification.service';
import { getNextOccurrenceUTC, toLocalDate } from '../utils/timezone.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { resolveEffectiveStreak } from '../utils/streak.utils';
import { logger } from '../utils/logger';
import { runScheduledJob } from '../utils/scheduledJob.utils';

import { PRO_PLAN_QUERY_FILTER } from '../utils/entitlement.utils';
import { WEEKLY_REPORT_LOCAL_MONDAY_HOUR, WEEKLY_REPORT_LOCAL_MONDAY_WEEKDAY } from './weeklyReportSchedule';
const DAILY_PULSE_CRON_EXPRESSION = '*/5 * * * *';
const HALF_HOUR_CRON_EXPRESSION = '*/30 * * * *';
const WEEKLY_REPORT_CRON_EXPRESSION = '0 * * * *';
const FIVE_MINUTES_IN_MILLISECONDS = 5 * 60 * 1000;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
/** CP-N1.4c — última hora (exclusive) da segunda em que a geração ainda tenta. */
const WEEKLY_REPORT_LOCAL_MONDAY_LAST_HOUR = 21;
/** CP-N1.4c — relatórios desatualizados refeitos por execução (de hora em hora). */
export const WEEKLY_REPORT_REGENERATION_BATCH = 200;
const NOTIFICATION_DEEP_LINKS: Record<NotificationType, string> = {
  dailyPulse: 'blendipulse://pulse-ai/chat',
  streakReminder: 'blendipulse://blend',
  supplementReminder: 'blendipulse://track',
  hydrationReminder: 'blendipulse://track',
  levelUp: 'blendipulse://me',
  weeklyReport: 'blendipulse://me/weekly-report',
};

interface DailyPulseUserCandidate {
  _id: unknown;
  pushToken?: string;
  goal: UserGoal;
  timezone: string;
  dailyPulseTime: {
    hour: number;
    minute: number;
  };
}

interface StreakReminderUserCandidate {
  _id: unknown;
  pushToken?: string;
  currentStreak: number;
  /** CP-N1.4a — para o streak efetivo (resolveEffectiveStreak). */
  lastStreakDate?: string;
  locale: UserLocale;
  timezone: string;
}

interface SupplementReminderUserCandidate {
  _id: unknown;
  pushToken?: string;
  locale: UserLocale;
  timezone: string;
  supplementStack: Array<Pick<IUserSupplement, 'supplementId' | 'name' | 'isActive'>>;
}

interface HydrationReminderUserCandidate {
  _id: unknown;
  pushToken?: string;
  locale: UserLocale;
  timezone: string;
  unitSystem: UserUnitSystem;
  dailyHydrationTarget: number;
}

interface WeeklyReportUserCandidate {
  _id: unknown;
  pushToken?: string;
  locale: UserLocale;
  timezone: string;
}

function isDuplicateKeyError(err: unknown): err is { code: number } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

function hasNonEmptyPushToken(pushToken: unknown): pushToken is string {
  return typeof pushToken === 'string' && pushToken.trim().length > 0;
}

function formatLocalDateKey(localDate: Date): string {
  const year = localDate.getUTCFullYear();
  const month = String(localDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(localDate.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function isWithinLocalHalfHourWindow(localDate: Date, hour: number): boolean {
  return localDate.getUTCHours() === hour && localDate.getUTCMinutes() >= 0 && localDate.getUTCMinutes() <= 30;
}

function buildPushPayload(
  pushToken: string,
  type: Exclude<NotificationType, 'levelUp'>,
  title: string,
  body: string,
  recipeTitle?: string
): PushNotificationPayload {
  return {
    pushToken,
    title,
    body,
    data: {
      deepLink: NOTIFICATION_DEEP_LINKS[type],
      type,
      ...(recipeTitle ? { recipeTitle } : {}),
    },
    priority: 'high',
  };
}

async function reserveNotificationLog(
  userId: unknown,
  type: Exclude<NotificationType, 'levelUp'>,
  notificationDate: string
): Promise<boolean> {
  const existingLog = await NotificationLogModel.exists({
    userId,
    type,
    notificationDate,
  });

  if (existingLog) {
    return false;
  }

  try {
    await NotificationLogModel.create({
      userId,
      type,
      notificationDate,
    });
    return true;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return false;
    }

    throw err;
  }
}

async function dispatchNotifications(
  payloads: PushNotificationPayload[]
): Promise<{ successfulTokens: Set<string> }> {
  const result = await sendNotificationBatch(payloads);
  await cleanInvalidTokens(result.invalidTokens);
  return { successfulTokens: new Set(result.successfulTokens) };
}

// Checagem somente-leitura de "usuário já notificado hoje/nesta janela" —
// substitui a checagem que reserveNotificationLog fazia embutida, agora que a
// escrita da reserva foi movida para depois da confirmação de entrega (ver
// reserveDeliveredNotifications). Sem isso, um usuário já notificado com
// sucesso na janela anterior (ex: tick de :00) seria notificado de novo no
// tick seguinte (:30), já que não haveria mais reserva prévia bloqueando-o.
async function hasExistingNotificationLog(
  userId: unknown,
  type: Exclude<NotificationType, 'levelUp'>,
  notificationDate: string
): Promise<boolean> {
  const existingLog = await NotificationLogModel.exists({ userId, type, notificationDate });
  return existingLog !== null;
}

interface PendingNotificationReservation {
  userId: unknown;
  type: Exclude<NotificationType, 'levelUp'>;
  notificationDate: string;
}

// Reserva no NotificationLog só para os tokens que o Expo confirmou como
// entregues (status 'ok') — não mais otimisticamente antes do envio. Corrige
// o achado de Alta do diagnóstico de resiliência (Tarefa 6): com a reserva
// acontecendo antes da confirmação de entrega, qualquer falha transitória do
// Expo perdia a notificação permanentemente (o próximo tick encontrava a
// reserva já feita e pulava o usuário, mesmo sem entrega real). Um usuário
// cujo envio falhou simplesmente não é reservado aqui — o próximo tick volta
// a tratá-lo como elegível, que é o retry automático que faltava.
async function reserveDeliveredNotifications(
  jobName: string,
  successfulTokens: Set<string>,
  pendingReservations: Map<string, PendingNotificationReservation>
): Promise<void> {
  await Promise.all(
    Array.from(successfulTokens, token => pendingReservations.get(token))
      .filter((entry): entry is PendingNotificationReservation => entry !== undefined)
      .map(entry =>
        reserveNotificationLog(entry.userId, entry.type, entry.notificationDate).catch(err => {
          logger.error('job/item-failed', `[NotificationJob:${jobName}] Failed to reserve notification log after successful delivery`,
            { type: entry.type, ...describeErrorForLog(err) }
          );
        })
      )
  );
}

async function runDailyPulseJob(): Promise<void> {
  const nowUtc = new Date();
  const windowEndUtc = new Date(nowUtc.getTime() + FIVE_MINUTES_IN_MILLISECONDS);
  const notifications: PushNotificationPayload[] = [];
  const pendingReservations = new Map<string, PendingNotificationReservation>();

  let users: DailyPulseUserCandidate[];

  try {
    users = await UserModel.find({
      'notificationPreferences.dailyPulse': true,
      pushToken: { $exists: true, $type: 'string', $ne: '' },
    })
      .select({
        pushToken: 1,
        goal: 1,
        timezone: 1,
        dailyPulseTime: 1,
      })
      .lean<DailyPulseUserCandidate[]>()
      .exec();
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runDailyPulseJob] Failed to load candidate users — aborting this tick', describeErrorForLog(err));
    return;
  }

  for (const user of users) {
    try {
      if (!hasNonEmptyPushToken(user.pushToken)) {
        continue;
      }

      const nextOccurrenceUtc = getNextOccurrenceUTC(
        user.dailyPulseTime.hour,
        user.dailyPulseTime.minute,
        user.timezone
      );

      if (nextOccurrenceUtc.getTime() < nowUtc.getTime() || nextOccurrenceUtc.getTime() > windowEndUtc.getTime()) {
        continue;
      }

      const notificationDate = formatLocalDateKey(toLocalDate(nextOccurrenceUtc, user.timezone));

      if (await hasExistingNotificationLog(user._id, 'dailyPulse', notificationDate)) {
        continue;
      }

      const content = await getDailyPulseContent(String(user._id), user.goal);

      notifications.push(
        buildPushPayload(user.pushToken, 'dailyPulse', content.title, content.body, content.recipeName)
      );
      pendingReservations.set(user.pushToken, {
        userId: user._id,
        type: 'dailyPulse',
        notificationDate,
      });
    } catch (err) {
      logger.error('job/item-failed', '[NotificationJob:runDailyPulseJob] Failed to process a user', describeErrorForLog(err));
    }
  }

  try {
    const { successfulTokens } = await dispatchNotifications(notifications);
    await reserveDeliveredNotifications('runDailyPulseJob', successfulTokens, pendingReservations);
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runDailyPulseJob] Failed to dispatch notifications batch', describeErrorForLog(err));
  }
}

/**
 * Lembrete de streak (19:00–19:30 local). CP-N1.4a: só para streak EFETIVO
 * > 0 (o gravado pode estar velho) e sem dia de atividade hoje (qualquer
 * registro elegível, não só blend); o texto usa o streak efetivo.
 * Exportado para os testes.
 */
export async function runStreakReminderJob(nowUtc: Date = new Date()): Promise<void> {
  const notifications: PushNotificationPayload[] = [];
  const pendingReservations = new Map<string, PendingNotificationReservation>();

  let users: StreakReminderUserCandidate[];

  try {
    users = await UserModel.find({
      'notificationPreferences.streakReminder': true,
      currentStreak: { $gt: 0 },
      pushToken: { $exists: true, $type: 'string', $ne: '' },
    })
      .select({
        pushToken: 1,
        currentStreak: 1,
        lastStreakDate: 1,
        locale: 1,
        timezone: 1,
      })
      .lean<StreakReminderUserCandidate[]>()
      .exec();
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runStreakReminderJob] Failed to load candidate users — aborting this tick', describeErrorForLog(err));
    return;
  }

  for (const user of users) {
    try {
      if (!hasNonEmptyPushToken(user.pushToken)) {
        continue;
      }

      const localNow = toLocalDate(nowUtc, user.timezone);
      if (!isWithinLocalHalfHourWindow(localNow, 19)) {
        continue;
      }

      const notificationDate = formatLocalDateKey(localNow);

      if (await hasExistingNotificationLog(user._id, 'streakReminder', notificationDate)) {
        continue;
      }

      const streak = resolveEffectiveStreak(user, nowUtc);
      if (streak <= 0) {
        continue;
      }

      // Já tem atividade hoje (comida, blend, água ou suplemento): nada a lembrar.
      const activeToday = await ActivityDayModel.exists({
        userId: user._id,
        localDate: notificationDate,
      }).exec();

      if (activeToday) {
        continue;
      }

      const content = getStreakReminderContent(streak, user.locale);

      notifications.push(
        buildPushPayload(user.pushToken, 'streakReminder', content.title, content.body)
      );
      pendingReservations.set(user.pushToken, {
        userId: user._id,
        type: 'streakReminder',
        notificationDate,
      });
    } catch (err) {
      logger.error('job/item-failed', '[NotificationJob:runStreakReminderJob] Failed to process a user', describeErrorForLog(err));
    }
  }

  try {
    const { successfulTokens } = await dispatchNotifications(notifications);
    await reserveDeliveredNotifications('runStreakReminderJob', successfulTokens, pendingReservations);
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runStreakReminderJob] Failed to dispatch notifications batch', describeErrorForLog(err));
  }
}

async function runSupplementReminderJob(): Promise<void> {
  const nowUtc = new Date();
  const notifications: PushNotificationPayload[] = [];
  const pendingReservations = new Map<string, PendingNotificationReservation>();

  let users: SupplementReminderUserCandidate[];

  try {
    users = await UserModel.find({
      'notificationPreferences.supplementReminder': true,
      'supplementStack.isActive': true,
      pushToken: { $exists: true, $type: 'string', $ne: '' },
    })
      .select({
        pushToken: 1,
        locale: 1,
        timezone: 1,
        supplementStack: 1,
      })
      .lean<SupplementReminderUserCandidate[]>()
      .exec();
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runSupplementReminderJob] Failed to load candidate users — aborting this tick',
      describeErrorForLog(err)
    );
    return;
  }

  for (const user of users) {
    try {
      if (!hasNonEmptyPushToken(user.pushToken)) {
        continue;
      }

      const localNow = toLocalDate(nowUtc, user.timezone);
      if (!isWithinLocalHalfHourWindow(localNow, 20)) {
        continue;
      }

      const notificationDate = formatLocalDateKey(localNow);

      if (await hasExistingNotificationLog(user._id, 'supplementReminder', notificationDate)) {
        continue;
      }

      const activeSupplements = user.supplementStack.filter(supplement => supplement.isActive);

      if (activeSupplements.length === 0) {
        continue;
      }

      const consumedLogs = await SupplementLogModel.find({
        userId: user._id,
        logDate: notificationDate,
      })
        .select({ supplementId: 1, _id: 0 })
        .lean<Array<{ supplementId: string }>>()
        .exec();

      const consumedSupplementIds = new Set(consumedLogs.map(log => log.supplementId));
      const pendingSupplementNames = activeSupplements
        .filter(supplement => !consumedSupplementIds.has(supplement.supplementId))
        .map(supplement => supplement.name);

      if (pendingSupplementNames.length === 0) {
        continue;
      }

      const content = getSupplementReminderContent(pendingSupplementNames, user.locale);

      notifications.push(
        buildPushPayload(user.pushToken, 'supplementReminder', content.title, content.body)
      );
      pendingReservations.set(user.pushToken, {
        userId: user._id,
        type: 'supplementReminder',
        notificationDate,
      });
    } catch (err) {
      logger.error('job/item-failed', '[NotificationJob:runSupplementReminderJob] Failed to process a user', describeErrorForLog(err));
    }
  }

  try {
    const { successfulTokens } = await dispatchNotifications(notifications);
    await reserveDeliveredNotifications('runSupplementReminderJob', successfulTokens, pendingReservations);
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runSupplementReminderJob] Failed to dispatch notifications batch', describeErrorForLog(err));
  }
}

async function runHydrationReminderJob(): Promise<void> {
  const nowUtc = new Date();
  const notifications: PushNotificationPayload[] = [];
  const pendingReservations = new Map<string, PendingNotificationReservation>();

  let users: HydrationReminderUserCandidate[];

  try {
    users = await UserModel.find({
      'notificationPreferences.hydrationReminder': true,
      pushToken: { $exists: true, $type: 'string', $ne: '' },
    })
      .select({
        pushToken: 1,
        locale: 1,
        timezone: 1,
        unitSystem: 1,
        dailyHydrationTarget: 1,
      })
      .lean<HydrationReminderUserCandidate[]>()
      .exec();
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runHydrationReminderJob] Failed to load candidate users — aborting this tick',
      describeErrorForLog(err)
    );
    return;
  }

  for (const user of users) {
    try {
      if (!hasNonEmptyPushToken(user.pushToken)) {
        continue;
      }

      const localNow = toLocalDate(nowUtc, user.timezone);
      if (!isWithinLocalHalfHourWindow(localNow, 15)) {
        continue;
      }

      const notificationDate = formatLocalDateKey(localNow);

      if (await hasExistingNotificationLog(user._id, 'hydrationReminder', notificationDate)) {
        continue;
      }

      // CP-N1.3: água pelo dia local GRAVADO (o mesmo de /hydration-logs/today).
      const hydrationLogs = await HydrationLogModel.find({
        userId: user._id,
        localDate: notificationDate,
      })
        .select({ amountMl: 1, _id: 0 })
        .lean<Array<{ amountMl: number }>>()
        .exec();

      const totalCurrentMl = hydrationLogs.reduce((sum, log) => sum + log.amountMl, 0);
      const dailyHydrationTarget = user.dailyHydrationTarget ?? DEFAULT_DAILY_HYDRATION_TARGET_ML;

      if (totalCurrentMl >= dailyHydrationTarget * 0.5) {
        continue;
      }

      const content = getHydrationReminderContent(
        totalCurrentMl,
        dailyHydrationTarget,
        user.unitSystem,
        user.locale
      );

      notifications.push(
        buildPushPayload(user.pushToken, 'hydrationReminder', content.title, content.body)
      );
      pendingReservations.set(user.pushToken, {
        userId: user._id,
        type: 'hydrationReminder',
        notificationDate,
      });
    } catch (err) {
      logger.error('job/item-failed', '[NotificationJob:runHydrationReminderJob] Failed to process a user', describeErrorForLog(err));
    }
  }

  try {
    const { successfulTokens } = await dispatchNotifications(notifications);
    await reserveDeliveredNotifications('runHydrationReminderJob', successfulTokens, pendingReservations);
  } catch (err) {
    logger.error('job/failed', '[NotificationJob:runHydrationReminderJob] Failed to dispatch notifications batch', describeErrorForLog(err));
  }
}

function percentDelta(current: number, previous: number): number {
  if (previous === 0) {
    return current === 0 ? 0 : 100;
  }

  return Number((((current - previous) / previous) * 100).toFixed(2));
}

/**
 * Comparação com a semana anterior. CP-N1.4c: só entre relatórios da MESMA
 * versão da regra — o relatório anterior ao CP-N1.4c conta só blends e o
 * novo conta o diário inteiro; comparar os dois mostraria um salto falso
 * (ex.: "+300% de proteína"). Sem relatório comparável: sem comparação.
 */
export async function buildPreviousWeekComparison(
  userId: unknown,
  currentWeekStartDate: string,
  data: WeeklyReportData
): Promise<WeeklyReportComparison | undefined> {
  const previousWeekStartDate = formatLocalDateKey(
    new Date(new Date(`${currentWeekStartDate}T00:00:00.000Z`).getTime() - 7 * MILLISECONDS_PER_DAY)
  );

  const previousReport = await WeeklyReportModel.findOne({
    userId,
    weekStartDate: previousWeekStartDate,
  })
    .select({ data: 1, generatorVersion: 1 })
    .lean<{ data: WeeklyReportData; generatorVersion?: number }>();

  if (!previousReport || previousReport.generatorVersion !== WEEKLY_REPORT_GENERATOR_VERSION) {
    return undefined;
  }

  return {
    avgProteinPerDayDeltaPercent: percentDelta(
      data.nutrition.avgProteinPerDay,
      previousReport.data.nutrition.avgProteinPerDay
    ),
    avgDailyMlDeltaPercent: percentDelta(
      data.hydration.avgDailyMl,
      previousReport.data.hydration.avgDailyMl
    ),
    adherenceRateDeltaPercent: percentDelta(
      data.supplements.adherenceRate,
      previousReport.data.supplements.adherenceRate
    ),
  };
}

/**
 * CP-N4.0 — Gera e GRAVA o relatório de uma semana (o mesmo documento que o
 * job cria: isProAtGeneration, versão do gerador e a comparação com a
 * semana anterior). Extraído do job para o seed de demonstração
 * (scripts/seed-demo-data.ts) gravar as semanas pelo MESMO caminho, com o
 * `now` da segunda simulada. Quem chama já decidiu a elegibilidade (Pro) e
 * confere se a semana já tem relatório; E11000 sobe.
 */
export async function storeWeeklyReport(
  userId: unknown,
  weekStartDate: string,
  weekEndDate: string,
  nowUtc: Date
): Promise<WeeklyReportData> {
  const data = await generateWeeklyReport(String(userId), weekStartDate, weekEndDate, nowUtc);
  const previousWeekComparison = await buildPreviousWeekComparison(userId, weekStartDate, data);

  await WeeklyReportModel.create({
    userId,
    weekStartDate,
    weekEndDate,
    isProAtGeneration: true,
    data,
    generatorVersion: WEEKLY_REPORT_GENERATOR_VERSION,
    ...(previousWeekComparison && { previousWeekComparison }),
  });
  return data;
}

/**
 * Geração da semana anterior, na segunda-feira local entre 9h e 21h.
 * CP-N1.4c: antes só às 9h em ponto — um deploy ou reinício na virada da
 * hora perdia o relatório da semana inteira daquele fuso. A notificação
 * continua uma só por semana (reserveNotificationLog + índice único do
 * relatório).
 */
function isWeeklyReportGenerationTime(localNow: Date): boolean {
  const hour = localNow.getUTCHours();
  return (
    localNow.getUTCDay() === WEEKLY_REPORT_LOCAL_MONDAY_WEEKDAY &&
    hour >= WEEKLY_REPORT_LOCAL_MONDAY_HOUR &&
    hour < WEEKLY_REPORT_LOCAL_MONDAY_LAST_HOUR
  );
}

export async function runWeeklyReportJob(nowUtc: Date = new Date()): Promise<void> {
  const notifications: PushNotificationPayload[] = [];

  // isPro é o único filtro de elegibilidade para a GERAÇÃO do relatório — o
  // relatório é uma feature paga, não uma notificação. pushToken não entra
  // aqui: ele só decide se o usuário recebe o push de "relatório disponível"
  // (checado individualmente mais abaixo, mesmo padrão dos outros jobs deste
  // arquivo), nunca se o WeeklyReportModel chega a ser criado.
  const users = await UserModel.find({
    ...PRO_PLAN_QUERY_FILTER,
  })
    .select({
      pushToken: 1,
      locale: 1,
      timezone: 1,
    })
    .lean<WeeklyReportUserCandidate[]>()
    .exec();

  for (const user of users) {
    try {
      const localNow = toLocalDate(nowUtc, user.timezone);
      if (!isWeeklyReportGenerationTime(localNow)) {
        continue;
      }

      // "Semana anterior": os 7 dias que terminaram ontem (domingo local).
      const weekEndDate = formatLocalDateKey(new Date(localNow.getTime() - MILLISECONDS_PER_DAY));
      const weekStartDate = formatLocalDateKey(new Date(localNow.getTime() - 7 * MILLISECONDS_PER_DAY));

      const alreadyGenerated = await WeeklyReportModel.exists({ userId: user._id, weekStartDate });
      if (alreadyGenerated) {
        continue;
      }

      const data = await storeWeeklyReport(user._id, weekStartDate, weekEndDate, nowUtc);

      // O relatório já existe no banco a partir daqui, independente de push
      // token — a WeeklyReportScreen lê o dado direto do banco, sem depender
      // de notificação. Sem token válido, só o push é pulado, silenciosamente.
      if (hasNonEmptyPushToken(user.pushToken)) {
        const pushToken = user.pushToken;
        const content = getWeeklyReportContent(data, user.locale);
        const reserved = await reserveNotificationLog(user._id, 'weeklyReport', weekStartDate);

        if (reserved) {
          notifications.push(
            buildPushPayload(pushToken, 'weeklyReport', content.title, content.body)
          );
        }
      }
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        continue;
      }

      logger.error('job/item-failed', '[notifications.jobs] Weekly Report generation failed for a user', describeErrorForLog(err));
    }
  }

  await dispatchNotifications(notifications);

  // CP-N1.4c — depois da geração (e do envio), os relatórios desatualizados.
  try {
    await regenerateStaleWeeklyReports(nowUtc);
  } catch (err) {
    logger.error('job/failed', '[notifications.jobs] Weekly Report regeneration failed', describeErrorForLog(err));
  }
}

interface StaleWeeklyReport {
  _id: unknown;
  userId: unknown;
  weekStartDate: string;
  weekEndDate: string;
  data: WeeklyReportData;
  staleAt: Date;
}

/**
 * CP-N1.4c — Refaz os relatórios marcados (staleAt) pelo ponto único de
 * efeitos: o mais antigo primeiro, até WEEKLY_REPORT_REGENERATION_BATCH por
 * execução. Atualiza o MESMO documento (_id, weekStartDate,
 * isProAtGeneration e createdAt ficam) e NUNCA notifica.
 *
 * • Conta que deixou de ser Pro: o relatório que já existe é refeito mesmo
 *   assim (foi gerado quando era Pro; refazer só corrige o que ela já tem).
 * • Corrida: grava só se o staleAt ainda é o lido. Um registro novo no meio
 *   troca o staleAt; a gravação não casa e a próxima execução refaz com o
 *   dado mais novo (o staleAt novo nunca é apagado).
 * • Conta apagada: tira a marca (não há o que refazer).
 * • Falha: o relatório vai para o fim da fila (staleAt = agora, se ainda é o
 *   lido), para um relatório com problema não travar os outros.
 * • A semana SEGUINTE compara com esta: a comparação dela é recalculada.
 *
 * Devolve quantos relatórios foram refeitos.
 */
export async function regenerateStaleWeeklyReports(nowUtc: Date = new Date()): Promise<number> {
  const stale = await WeeklyReportModel.find({ staleAt: { $type: 'date' } })
    .sort({ staleAt: 1 })
    .limit(WEEKLY_REPORT_REGENERATION_BATCH)
    .select({ userId: 1, weekStartDate: 1, weekEndDate: 1, data: 1, staleAt: 1 })
    .lean<StaleWeeklyReport[]>();

  let regenerated = 0;
  for (const report of stale) {
    const sameMark = { _id: report._id, staleAt: report.staleAt };
    try {
      const fresh = await generateWeeklyReport(String(report.userId), report.weekStartDate, report.weekEndDate, nowUtc);
      const data = mergeRegeneratedReportData(report.data, fresh, report.weekStartDate, nowUtc);
      const previousWeekComparison = await buildPreviousWeekComparison(report.userId, report.weekStartDate, data);

      const written = await WeeklyReportModel.updateOne(
        sameMark,
        {
          $set: {
            data,
            generatorVersion: WEEKLY_REPORT_GENERATOR_VERSION,
            regeneratedAt: nowUtc,
            ...(previousWeekComparison && { previousWeekComparison }),
          },
          $unset: {
            staleAt: 1,
            ...(!previousWeekComparison && { previousWeekComparison: 1 }),
          },
        },
        { runValidators: true }
      );
      if (written.matchedCount === 0) continue;
      regenerated += 1;

      await refreshNextWeekComparison(report.userId, report.weekStartDate);
    } catch (err) {
      if (err instanceof WeeklyReportUserNotFoundError) {
        await WeeklyReportModel.updateOne(sameMark, { $unset: { staleAt: 1 } }).catch(() => undefined);
        continue;
      }
      logger.error('job/item-failed', '[notifications.jobs] Weekly Report regeneration failed for a report', describeErrorForLog(err));
      await WeeklyReportModel.updateOne(sameMark, { $set: { staleAt: nowUtc } }).catch(() => undefined);
    }
  }
  return regenerated;
}

/** Recalcula a comparação do relatório da semana seguinte (se existe). */
async function refreshNextWeekComparison(userId: unknown, weekStartDate: string): Promise<void> {
  const nextWeekStartDate = formatLocalDateKey(
    new Date(new Date(`${weekStartDate}T00:00:00.000Z`).getTime() + 7 * MILLISECONDS_PER_DAY)
  );
  const next = await WeeklyReportModel.findOne({ userId, weekStartDate: nextWeekStartDate })
    .select({ data: 1 })
    .lean<{ _id: unknown; data: WeeklyReportData }>();
  if (!next) return;
  const comparison = await buildPreviousWeekComparison(userId, nextWeekStartDate, next.data);
  await WeeklyReportModel.updateOne(
    { _id: next._id },
    comparison ? { $set: { previousWeekComparison: comparison } } : { $unset: { previousWeekComparison: 1 } }
  );
}

export function initializeNotificationJobs(): void {
  // noOverlap: true — bloqueia uma nova execução enquanto a anterior ainda
  // está pendente (suporte nativo do node-cron 4.x, confirmado no diagnóstico
  // de resiliência, Tarefa 5). Reduz a sobrecarga de queries paralelas no
  // Atlas M0 quando um tick demora mais que o próprio intervalo do cron —
  // a idempotência dos dados (índices únicos de NotificationLog/WeeklyReport)
  // já protegia contra duplicata mesmo sem isso, mas overlap ainda gerava
  // trabalho repetido desnecessário. CP-N0.1: só funciona porque o callback
  // devolve a promise (ver runScheduledJob).
  cron.schedule(DAILY_PULSE_CRON_EXPRESSION, () => runScheduledJob('daily-pulse', runDailyPulseJob), { noOverlap: true });
  cron.schedule(HALF_HOUR_CRON_EXPRESSION, () => runScheduledJob('streak-reminder', runStreakReminderJob), { noOverlap: true });
  cron.schedule(HALF_HOUR_CRON_EXPRESSION, () => runScheduledJob('supplement-reminder', runSupplementReminderJob), { noOverlap: true });
  cron.schedule(HALF_HOUR_CRON_EXPRESSION, () => runScheduledJob('hydration-reminder', runHydrationReminderJob), { noOverlap: true });
  cron.schedule(WEEKLY_REPORT_CRON_EXPRESSION, () => runScheduledJob('weekly-report', runWeeklyReportJob), { noOverlap: true });

  logger.info('job/registered', 'Notification cron jobs registered', {
    jobs: ['daily-pulse', 'streak-reminder', 'supplement-reminder', 'hydration-reminder', 'weekly-report'],
  });
}
