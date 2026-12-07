// apps/api/src/services/aiUsage.service.ts
// CP-N0.4 — Custo da IA: registro de cada chamada ao provedor (AiUsage), soma
// do dia (AiDailySpend) e teto diário global (AI_DAILY_BUDGET_USD).
//
// Quem chama é só o aiProvider.service.ts (ponto único): uma linha por
// chamada real ao provedor — tentativa, nova tentativa interna ou modelo
// reserva —, com sucesso ou falha.
//
// Melhor esforço, sempre: recordAiProviderCall não lança e não espera o
// banco (a gravação roda em segundo plano; falha vira log). checkAiDailyBudget
// nunca bloqueia por falha do banco (lê o gasto, e se não conseguir, libera).
//
// Privacidade: a linha leva só números, códigos de lista fechada, o modelo,
// o userId (custo por usuário, apagado na exclusão de conta) e o requestId.
// Nunca prompt, resposta, imagem ou texto do usuário — nada disso chega aqui.

import { todayLocalDate } from '@blendi/shared';
import mongoose from 'mongoose';

import { estimateAiCostUsd, normalizeAiModelName, type AiTokenUsage } from '../config/aiPricing.config';
import { env } from '../config/env';
import { AI_DAILY_SPEND_RETENTION_DAYS, AiDailySpendModel } from '../models/AiDailySpend';
import { AiUsageModel, type AiUsageFeature, type AiUsageKind, type AiUsageOutcome, type IAiUsage } from '../models/AiUsage';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { getLogContext, logger } from '../utils/logger';
import { getAiCallAttribution } from './aiRequestBudget.service';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Leitura do gasto do dia guardada em memória por este tempo (ver checkAiDailyBudget). */
export const AI_DAILY_SPEND_CACHE_MS = 30_000;
/** Primeira leitura do dia (sem valor em memória): espera o banco no máximo isto. */
export const AI_DAILY_SPEND_READ_TIMEOUT_MS = 1_500;
/** Aviso de gasto alto: a partir desta fração do teto. */
export const AI_BUDGET_WARNING_RATIO = 0.8;

// ─── Pontos trocáveis nos testes ─────────────────────────────────────────────

/** Relógio do registro e do teto. */
export const aiUsageClock = {
  now: (): number => Date.now(),
};

export type AiUsageRow = Omit<IAiUsage, 'createdAt' | 'userId'> & {
  userId?: mongoose.Types.ObjectId;
  createdAt: Date;
};

/** Onde as linhas e a soma do dia são gravadas/lidas (banco). Os testes trocam. */
export const aiUsageSink = {
  writeUsage: async (row: AiUsageRow): Promise<void> => {
    await AiUsageModel.create(row);
  },
  incrementDailySpend: async (day: string, costUsd: number | null, at: Date): Promise<void> => {
    await AiDailySpendModel.updateOne(
      { day },
      {
        $inc: { costUsd: costUsd ?? 0, calls: 1, unpricedCalls: costUsd === null ? 1 : 0 },
        $setOnInsert: { expiresAt: new Date(at.getTime() + AI_DAILY_SPEND_RETENTION_DAYS * MS_PER_DAY) },
      },
      { upsert: true }
    ).exec();
  },
  readDailySpend: async (day: string): Promise<number> => {
    const doc = await AiDailySpendModel.findOne({ day }).select({ costUsd: 1 }).lean().exec();
    return typeof doc?.costUsd === 'number' && Number.isFinite(doc.costUsd) ? doc.costUsd : 0;
  },
};

// ─── Registro de uma chamada ─────────────────────────────────────────────────

export interface AiProviderCallRecord {
  kind: AiUsageKind;
  provider: string;
  model: string;
  fromFallback: boolean;
  attempt?: number;
  usage: AiTokenUsage | null;
  latencyMs: number;
  outcome: AiUsageOutcome;
}

/** Dia UTC 'YYYY-MM-DD' do teto global. */
export function utcDay(at: Date): string {
  return todayLocalDate('UTC', at);
}

const modelsWithoutPriceWarned = new Set<string>();
// Escritas em andamento: só para os testes esperarem (flushAiUsageWrites).
const pendingWrites = new Set<Promise<void>>();

function toObjectId(userId: string | undefined): mongoose.Types.ObjectId | undefined {
  return userId && /^[a-f0-9]{24}$/i.test(userId) ? new mongoose.Types.ObjectId(userId) : undefined;
}

function cleanCount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function track(promise: Promise<void>): void {
  pendingWrites.add(promise);
  void promise.finally(() => pendingWrites.delete(promise));
}

/**
 * Grava a linha de custo de uma chamada ao provedor, em segundo plano.
 * Nunca lança e nunca atrasa a chamada.
 */
export function recordAiProviderCall(record: AiProviderCallRecord): void {
  try {
    const at = new Date(aiUsageClock.now());
    const attribution = getAiCallAttribution();
    const feature: AiUsageFeature = attribution?.feature ?? 'unknown';

    if (feature === 'unknown') {
      logger.warn('ai/usage-unattributed', '[aiUsage] AI call without a feature in the request context', {
        kind: record.kind,
        model: record.model,
      });
    }

    const usage: AiTokenUsage = {
      inputTokens: cleanCount(record.usage?.inputTokens),
      outputTokens: cleanCount(record.usage?.outputTokens),
      reasoningTokens: cleanCount(record.usage?.reasoningTokens),
    };
    const blocked = record.outcome === 'budget_blocked';
    const costUsd = blocked ? 0 : estimateAiCostUsd(record.model, usage, at);

    if (costUsd === null) {
      const modelKey = normalizeAiModelName(record.model);
      if (!modelsWithoutPriceWarned.has(modelKey)) {
        modelsWithoutPriceWarned.add(modelKey);
        logger.warn('ai/price-missing', '[aiUsage] model has no price in aiPricing.config — cost recorded as null', {
          model: record.model,
        });
      }
    }

    const userId = toObjectId(attribution?.userId);
    const requestId = getLogContext()?.requestId;
    const row: AiUsageRow = {
      ...(userId && { userId }),
      feature,
      kind: record.kind,
      provider: record.provider,
      model: record.model,
      fromFallback: record.fromFallback,
      ...(record.attempt !== undefined && { attempt: record.attempt }),
      ...usage,
      costUsd,
      latencyMs: Math.max(0, Math.round(record.latencyMs)),
      outcome: record.outcome,
      ...(requestId && { requestId }),
      createdAt: at,
    };

    // A soma do dia em memória sobe já (o teto vê o gasto deste processo
    // sem esperar o banco); chamada bloqueada não é chamada ao provedor.
    if (!blocked) {
      addLocalSpend(utcDay(at), costUsd ?? 0);
    }

    track(
      (async () => {
        try {
          await aiUsageSink.writeUsage(row);
        } catch (error) {
          logger.warn('ai/usage-write-failed', '[aiUsage] failed to write AI usage row', describeErrorForLog(error));
        }
        if (blocked) return;
        try {
          await aiUsageSink.incrementDailySpend(utcDay(at), costUsd, at);
        } catch (error) {
          logger.warn('ai/usage-write-failed', '[aiUsage] failed to update AI daily spend', describeErrorForLog(error));
        }
      })()
    );
  } catch {
    // Melhor esforço: o custo nunca derruba a chamada de IA.
  }
}

/** Só para testes: espera as gravações em segundo plano. */
export async function flushAiUsageWrites(): Promise<void> {
  while (pendingWrites.size > 0) {
    await Promise.allSettled([...pendingWrites]);
  }
}

// ─── Teto diário global ──────────────────────────────────────────────────────

interface DailySpendCache {
  day: string;
  costUsd: number;
  /** 0 = nunca lido do banco neste dia. */
  fetchedAt: number;
  refreshing: Promise<void> | null;
  warned: boolean;
  exceededLogged: boolean;
}

let spendCache: DailySpendCache = newSpendCache('');

function newSpendCache(day: string): DailySpendCache {
  return { day, costUsd: 0, fetchedAt: 0, refreshing: null, warned: false, exceededLogged: false };
}

function cacheFor(day: string): DailySpendCache {
  if (spendCache.day !== day) spendCache = newSpendCache(day);
  return spendCache;
}

function addLocalSpend(day: string, costUsd: number): void {
  if (costUsd > 0) cacheFor(day).costUsd += costUsd;
}

/** Só para testes. */
export function resetAiUsageState(): void {
  spendCache = newSpendCache('');
  modelsWithoutPriceWarned.clear();
  pendingWrites.clear();
}

function readBudgetUsd(): number | undefined {
  const value = env.AI_DAILY_BUDGET_USD;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function refreshSpend(cache: DailySpendCache): Promise<void> {
  if (cache.refreshing) return cache.refreshing;
  const refreshing = (async () => {
    try {
      const stored = await aiUsageSink.readDailySpend(cache.day);
      // O banco soma todos os processos; a memória pode estar à frente com
      // gravações deste processo ainda a caminho. Vale o maior.
      cache.costUsd = Math.max(cache.costUsd, stored);
      cache.fetchedAt = aiUsageClock.now();
    } catch (error) {
      // Libera (não bloqueia a IA por falha do banco) e tenta de novo no
      // próximo ciclo do cache.
      cache.fetchedAt = aiUsageClock.now();
      logger.warn('ai/budget-read-failed', '[aiUsage] failed to read AI daily spend — not blocking', describeErrorForLog(error));
    } finally {
      cache.refreshing = null;
    }
  })();
  cache.refreshing = refreshing;
  return refreshing;
}

async function withTimeout(promise: Promise<void>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([promise, new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type AiDailyBudgetDecision = 'allowed' | 'blocked';

/**
 * Antes de cada chamada de IA (callAi/callVisionAi): com AI_DAILY_BUDGET_USD
 * definido e o gasto do dia UTC ≥ teto, devolve 'blocked' (o aiProvider
 * responde como IA indisponível e grava a linha 'budget_blocked').
 *
 * Sem a variável: 'allowed' sem tocar no banco.
 *
 * O gasto vem da memória, relido do banco a cada AI_DAILY_SPEND_CACHE_MS (em
 * segundo plano; só a primeira leitura do dia espera, até
 * AI_DAILY_SPEND_READ_TIMEOUT_MS). Efeito: o teto pode ser ultrapassado um
 * pouco — chamadas já em andamento terminam, e outros processos só aparecem
 * aqui na próxima releitura (até 30 s de atraso).
 */
export async function checkAiDailyBudget(): Promise<AiDailyBudgetDecision> {
  try {
    const budgetUsd = readBudgetUsd();
    if (budgetUsd === undefined) return 'allowed';

    const now = aiUsageClock.now();
    const cache = cacheFor(utcDay(new Date(now)));

    if (cache.fetchedAt === 0) {
      await withTimeout(refreshSpend(cache), AI_DAILY_SPEND_READ_TIMEOUT_MS);
    } else if (now - cache.fetchedAt >= AI_DAILY_SPEND_CACHE_MS) {
      void refreshSpend(cache);
    }

    const spentUsd = cache.costUsd;

    if (spentUsd >= budgetUsd) {
      if (!cache.exceededLogged) {
        cache.exceededLogged = true;
        logger.error('ai/budget-exceeded', '[aiUsage] AI daily budget reached — AI calls blocked until the next UTC day', {
          day: cache.day,
          spentUsd: Number(spentUsd.toFixed(4)),
          budgetUsd,
        });
      }
      return 'blocked';
    }

    if (spentUsd >= budgetUsd * AI_BUDGET_WARNING_RATIO && !cache.warned) {
      cache.warned = true;
      logger.warn('ai/budget-warning', '[aiUsage] AI daily spend passed 80% of the budget', {
        day: cache.day,
        spentUsd: Number(spentUsd.toFixed(4)),
        budgetUsd,
      });
    }

    return 'allowed';
  } catch {
    return 'allowed';
  }
}
