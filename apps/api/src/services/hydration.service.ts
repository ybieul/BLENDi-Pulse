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
// • CP-N2.1: os registros do dia em ordem de hora (o Diário lista) e apagar
//   um registro do próprio usuário (DELETE /hydration-logs/:id). Sem janela
//   de datas para apagar — a mesma regra do DELETE /food-logs.
// • CP-N4.5: a hora do toque (loggedAt) é gravada se cair no dia do registro
//   (resolveLoggedAt); os registros do dia saem na ordem da hora que VALE
//   (effectiveLoggedAt), não na do envio.

import {
  effectiveLoggedAt,
  isLocalDate,
  isStreakEligible,
  resolveLoggedAt,
  type CreateHydrationLogData,
  type LocalDate,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { HydrationLogModel, type IHydrationLog } from '../models/HydrationLog';
import type { ApiError } from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';
import { assertWithinWindow, isDuplicateKeyError } from './foodLog.service';

export type StoredHydrationLog = IHydrationLog & { _id: mongoose.Types.ObjectId };

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

type TimedLog = Pick<StoredHydrationLog, '_id' | 'createdAt' | 'loggedAt'>;

/** CP-N4.5 — pela hora que vale (empate: _id, a ordem de gravação). */
function byLoggedAt(a: TimedLog, b: TimedLog): number {
  return effectiveLoggedAt(a).getTime() - effectiveLoggedAt(b).getTime() || String(a._id).localeCompare(String(b._id));
}

/** Registros de um dia (mais recente primeiro, pela hora que vale). */
export async function findHydrationLogsForDay(userId: unknown, localDate: LocalDate): Promise<StoredHydrationLog[]> {
  const logs = await HydrationLogModel.find({ userId: toObjectId(userId), localDate })
    .sort({ createdAt: -1 })
    .lean<StoredHydrationLog[]>();
  return logs.sort((a, b) => byLoggedAt(b, a));
}

export type HydrationEntry = Pick<StoredHydrationLog, '_id' | 'amountMl' | 'createdAt' | 'clientRequestId' | 'loggedAt'>;

/** CP-N2.1 — Registros de um dia em ordem de hora (mais antigo primeiro), só os campos da resposta. */
export async function findHydrationEntriesForDay(userId: unknown, localDate: LocalDate): Promise<HydrationEntry[]> {
  const entries = await HydrationLogModel.find({ userId: toObjectId(userId), localDate })
    .sort({ createdAt: 1, _id: 1 })
    .select({ amountMl: 1, createdAt: 1, clientRequestId: 1, loggedAt: 1 })
    .lean<HydrationEntry[]>();
  return entries.sort(byLoggedAt);
}

export const HYDRATION_LOG_ERROR_CODES = {
  /** CP-N2.1 — não existe, é de outra pessoa ou o id não é um ObjectId. */
  notFound: 'hydrationLog/not-found',
} as const;

function hydrationNotFound(): ApiError {
  return Object.assign(new Error('Hydration log not found.'), {
    statusCode: 404,
    code: HYDRATION_LOG_ERROR_CODES.notFound,
  }) as ApiError;
}

/**
 * CP-N2.1 — DELETE /hydration-logs/:id: apaga de verdade um registro do
 * próprio usuário. Devolve o dia gravado (null em registro anterior ao
 * backfill, sem localDate: não conta para dia nenhum) para quem chama rodar
 * o ponto único de efeitos. Outro usuário, inexistente ou id inválido → 404.
 */
export async function deleteHydrationLog(
  user: { _id: unknown; timezone: string },
  id: string,
  now: Date
): Promise<{ localDate: LocalDate | null }> {
  const userId = user._id;
  if (!/^[a-f0-9]{24}$/i.test(id)) throw hydrationNotFound();
  const owner = toObjectId(userId);
  const current = await HydrationLogModel.findOne({ _id: new mongoose.Types.ObjectId(id), userId: owner })
    .select({ localDate: 1 })
    .lean<{ _id: mongoose.Types.ObjectId; localDate?: string }>();
  if (!current) throw hydrationNotFound();
  // CP-N4.1 — fora da janela de escrita, a mesma recusa do POST. Registro sem
  // localDate (anterior ao backfill) não conta para dia nenhum: pode sair.
  if (isLocalDate(current.localDate)) assertWithinWindow(current.localDate, user.timezone, now);
  const result = await HydrationLogModel.deleteOne({ _id: current._id, userId: owner });
  // Apagado por outro pedido entre a leitura e a escrita.
  if (result.deletedCount === 0) throw hydrationNotFound();
  return { localDate: isLocalDate(current.localDate) ? current.localDate : null };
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

  // CP-N4.5 — hora do toque: só no dia do registro e sem futuro além da folga.
  const loggedAt = resolveLoggedAt(input.loggedAt, localDate, user.timezone, now);
  let log: StoredHydrationLog;
  try {
    const doc = await HydrationLogModel.create({
      userId,
      amountMl: input.amountMl,
      localDate,
      ...(clientRequestId !== undefined && { clientRequestId }),
      ...(loggedAt && { loggedAt }),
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
