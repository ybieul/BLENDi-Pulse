// apps/api/src/services/dailyTarget.service.ts
// CP-N1.1 — Meta de cada dia (DailyTarget). Decisão do Gabriel (08/12):
// • gravada no primeiro registro do dia (ensureDailyTarget) e sempre que a
//   pessoa muda as metas (recordTargetChange);
// • dia sem meta gravada usa a última anterior a ele; sem nenhuma, a meta
//   atual do perfil (getTargetsForDate).
//
// Dois cuidados além da regra (relatório do CP-N1.1):
// • Registro RETROATIVO num dia sem meta gravada congela a meta que valia
//   naquele dia (a última anterior), não a atual: lançar hoje a refeição de
//   anteontem não pode puxar a meta nova para anteontem.
// • Mudar a meta também atualiza dias FUTUROS já gravados (a folga de +1 dia
//   da janela): a meta de amanhã registrada antes da mudança não pode ficar
//   com o valor antigo.
//
// "Hoje" é sempre no fuso da conta (todayLocalDateKey: fuso inválido → 400).

import {
  resolveDailyTargets,
  roundNutrient,
  type DailyTargetSource,
  type LocalDate,
  type NutritionTargets,
  type TargetResolution,
  type UserGoal,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { DailyTargetModel, type IDailyTarget } from '../models/DailyTarget';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { todayLocalDateKey } from '../utils/timezone.utils';

/** Campos do User que a meta do dia lê (use em .select()). */
export const TARGET_USER_FIELDS = {
  timezone: 1,
  goal: 1,
  dailyCalorieTarget: 1,
  dailyProteinTarget: 1,
  dailyCarbTarget: 1,
  dailyFatTarget: 1,
  dailyHydrationTarget: 1,
} as const;

export interface TargetUser {
  /** ObjectId ou o texto dele (documento do Mongoose, lean ou id do token). */
  _id: unknown;
  timezone: string;
  goal?: UserGoal | null;
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number | null;
  dailyFatTarget?: number | null;
  dailyHydrationTarget?: number | null;
}

export interface TargetSnapshot {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  hydrationMl: number;
  goal: UserGoal | null;
}

const DEFAULT_SOURCE: DailyTargetSource = 'user_profile';
const DUPLICATE_KEY_ERROR = 11000;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR;
}

function toObjectId(id: TargetUser['_id']): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/**
 * Metas atuais do perfil pela função única (resolveDailyTargets, CP-N1.3):
 * carboidrato ausente = o que sobra das calorias; gordura ausente = 30% das
 * kcal ÷ 9; água ausente = padrão do shared. Os mesmos valores do GET
 * /users/me e das outras respostas.
 */
export function snapshotFromUser(user: TargetUser): TargetSnapshot {
  const targets = resolveDailyTargets(user);

  return {
    calories: roundNutrient(targets.calories),
    protein: roundNutrient(targets.protein),
    carbs: roundNutrient(targets.carbs),
    fat: roundNutrient(targets.fat),
    hydrationMl: roundNutrient(targets.hydrationMl),
    goal: user.goal ?? null,
  };
}

type StoredTarget = Pick<IDailyTarget, 'localDate' | 'calories' | 'protein' | 'carbs' | 'fat' | 'hydrationMl' | 'goal' | 'source'>;

/**
 * Meta gravada. Dia gravado antes do CP-N1.3 com carbo null (conta sem meta
 * de carbo) recebe, na leitura, o carbo derivado das metas DAQUELE dia (mesma
 * função) — o documento não é reescrito.
 */
function snapshotFromStored(doc: StoredTarget): TargetSnapshot {
  const carbs =
    typeof doc.carbs === 'number'
      ? doc.carbs
      : roundNutrient(
          resolveDailyTargets({
            dailyCalorieTarget: doc.calories,
            dailyProteinTarget: doc.protein,
            dailyFatTarget: doc.fat,
          }).carbs
        );
  return {
    calories: doc.calories,
    protein: doc.protein,
    carbs,
    fat: doc.fat,
    hydrationMl: doc.hydrationMl,
    goal: doc.goal ?? null,
  };
}

function toTargets(
  localDate: LocalDate,
  snapshot: TargetSnapshot,
  resolution: TargetResolution,
  source: DailyTargetSource = DEFAULT_SOURCE
): NutritionTargets {
  return { localDate, ...snapshot, source, resolution };
}

const STORED_FIELDS = { _id: 0, localDate: 1, calories: 1, protein: 1, carbs: 1, fat: 1, hydrationMl: 1, goal: 1, source: 1 };

async function findStored(userId: mongoose.Types.ObjectId, localDate: LocalDate): Promise<StoredTarget | null> {
  return DailyTargetModel.findOne({ userId, localDate }).select(STORED_FIELDS).lean<StoredTarget>();
}

async function findLastBefore(userId: mongoose.Types.ObjectId, localDate: LocalDate): Promise<StoredTarget | null> {
  return DailyTargetModel.findOne({ userId, localDate: { $lt: localDate } })
    .sort({ localDate: -1 })
    .select(STORED_FIELDS)
    .lean<StoredTarget>();
}

/**
 * Meta do dia: a gravada para ele; senão a última anterior; senão a atual
 * (sem gravar nada).
 */
export async function getTargetsForDate(user: TargetUser, localDate: LocalDate): Promise<NutritionTargets> {
  const userId = toObjectId(user._id);
  const own = await findStored(userId, localDate);
  if (own) return toTargets(localDate, snapshotFromStored(own), 'day', own.source);

  const previous = await findLastBefore(userId, localDate);
  if (previous) return toTargets(localDate, snapshotFromStored(previous), 'previous', previous.source);

  return toTargets(localDate, snapshotFromUser(user), 'current');
}

/**
 * Metas de todos os dias de `days` (em ordem crescente) com DUAS consultas:
 * as gravadas no intervalo e a última antes dele. Mesma regra de
 * getTargetsForDate, dia a dia.
 */
export async function getTargetsForDates(
  user: TargetUser,
  days: readonly LocalDate[]
): Promise<Map<LocalDate, NutritionTargets>> {
  const result = new Map<LocalDate, NutritionTargets>();
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return result;

  const userId = toObjectId(user._id);
  const [inRange, previous] = await Promise.all([
    DailyTargetModel.find({ userId, localDate: { $gte: first, $lte: last } })
      .sort({ localDate: 1 })
      .select(STORED_FIELDS)
      .lean<StoredTarget[]>(),
    findLastBefore(userId, first),
  ]);

  const byDate = new Map(inRange.map(doc => [doc.localDate, doc]));
  let carried: StoredTarget | null = previous;
  const current = snapshotFromUser(user);

  for (const day of days) {
    const own = byDate.get(day);
    if (own) {
      result.set(day, toTargets(day, snapshotFromStored(own), 'day', own.source));
      carried = own;
    } else if (carried) {
      result.set(day, toTargets(day, snapshotFromStored(carried), 'previous', carried.source));
    } else {
      result.set(day, toTargets(day, current, 'current'));
    }
  }
  return result;
}

/**
 * Garante a meta gravada do dia (primeiro registro do dia). Nunca sobrescreve
 * um dia já gravado ($setOnInsert). Dia passado sem meta congela a que valia
 * nele (a última anterior; sem nenhuma, a atual); hoje e amanhã, a atual.
 */
export async function ensureDailyTarget(user: TargetUser, localDate: LocalDate, now: Date): Promise<void> {
  const userId = toObjectId(user._id);
  if (await findStored(userId, localDate)) return;

  const today = todayLocalDateKey(user.timezone, now);
  let snapshot = snapshotFromUser(user);
  let source = DEFAULT_SOURCE;
  if (localDate < today) {
    const previous = await findLastBefore(userId, localDate);
    if (previous) {
      snapshot = snapshotFromStored(previous);
      source = previous.source;
    }
  }

  try {
    await DailyTargetModel.updateOne(
      { userId, localDate },
      { $setOnInsert: { ...snapshot, source } },
      { upsert: true }
    );
  } catch (error) {
    // Dois registros do mesmo dia ao mesmo tempo: o outro já gravou.
    if (!isDuplicateKeyError(error)) throw error;
  }
}

/**
 * Metas mudaram: grava a meta de HOJE (fuso da conta) com os valores novos e
 * atualiza os dias futuros já gravados. Passe o usuário DEPOIS da gravação.
 */
export async function recordTargetChange(user: TargetUser, now: Date): Promise<void> {
  const userId = toObjectId(user._id);
  const today = todayLocalDateKey(user.timezone, now);
  const snapshot = snapshotFromUser(user);
  const upsertToday = () =>
    DailyTargetModel.updateOne(
      { userId, localDate: today },
      { $set: { ...snapshot, source: DEFAULT_SOURCE } },
      { upsert: true }
    );

  try {
    await upsertToday();
  } catch (error) {
    // Corrida com outro upsert do mesmo dia: o documento já existe, o $set passa.
    if (!isDuplicateKeyError(error)) throw error;
    await upsertToday();
  }

  await DailyTargetModel.updateMany(
    { userId, localDate: { $gt: today } },
    { $set: { ...snapshot, source: DEFAULT_SOURCE } }
  );
}

/**
 * Melhor esforço para os pontos que gravam metas (perfil, onboarding,
 * criação de conta): chamado DEPOIS da gravação dar certo; falha só loga
 * (sem id, sem valor) e nunca muda a resposta.
 */
export async function recordTargetChangeSafely(user: TargetUser | null | undefined, now: Date): Promise<void> {
  if (!user) return;
  try {
    await recordTargetChange(user, now);
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao gravar a meta do dia (mudança de metas).', {
      operation: 'record',
      ...describeErrorForLog(error),
    });
  }
}

/** Melhor esforço para o registro de refeição: a refeição já foi gravada. */
export async function ensureDailyTargetSafely(user: TargetUser, localDate: LocalDate, now: Date): Promise<void> {
  try {
    await ensureDailyTarget(user, localDate, now);
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao gravar a meta do dia (primeiro registro).', {
      operation: 'ensure',
      ...describeErrorForLog(error),
    });
  }
}

/** true se o $set de um update de usuário mexe em meta ou goal (gatilho de recordTargetChange). */
export function touchesDailyTargets(updates: Record<string, unknown>): boolean {
  return [
    'goal',
    'dailyCalorieTarget',
    'dailyProteinTarget',
    'dailyCarbTarget',
    'dailyFatTarget',
    'dailyHydrationTarget',
  ].some(key => updates[key] !== undefined);
}
