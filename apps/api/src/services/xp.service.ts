import { XP_EVENTS, calculateLevel, type XPEventType } from '@blendi/shared';
import { XPLogModel } from '../models/XPLog';
import { UserModel, type UserLocale } from '../models/User';
import { cleanInvalidTokens, sendNotificationBatch } from './pushNotification.service';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';

const MULTI_OCCURRENCE_XP_TYPES = new Set<XPEventType>([
  'blend',
  'pulseAi',
  'favoriteRecipe',
  'pantryScanner',
]);

const LEVEL_UP_DEEP_LINK = 'blendipulse://me';
const LEVEL_UP_NOTIFICATION_TYPE = 'levelUp';
const LEVEL_NAMES: Record<UserLocale, string[]> = {
  en: ['Beginner', 'Explorer', 'Seeker', 'Builder', 'Warrior', 'Champion', 'Expert', 'Master', 'Elite', 'Legend'],
  'pt-BR': ['Iniciante', 'Explorador', 'Buscador', 'Construtor', 'Guerreiro', 'Campeão', 'Especialista', 'Mestre', 'Elite', 'Lenda'],
};

export interface AwardXPResult {
  awarded: boolean;
  amount: number;
  newTotalXP: number;
  leveledUp: boolean;
  newLevel: number | null;
}

function isDuplicateKeyError(err: unknown): err is { code: number } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

// CP-N0.3a (achado A2 do CP-N0.3): a chave vinha de getMidnightUTC, que no
// dia de início do horário de verão em fusos como Auckland/Sydney/Beirute
// caía às 23:00 de ONTEM — o XP do dia era gravado com a data de ontem e
// perdido no índice único (userId, xpType, logDate). Agora é o dia local de
// `now` (mesmo formato 'YYYY-MM-DD', mesma chave nos dias comuns).
export function formatLocalDateKey(timezone: string, now: Date = new Date()): string {
  return todayLocalDateKey(timezone, now);
}

/** Mesmo formato do XPLog (o schema recusa outro). */
const XP_LOG_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:_[a-z0-9]+){0,2}$/;

export interface AwardXPOptions {
  /**
   * CP-N1.4b — chave explícita do XPLog (dia da meta ou do blend). Ausente:
   * como antes (hoje, com sufixo aleatório nos tipos de várias ocorrências).
   */
  logDate?: string;
}

function buildLogDate(xpType: XPEventType, timezone: string): string {
  const localDateKey = formatLocalDateKey(timezone);

  if (MULTI_OCCURRENCE_XP_TYPES.has(xpType)) {
    // Sufixo aleatório de 4 caracteres base36 reduz a colisão de dois awards no
    // mesmo milissegundo de "provável sob carga" para astronomicamente improvável,
    // sem precisar de crypto.randomUUID() completo.
    const uniqueSuffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    return `${localDateKey}_${uniqueSuffix}`;
  }

  return localDateKey;
}

function resolveAwardAmount(xpType: XPEventType, customAmount?: number): number {
  const amount = customAmount ?? XP_EVENTS[xpType];

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new RangeError('XP amount must be a positive integer.');
  }

  return amount;
}

function getLevelName(level: number, locale: UserLocale): string {
  if (level <= LEVEL_NAMES[locale].length) {
    return LEVEL_NAMES[locale][level - 1];
  }

  return `Guru ${level}`;
}

export async function awardXP(
  userId: string,
  xpType: XPEventType,
  timezone: string,
  customAmount?: number,
  options: AwardXPOptions = {}
): Promise<AwardXPResult> {
  if (options.logDate !== undefined && !XP_LOG_DATE_PATTERN.test(options.logDate)) {
    throw new RangeError('XP logDate has an invalid format.');
  }
  const logDate = options.logDate ?? buildLogDate(xpType, timezone);
  const amount = resolveAwardAmount(xpType, customAmount);

  try {
    await XPLogModel.insertOne({
      userId,
      xpType,
      logDate,
      amount,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const currentUser = await UserModel.findById(userId).select({ totalXP: 1 }).lean();

      return {
        awarded: false,
        amount: 0,
        newTotalXP: currentUser?.totalXP ?? 0,
        leveledUp: false,
        newLevel: null,
      };
    }

    throw err;
  }

  const updatedUser = await UserModel.findOneAndUpdate(
    { _id: userId },
    {
      $inc: {
        totalXP: amount,
      },
    },
    {
      new: true,
    }
  )
    .select({
      totalXP: 1,
      lastLevelUp: 1,
      pushToken: 1,
      notificationPreferences: 1,
      locale: 1,
    })
    .lean();

  if (!updatedUser) {
    throw new Error('User not found.');
  }

  const newTotalXP = updatedUser.totalXP;
  const levelBefore = calculateLevel(newTotalXP - amount);
  const levelAfter = calculateLevel(newTotalXP);
  const leveledUp = levelAfter.level > levelBefore.level;
  const shouldPersistLevelUp = leveledUp && (updatedUser.lastLevelUp?.level ?? 0) < levelAfter.level;

  let shouldSendLevelUpNotification = false;

  if (shouldPersistLevelUp) {
    const levelUpUpdateResult = await UserModel.updateOne(
      {
        _id: userId,
        $or: [
          { 'lastLevelUp.level': { $lt: levelAfter.level } },
          { lastLevelUp: { $exists: false } },
        ],
      },
      {
        $set: {
          lastLevelUp: {
            level: levelAfter.level,
            awardedAt: new Date(),
          },
        },
      }
    );

    shouldSendLevelUpNotification = levelUpUpdateResult.modifiedCount > 0;
  }

  if (
    shouldSendLevelUpNotification
    && typeof updatedUser.pushToken === 'string'
    && updatedUser.pushToken.trim().length > 0
    && (updatedUser.notificationPreferences?.levelUp ?? true)
  ) {
    const locale = updatedUser.locale === 'pt-BR' ? 'pt-BR' : 'en';
    const levelName = getLevelName(levelAfter.level, locale);
    const title = locale === 'pt-BR' ? 'Subiu de Nível! 🎉' : 'Level Up! 🎉';
    const body = locale === 'pt-BR' ? `${levelName} — Continue assim!` : `${levelName} — Keep it up!`;

    // Background: o app já mostra sua própria celebração local via leveledUp/newLevel
    // na resposta — o push só importa se o app estiver em background, então não há
    // motivo pra bloquear a resposta HTTP numa chamada externa ao Expo Push.
    void sendNotificationBatch([
      {
        pushToken: updatedUser.pushToken,
        title,
        body,
        data: {
          deepLink: LEVEL_UP_DEEP_LINK,
          type: LEVEL_UP_NOTIFICATION_TYPE,
        },
        priority: 'high',
      },
    ])
      .then(notificationResult => cleanInvalidTokens(notificationResult.invalidTokens))
      .catch(err => {
        logger.error('background/task-failed', '[xp.service] level-up push notification failed', describeErrorForLog(err));
      });
  }

  // CP-N1.4b: o XP agora pode descer (revokeXP). Voltar a um nível já
  // alcançado não é "subir de nível": sem push E sem a celebração do app
  // (leveledUp/newLevel na resposta). Só um nível acima do último avisado.
  return {
    awarded: true,
    amount,
    newTotalXP,
    leveledUp: shouldPersistLevelUp,
    newLevel: shouldPersistLevelUp ? levelAfter.level : null,
  };
}

export interface RevokeXPResult {
  revoked: boolean;
  /** XP tirado (o amount gravado no XPLog); 0 se nada foi tirado. */
  amount: number;
  newTotalXP: number;
}

/**
 * CP-N1.4b — Tira o XP de UMA chave (userId, xpType, logDate): apaga o XPLog
 * e desconta o amount gravado nele do totalXP, sem deixar negativo.
 * Idempotente: sem o XPLog (já tirado, nunca dado ou expirado pelo TTL), não
 * faz nada — dois pedidos ao mesmo tempo tiram uma vez só (findOneAndDelete
 * é atômico). O nível é derivado do totalXP e pode descer; nenhuma
 * notificação, e lastLevelUp NÃO desce (subir de novo a um nível já avisado
 * não avisa de novo).
 */
export async function revokeXP(userId: string, xpType: XPEventType, logDate: string): Promise<RevokeXPResult> {
  const removed = await XPLogModel.findOneAndDelete({ userId, xpType, logDate })
    .select({ amount: 1 })
    .lean<{ amount?: number }>();
  const amount = removed && Number.isInteger(removed.amount) && (removed.amount as number) > 0 ? (removed.amount as number) : 0;

  if (!removed || amount === 0) {
    const currentUser = await UserModel.findById(userId).select({ totalXP: 1 }).lean();
    return { revoked: Boolean(removed), amount: 0, newTotalXP: currentUser?.totalXP ?? 0 };
  }

  // Pipeline: desconta e trava em 0 numa escrita só (sem ler antes).
  const updatedUser = await UserModel.findOneAndUpdate(
    { _id: userId },
    [{ $set: { totalXP: { $max: [0, { $subtract: [{ $ifNull: ['$totalXP', 0] }, amount] }] } } }],
    { new: true }
  )
    .select({ totalXP: 1 })
    .lean();

  return { revoked: true, amount, newTotalXP: updatedUser?.totalXP ?? 0 };
}
