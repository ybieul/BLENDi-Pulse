// apps/api/src/services/hydration.service.ts
// CP-N1.3 — Água no diário: gravação com dia local e id do envio, e as somas
// por dia que /hydration-logs e /nutrition usam.
//
// • Toda soma é pelo localDate GRAVADO no registro (índice userId+localDate),
//   nunca por createdAt nem $dateToString.
// • Reenvio do mesmo clientRequestId devolve o registro já gravado (sem
//   duplicar e sem repetir efeitos), mesmo que a janela de datas já tenha
//   fechado — a resposta do primeiro envio pode ter se perdido.
// • localDate enviado passa pela janela do diário (isWithinBackdateWindow no
//   fuso da conta) com o MESMO erro do FoodLog ('foodLog/date-out-of-window'):
//   é a mesma regra e o app já tem a tradução.
// • CP-N1.4a: streakEligible decidido na gravação (isStreakEligible no fuso
//   da conta); o reenvio não recalcula. O controller chama o ponto único de
//   efeitos só quando gravou agora.
// • Nenhum log com quantidade de água.

import { isStreakEligible, type CreateHydrationLogData, type LocalDate } from '@blendi/shared';
import mongoose from 'mongoose';

import { HydrationLogModel, type IHydrationLog } from '../models/HydrationLog';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';
import { assertWithinWindow, isDuplicateKeyError } from './foodLog.service';

export type StoredHydrationLog = IHydrationLog & { _id: mongoose.Types.ObjectId };

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/** Registros de um dia (mais recente primeiro). */
export async function findHydrationLogsForDay(userId: unknown, localDate: LocalDate): Promise<StoredHydrationLog[]> {
  return HydrationLogModel.find({ userId: toObjectId(userId), localDate })
    .sort({ createdAt: -1 })
    .lean<StoredHydrationLog[]>();
}

/** Soma (ml) de um dia. */
export async function sumHydrationForDay(userId: unknown, localDate: LocalDate): Promise<number> {
  const totals = await sumHydrationByDay(userId, localDate, localDate);
  return totals.get(localDate) ?? 0;
}

/** Soma (ml) por dia de `from` a `to` (inclusive) numa consulta só. Dia sem registro não aparece. */
export async function sumHydrationByDay(userId: unknown, from: LocalDate, to: LocalDate): Promise<Map<string, number>> {
  const rows = await HydrationLogModel.aggregate<{ _id: string; totalMl: number }>([
    { $match: { userId: toObjectId(userId), localDate: { $gte: from, $lte: to } } },
    { $group: { _id: '$localDate', totalMl: { $sum: '$amountMl' } } },
  ]);
  return new Map(rows.map(row => [row._id, row.totalMl]));
}

export interface CreateHydrationLogResult {
  /** false = reenvio do mesmo clientRequestId (nada novo gravado). */
  created: boolean;
  log: StoredHydrationLog;
  /** Hoje no fuso da conta (o dia dos efeitos e do total da resposta). */
  today: LocalDate;
}

/** POST /hydration-logs: grava (ou devolve o já gravado no reenvio). */
export async function createHydrationLog(
  user: TargetUser,
  input: CreateHydrationLogData,
  now: Date
): Promise<CreateHydrationLogResult> {
  const userId = toObjectId(user._id);
  // Valida o fuso da conta antes de tudo (400 'timezone/invalid', como antes).
  const today = todayLocalDateKey(user.timezone, now);
  const { clientRequestId } = input;
  const findExisting = () =>
    HydrationLogModel.findOne({ userId, clientRequestId }).lean<StoredHydrationLog>();

  if (clientRequestId) {
    const existing = await findExisting();
    if (existing) return { created: false, log: existing, today };
  }

  const localDate = input.localDate ?? today;
  if (input.localDate !== undefined) assertWithinWindow(input.localDate, user.timezone, now);

  let log: StoredHydrationLog;
  try {
    const doc = await HydrationLogModel.create({
      userId,
      amountMl: input.amountMl,
      localDate,
      ...(clientRequestId !== undefined && { clientRequestId }),
      streakEligible: isStreakEligible(localDate, user.timezone, now),
    });
    log = doc.toObject() as StoredHydrationLog;
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: o outro gravou primeiro.
    if (!clientRequestId || !isDuplicateKeyError(error)) throw error;
    const winner = await findExisting();
    if (!winner) throw error;
    return { created: false, log: winner, today };
  }

  // Primeiro registro do dia congela a meta do dia (mesma regra do FoodLog).
  await ensureDailyTargetSafely(user, localDate as LocalDate, now);
  return { created: true, log, today };
}
