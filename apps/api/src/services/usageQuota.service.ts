// apps/api/src/services/usageQuota.service.ts
// CP-N0.4 — Cotas do contador de calorias (UsageCounter): consumir, devolver
// e consultar, de forma atômica. Ainda sem uso em rota: o contador de
// calorias passa a usar quando cada função for implementada. As cotas do
// Pulse AI e do Pantry continuam nos campos do User (não migradas).
//
// Regras:
// • Período preso à chave (USAGE_QUOTAS no shared): chamar com outro período
//   lança — senão a mesma chave viraria dois contadores e o limite dobraria.
// • Dia e semana são do fuso da CONTA (todayLocalDate/weekStartLocalDate do
//   CP-N0.3); a renovação (resetsAt) é a meia-noite local do dia seguinte ou
//   da próxima segunda-feira, correta em horário de verão.
// • Plano: o serviço NÃO lê o plano. Quem chama decide o limite (o do plano
//   grátis, o teto do Pro ou Infinity = sem limite, só contando).
// • Atomicidade: um findOneAndUpdate com o filtro `count < limit` e upsert,
//   sobre o índice único (userId, key, periodKey). Duas requisições ao mesmo
//   tempo nunca passam do limite; a corrida do primeiro registro do período
//   (dois upserts) é resolvida pelo índice único (E11000 → nova tentativa
//   sem upsert).
// • Devolução (refundQuota): use o MESMO `now` do consumo (ou o periodKey
//   devolvido por ele). Uma falha que só volta depois da meia-noite com
//   `new Date()` devolveria no dia novo — e o dia de ontem ficaria cobrado.

import {
  LIFETIME_PERIOD_KEY,
  USAGE_QUOTAS,
  addDays,
  startOfLocalDayUtc,
  todayLocalDate,
  weekStartLocalDate,
  type UsageQuotaKey,
  type UsageQuotaPeriod,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { USAGE_COUNTER_RETENTION_DAYS, UsageCounterModel } from '../models/UsageCounter';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DUPLICATE_KEY_ERROR = 11000;
const MAX_UPSERT_ATTEMPTS = 3;

export interface QuotaRequest {
  userId: string;
  key: UsageQuotaKey;
  period: UsageQuotaPeriod;
  /** Limite do plano decidido por quem chama; Infinity = sem limite (só conta). */
  limit: number;
  /** Fuso IANA da conta. */
  timeZone: string;
  now: Date;
}

export interface QuotaStatus {
  used: number;
  /** null quando o limite é Infinity. */
  remaining: number | null;
  limit: number | null;
  /** Instante UTC da renovação; null para lifetime. */
  resetsAt: Date | null;
  /** Período contado ('YYYY-MM-DD' do dia/segunda-feira, ou 'lifetime'). */
  periodKey: string;
}

export interface ConsumeQuotaResult extends QuotaStatus {
  allowed: boolean;
}

export class UsageQuotaPeriodMismatchError extends Error {
  constructor(key: UsageQuotaKey, period: UsageQuotaPeriod) {
    super(`Usage quota "${key}" is counted per ${USAGE_QUOTAS[key].period}, not per ${period}.`);
    this.name = 'UsageQuotaPeriodMismatchError';
  }
}

interface PeriodWindow {
  periodKey: string;
  resetsAt: Date | null;
  expiresAt: Date | null;
}

/** Período contado, renovação e vencimento do contador para `now` no fuso da conta. */
export function resolveQuotaPeriod(period: UsageQuotaPeriod, timeZone: string, now: Date): PeriodWindow {
  if (period === 'lifetime') {
    return { periodKey: LIFETIME_PERIOD_KEY, resetsAt: null, expiresAt: null };
  }

  const today = todayLocalDate(timeZone, now);
  const start = period === 'day' ? today : weekStartLocalDate(today);
  const resetsAt = startOfLocalDayUtc(addDays(start, period === 'day' ? 1 : 7), timeZone);

  return {
    periodKey: start,
    resetsAt,
    expiresAt: new Date(resetsAt.getTime() + USAGE_COUNTER_RETENTION_DAYS * MS_PER_DAY),
  };
}

function validate(request: QuotaRequest): void {
  if (USAGE_QUOTAS[request.key]?.period !== request.period) {
    throw new UsageQuotaPeriodMismatchError(request.key, request.period);
  }
  if (!mongoose.isValidObjectId(request.userId)) {
    throw new TypeError('usageQuota: invalid userId');
  }
  if (Number.isNaN(request.limit) || request.limit < 0) {
    throw new RangeError('usageQuota: limit must be >= 0 (or Infinity)');
  }
}

function buildStatus(used: number, limit: number, window: PeriodWindow): QuotaStatus {
  const finite = Number.isFinite(limit);
  return {
    used,
    remaining: finite ? Math.max(0, limit - used) : null,
    limit: finite ? limit : null,
    resetsAt: window.resetsAt,
    periodKey: window.periodKey,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR;
}

async function readCount(userId: string, key: UsageQuotaKey, periodKey: string): Promise<number> {
  const doc = await UsageCounterModel.findOne({ userId, key, periodKey }).select({ count: 1 }).lean().exec();
  return typeof doc?.count === 'number' ? doc.count : 0;
}

/**
 * Consome 1 da cota, se couber no limite. Atômico: com 20 pedidos ao mesmo
 * tempo e limite 5, exatamente 5 passam.
 */
export async function consumeQuota(request: QuotaRequest): Promise<ConsumeQuotaResult> {
  validate(request);
  const { userId, key, limit } = request;
  const window = resolveQuotaPeriod(request.period, request.timeZone, request.now);
  const identity = { userId, key, periodKey: window.periodKey };

  if (limit < 1) {
    return { allowed: false, ...buildStatus(await readCount(userId, key, window.periodKey), limit, window) };
  }

  const filter = Number.isFinite(limit) ? { ...identity, count: { $lt: limit } } : identity;
  const update = {
    $inc: { count: 1 },
    ...(window.expiresAt && { $setOnInsert: { expiresAt: window.expiresAt } }),
  };

  for (let attempt = 1; attempt <= MAX_UPSERT_ATTEMPTS; attempt += 1) {
    try {
      const updated = await UsageCounterModel.findOneAndUpdate(filter, update, {
        new: true,
        // Upsert só na primeira tentativa: depois de um E11000 o documento já
        // existe, e não achar pelo filtro quer dizer "limite atingido".
        upsert: attempt === 1,
      })
        .select({ count: 1 })
        .lean()
        .exec();

      if (updated) {
        return { allowed: true, ...buildStatus(updated.count, limit, window) };
      }

      break;
    } catch (error) {
      // O documento do período existe com count >= limite (o upsert tentou
      // criar outro) ou outro pedido criou o primeiro ao mesmo tempo.
      if (!isDuplicateKeyError(error) || attempt === MAX_UPSERT_ATTEMPTS) throw error;
    }
  }

  return { allowed: false, ...buildStatus(await readCount(userId, key, window.periodKey), limit, window) };
}

/** Devolve 1 (falha depois do consumo). Nunca fica negativo. Use o mesmo `now` do consumo. */
export async function refundQuota(request: QuotaRequest): Promise<QuotaStatus> {
  validate(request);
  const { userId, key, limit } = request;
  const window = resolveQuotaPeriod(request.period, request.timeZone, request.now);

  const updated = await UsageCounterModel.findOneAndUpdate(
    { userId, key, periodKey: window.periodKey, count: { $gt: 0 } },
    { $inc: { count: -1 } },
    { new: true }
  )
    .select({ count: 1 })
    .lean()
    .exec();

  const used = updated ? updated.count : await readCount(userId, key, window.periodKey);
  return buildStatus(used, limit, window);
}

/** Para a tela: "2 de 3" e quando renova. Não consome. */
export async function getQuotaStatus(request: QuotaRequest): Promise<QuotaStatus> {
  validate(request);
  const window = resolveQuotaPeriod(request.period, request.timeZone, request.now);
  return buildStatus(await readCount(request.userId, request.key, window.periodKey), request.limit, window);
}
