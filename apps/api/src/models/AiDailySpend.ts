// apps/api/src/models/AiDailySpend.ts
// CP-N0.4 — Gasto de IA somado por dia UTC (um documento por dia), para o
// teto diário global (AI_DAILY_BUDGET_USD). Cada linha de AiUsage com custo
// faz um $inc atômico aqui; o teto lê só este documento (barato), em vez de
// somar a coleção de uso a cada chamada.
//
// Sem userId nem conteúdo: só o total do dia. Guardado ~400 dias (índice TTL
// em `expiresAt`, gravado no primeiro $inc do dia com $setOnInsert).

import mongoose from 'mongoose';

export const AI_DAILY_SPEND_RETENTION_DAYS = 400;

export interface IAiDailySpend {
  /** Dia UTC 'YYYY-MM-DD'. */
  day: string;
  costUsd: number;
  calls: number;
  /** Chamadas sem preço na tabela (custo desconhecido, fora da soma). */
  unpricedCalls: number;
  expiresAt: Date;
}

const aiDailySpendSchema = new mongoose.Schema<IAiDailySpend>(
  {
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    costUsd: { type: Number, required: true, default: 0 },
    calls: { type: Number, required: true, default: 0 },
    unpricedCalls: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'ai_daily_spend', versionKey: false }
);

aiDailySpendSchema.index({ day: 1 }, { unique: true });
aiDailySpendSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AiDailySpendModel = mongoose.model<IAiDailySpend>('AiDailySpend', aiDailySpendSchema);
