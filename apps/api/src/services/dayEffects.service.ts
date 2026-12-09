// apps/api/src/services/dayEffects.service.ts
// CP-N1.4a — PONTO ÚNICO DE EFEITOS: todo registro (comida, blend, água,
// suplemento) chama onDayChanged depois de ser criado, editado (dia antigo e
// dia novo) ou apagado. Regras do streak em packages/shared/src/dates/streak.ts.
//
// Neste CP ele:
//   1. para cada dia: existe registro ELEGÍVEL → garante o ActivityDay; não
//      existe → apaga o ActivityDay (o dia é sempre DERIVADO dos registros);
//   2. recalcula o streak pelos ActivityDay e grava em User (currentStreak,
//      lastStreakDate e longestStreak, que nunca diminui);
//   3. devolve { currentStreak, longestStreak } para quem responde com ele
//      (o blend);
//   4. CP-N1.4b: confere as metas de cada dia (dayGoals.syncDayGoals) — dá
//      XP só no dia em que o registro que disparou é elegível
//      (eligibleLocalDate), tira de qualquer dia cuja meta deixou de bater —
//      e devolve o XP desta ação em `goals`.
//
// Quem chama:
//   • onde a resposta NÃO depende do streak → onDayChangedSafely (melhor
//     esforço: falha só loga 'background/task-failed', sem dado nenhum);
//   • o blend → onDayChangedSafely e usa o resultado (falha → o streak
//     efetivo que a conta já tinha).
//
// Concorrência: dois recálculos da mesma conta ao mesmo tempo (fila offline
// mandando ontem e hoje) — cada um soma 1 em User.streakRevision ANTES de ler
// os dias e só grava se ninguém somou depois. O último a somar leu depois de
// todas as escritas de ActivityDay anteriores, então o valor que fica é o
// mais novo. longestStreak usa $max e entra mesmo para quem perdeu.
//
// Registros "legados" ainda contam: BlendLog sem localDate (anterior ao
// CP-N1.2, sem FoodLog até a migração do CP-N1.5) conta pelo dia do createdAt
// no fuso da conta — o mesmo critério do script backfill-activity-days, para
// um recálculo não apagar o dia que o script criou.
//
// Logs: nada de dia, id, quantidade ou registro.

import {
  computeStreak,
  endOfLocalDayUtcExclusive,
  isLocalDate,
  startOfLocalDayUtc,
  type LocalDate,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { ActivityDayModel } from '../models/ActivityDay';
import { BlendLogModel } from '../models/BlendLog';
import { FoodLogModel } from '../models/FoodLog';
import { HydrationLogModel } from '../models/HydrationLog';
import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel } from '../models/User';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { todayLocalDateKey } from '../utils/timezone.utils';
import {
  EMPTY_DAY_GOALS_RESULT,
  loadDayGoalsUser,
  mergeDayGoalsResults,
  syncDayGoals,
  type DayGoalsResult,
} from './dayGoals.service';

export interface DayChange {
  userId: unknown;
  /** Fuso da conta. */
  timeZone: string;
  /** Dias que mudaram (repetidos e textos inválidos são ignorados). */
  localDates: readonly string[];
  now: Date;
  /**
   * CP-N1.4b — o dia em que o registro que disparou é ELEGÍVEL
   * (streakEligible): só nele as metas podem DAR XP e marcar missão. Ausente
   * (apagar, registro atrasado): as metas de todos os dias só podem TIRAR XP.
   */
  eligibleLocalDate?: string | null;
}

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
}

/** CP-N1.4b — streak e o resultado das metas (XP desta ação). */
export interface DayEffectsResult extends StreakState {
  goals: DayGoalsResult;
}

/** Tamanho do lote na leitura dos ActivityDay (para no primeiro buraco). */
export const ACTIVITY_DAY_BATCH_SIZE = 62;

const DUPLICATE_KEY_ERROR = 11000;
/** Registro sem o campo (anterior ao CP-N1.4a) conta como elegível. */
const ELIGIBLE = { streakEligible: { $ne: false } } as const;

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/** true se o dia tem pelo menos um registro elegível (para na primeira coleção que tiver). */
export async function hasEligibleRecordOn(
  userId: mongoose.Types.ObjectId,
  localDate: LocalDate,
  timeZone: string
): Promise<boolean> {
  if (await FoodLogModel.exists({ userId, localDate, ...ELIGIBLE })) return true;
  if (await HydrationLogModel.exists({ userId, localDate, ...ELIGIBLE })) return true;
  if (await SupplementLogModel.exists({ userId, logDate: localDate, ...ELIGIBLE })) return true;
  // BlendLog legado (sem localDate): pelo createdAt no dia local da conta.
  // `localDate: null` pega o campo ausente; usa o índice (userId, createdAt).
  const legacyBlend = await BlendLogModel.exists({
    userId,
    localDate: null,
    createdAt: { $gte: startOfLocalDayUtc(localDate, timeZone), $lt: endOfLocalDayUtcExclusive(localDate, timeZone) },
  });
  return Boolean(legacyBlend);
}

/** Garante (ou apaga) o ActivityDay do dia conforme os registros. */
async function syncActivityDay(userId: mongoose.Types.ObjectId, localDate: LocalDate, timeZone: string): Promise<void> {
  if (!(await hasEligibleRecordOn(userId, localDate, timeZone))) {
    await ActivityDayModel.deleteOne({ userId, localDate });
    return;
  }
  try {
    await ActivityDayModel.updateOne(
      { userId, localDate },
      { $setOnInsert: { userId, localDate } },
      { upsert: true }
    );
  } catch (error) {
    // Dois upserts do mesmo dia ao mesmo tempo: o outro criou.
    if ((error as { code?: unknown }).code !== DUPLICATE_KEY_ERROR) throw error;
  }
}

/**
 * Dias ativos do mais recente para trás, em lotes, parando no primeiro
 * buraco (o streak não precisa de nada antes dele).
 */
async function readActiveRun(userId: mongoose.Types.ObjectId, today: LocalDate): Promise<LocalDate[]> {
  const collected: LocalDate[] = [];
  let upperBound: { $lte: LocalDate } | { $lt: LocalDate } = { $lte: today };
  for (;;) {
    const batch: Array<{ localDate: string }> = await ActivityDayModel.find({ userId, localDate: upperBound })
      .sort({ localDate: -1 })
      .limit(ACTIVITY_DAY_BATCH_SIZE)
      .select({ localDate: 1 })
      .lean<Array<{ localDate: string }>>();
    const dates: LocalDate[] = batch.map(row => row.localDate).filter(isLocalDate);
    collected.push(...dates);
    const oldest: LocalDate | undefined = dates[dates.length - 1];
    if (batch.length < ACTIVITY_DAY_BATCH_SIZE || oldest === undefined) return collected;
    // Já quebrou (ou nem começa hoje/ontem): o resto não muda o resultado.
    if (computeStreak(collected, today).current < collected.length) return collected;
    upperBound = { $lt: oldest };
  }
}

/** Recalcula o streak pelos ActivityDay e grava em User. */
async function recomputeStreak(userId: mongoose.Types.ObjectId, timeZone: string, now: Date): Promise<StreakState> {
  const ticket = await UserModel.findByIdAndUpdate(userId, { $inc: { streakRevision: 1 } }, { new: true })
    .select({ streakRevision: 1, longestStreak: 1 })
    .lean<{ streakRevision?: number; longestStreak?: number }>();
  if (!ticket) return { currentStreak: 0, longestStreak: 0 };

  const today = todayLocalDateKey(timeZone, now);
  const { current, lastActiveDate } = computeStreak(await readActiveRun(userId, today), today);
  const update = lastActiveDate
    ? { $set: { currentStreak: current, lastStreakDate: lastActiveDate }, $max: { longestStreak: current } }
    : { $set: { currentStreak: current }, $unset: { lastStreakDate: 1 }, $max: { longestStreak: current } };

  const written = await UserModel.updateOne({ _id: userId, streakRevision: ticket.streakRevision }, update);
  if (written.matchedCount === 0) {
    // Um recálculo mais novo vai gravar o valor certo; o recorde entra mesmo assim.
    await UserModel.updateOne({ _id: userId }, { $max: { longestStreak: current } });
  }
  return { currentStreak: current, longestStreak: Math.max(ticket.longestStreak ?? 0, current) };
}

/**
 * Ponto único de efeitos. Chame depois de gravar (criar, editar ou apagar)
 * qualquer registro, com todos os dias que mudaram. Lança em erro de banco ou
 * fuso inválido; use onDayChangedSafely onde a resposta não depende dele.
 */
export async function onDayChanged(change: DayChange): Promise<DayEffectsResult> {
  const userId = toObjectId(change.userId);
  const dates = [...new Set(change.localDates)].filter(isLocalDate);
  // Fuso inválido → 400 'timezone/invalid' antes de mexer em qualquer coisa.
  todayLocalDateKey(change.timeZone, change.now);

  for (const localDate of dates) await syncActivityDay(userId, localDate, change.timeZone);

  const streak = await recomputeStreak(userId, change.timeZone, change.now);

  // CP-N1.4b — XP e missões das metas de cada dia (dayGoals.service). Falha
  // aqui não derruba o streak já gravado: loga sem dado e segue sem XP.
  const goals = await syncGoalsSafely(userId, dates, change);

  // ── Ponto de extensão (NÃO implementado neste CP) ─────────────────────────
  // CP-N1.4c — Relatório semanal: marcar as semanas de `dates` para refazer
  //   (weekStartLocalDate) e usar os ActivityDay em vez dos dias com blend.
  return { ...streak, goals };
}

async function syncGoalsSafely(
  userId: mongoose.Types.ObjectId,
  dates: readonly LocalDate[],
  change: DayChange
): Promise<DayGoalsResult> {
  if (dates.length === 0) return { ...EMPTY_DAY_GOALS_RESULT, goalsHit: [] };
  try {
    const user = await loadDayGoalsUser(userId);
    if (!user) return { ...EMPTY_DAY_GOALS_RESULT, goalsHit: [] };
    // A conta usa o fuso já validado pelo onDayChanged.
    const goalsUser = { ...user, timezone: change.timeZone };
    const results: DayGoalsResult[] = [];
    for (const localDate of dates) {
      results.push(
        await syncDayGoals({ user: goalsUser, localDate, now: change.now, eligible: localDate === change.eligibleLocalDate })
      );
    }
    return mergeDayGoalsResults(results);
  } catch (error) {
    logger.error('background/task-failed', '[dayEffects.service] syncDayGoals failed', describeErrorForLog(error));
    return { ...EMPTY_DAY_GOALS_RESULT, goalsHit: [] };
  }
}

/**
 * Melhor esforço: falha só loga 'background/task-failed' (sem dado) e
 * devolve null. O registro já foi gravado; o próximo registro do dia (ou o
 * script backfill-activity-days) recalcula.
 */
export async function onDayChangedSafely(change: DayChange): Promise<DayEffectsResult | null> {
  try {
    return await onDayChanged(change);
  } catch (error) {
    logger.error('background/task-failed', '[dayEffects.service] onDayChanged failed', describeErrorForLog(error));
    return null;
  }
}
