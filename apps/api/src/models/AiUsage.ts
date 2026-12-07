// apps/api/src/models/AiUsage.ts
// CP-N0.4 — Uma linha por chamada REAL ao provedor de IA (inclusive novas
// tentativas e modelo reserva), com sucesso ou falha: tokens, custo estimado
// e latência. Base do relatório de custo (scripts/aiUsageReport.ts) e do
// teto diário global (AiDailySpend).
//
// NUNCA guarda conteúdo: nada de prompt, resposta, imagem, texto do usuário
// ou nome de alimento. Só números, códigos de lista fechada, o modelo e o
// requestId (para cruzar com o log do Railway).
//
// userId: custo por usuário (decisão do Gabriel, 07/12). Apagado na exclusão
// de conta (user.controller.ts) e, de qualquer forma, expira em 13 meses
// (índice TTL em createdAt). Mudar AI_USAGE_RETENTION_DAYS depois exige
// collMod no índice existente (o Mongo não recria um TTL só por mudar o valor).

import { AI_FEATURES, type AiFeature } from '@blendi/shared';
import mongoose from 'mongoose';

/** 13 meses (13 × ~30,44 dias). */
export const AI_USAGE_RETENTION_DAYS = 396;

/** Feature do contexto da requisição, ou 'unknown' quando ninguém definiu. */
export type AiUsageFeature = AiFeature | 'unknown';
export const AI_USAGE_FEATURES: readonly AiUsageFeature[] = [...AI_FEATURES, 'unknown'];

export const AI_USAGE_OUTCOMES = ['ok', 'error', 'timeout', 'provider_quota', 'budget_blocked'] as const;
export type AiUsageOutcome = (typeof AI_USAGE_OUTCOMES)[number];

export const AI_USAGE_KINDS = ['text', 'vision'] as const;
export type AiUsageKind = (typeof AI_USAGE_KINDS)[number];

export interface IAiUsage {
  userId?: mongoose.Types.ObjectId;
  feature: AiUsageFeature;
  kind: AiUsageKind;
  provider: string;
  model: string;
  fromFallback: boolean;
  /** Tentativa no mesmo modelo (Google: 1 a 3). Ausente quando não se aplica. */
  attempt?: number;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  /** US$ estimados; null = modelo sem preço em config/aiPricing.config.ts. */
  costUsd: number | null;
  latencyMs: number;
  outcome: AiUsageOutcome;
  requestId?: string;
  createdAt: Date;
}

const nullableCount = { type: Number, min: 0, default: null } as const;

const aiUsageSchema = new mongoose.Schema<IAiUsage>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
    feature: { type: String, required: true, enum: AI_USAGE_FEATURES },
    kind: { type: String, required: true, enum: AI_USAGE_KINDS },
    provider: { type: String, required: true, maxlength: 32 },
    model: { type: String, required: true, maxlength: 100 },
    fromFallback: { type: Boolean, required: true, default: false },
    attempt: { type: Number, required: false, min: 1 },
    inputTokens: nullableCount,
    outputTokens: nullableCount,
    reasoningTokens: nullableCount,
    costUsd: { type: Number, min: 0, default: null },
    latencyMs: { type: Number, required: true, min: 0 },
    outcome: { type: String, required: true, enum: AI_USAGE_OUTCOMES },
    requestId: { type: String, required: false, maxlength: 64 },
  },
  {
    collection: 'ai_usage',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

// Soma por dia (e TTL de 13 meses no mesmo índice).
aiUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: AI_USAGE_RETENTION_DAYS * 24 * 60 * 60 });
// Custo por usuário num intervalo, e exclusão de conta.
aiUsageSchema.index({ userId: 1, createdAt: -1 });
// Soma por feature num intervalo.
aiUsageSchema.index({ feature: 1, createdAt: -1 });

export const AiUsageModel = mongoose.model<IAiUsage>('AiUsage', aiUsageSchema);
