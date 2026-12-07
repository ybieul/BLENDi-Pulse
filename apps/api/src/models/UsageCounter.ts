// apps/api/src/models/UsageCounter.ts
// CP-N0.4 — Contador genérico de cotas do contador de calorias (lista fechada
// de chaves em @blendi/shared, usageQuota.ts). Um documento por usuário,
// chave e período; o consumo é atômico em services/usageQuota.service.ts.
//
// periodKey: LocalDate do dia ('day'), LocalDate da segunda-feira ('week')
// ou 'lifetime'. Dia e semana são do fuso da CONTA no momento do consumo.
//
// expiresAt: dia e semana expiram 60 dias depois do fim do período (o
// histórico recente fica para suporte/análise); lifetime não tem expiresAt e
// nunca expira. Apagado na exclusão de conta.
//
// Não guarda o que foi consumido (nenhum alimento, texto ou foto): só a contagem.

import { USAGE_QUOTA_KEYS, type UsageQuotaKey } from '@blendi/shared';
import mongoose from 'mongoose';

/** Dias depois do fim do período (dia/semana) até o contador ser apagado. */
export const USAGE_COUNTER_RETENTION_DAYS = 60;

export interface IUsageCounter {
  userId: mongoose.Types.ObjectId;
  key: UsageQuotaKey;
  periodKey: string;
  count: number;
  /** Ausente = lifetime (não expira). */
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const usageCounterSchema = new mongoose.Schema<IUsageCounter>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    key: { type: String, required: true, enum: USAGE_QUOTA_KEYS },
    periodKey: { type: String, required: true, match: /^(\d{4}-\d{2}-\d{2}|lifetime)$/ },
    count: { type: Number, required: true, min: 0, default: 0 },
    expiresAt: { type: Date, required: false },
  },
  { collection: 'usage_counters', timestamps: true, versionKey: false }
);

// Um contador por usuário/chave/período: é o que garante o upsert atômico.
usageCounterSchema.index({ userId: 1, key: 1, periodKey: 1 }, { unique: true });
// TTL só onde há expiresAt (documento sem o campo nunca expira).
usageCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const UsageCounterModel = mongoose.model<IUsageCounter>('UsageCounter', usageCounterSchema);
