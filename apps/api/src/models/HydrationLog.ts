// apps/api/src/models/HydrationLog.ts
// Registro de consumo de água do usuário.
//
// CP-N1.3 — Água no diário:
// • localDate: dia local do registro ('YYYY-MM-DD'), gravado no POST (enviado
//   pelo app ou hoje no fuso da conta). Toda leitura soma por ele, nunca por
//   createdAt. Registros antigos recebem o campo pelo script
//   scripts/backfill-hydration-local-date.ts.
// • clientRequestId: id do envio gerado pelo app (minúsculo). Índice único
//   PARCIAL (só quando é texto): o reenvio do mesmo id não duplica; build
//   antigo sem o campo grava normalmente.
// • Sem TTL: é o histórico da pessoa (apagado só com a conta). O índice TTL
//   que existia no banco é apagado por scripts/drop-history-ttl-indexes.ts.

import mongoose, { type Document } from 'mongoose';
import { QUICK_WATER_GLASS_ML } from '@blendi/shared';

export interface IHydrationLog {
  userId: mongoose.Types.ObjectId;
  amountMl: number;
  /** CP-N1.3 — ausente só em registro anterior ao backfill. */
  localDate?: string;
  /** CP-N1.3 — ausente no build antigo. */
  clientRequestId?: string;
  /**
   * CP-N1.4a — conta para o streak? Decidido na gravação (isStreakEligible no
   * fuso da conta). Ausente só em registro anterior ao CP-N1.4a (elegível).
   */
  streakEligible?: boolean;
  /** CP-N4.5 — hora do toque, só se no mesmo dia local e sem futuro além da folga (resolveLoggedAt). */
  loggedAt?: Date;
  createdAt: Date;
}

export type HydrationLogDocument = Document<unknown, object, IHydrationLog> & IHydrationLog;

const hydrationLogSchema = new mongoose.Schema<IHydrationLog>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    amountMl: {
      type: Number,
      default: QUICK_WATER_GLASS_ML,
      min: [1, 'errors.validation.number_range'],
      validate: {
        validator: Number.isInteger,
        message: 'errors.validation.integer',
      },
    },
    localDate: {
      type: String,
      required: false,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    clientRequestId: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
    },
    streakEligible: {
      type: Boolean,
      required: false,
    },
    // CP-N4.5 — hora do toque validada.
    loggedAt: {
      type: Date,
      required: false,
    },
  },
  {
    collection: 'hydration_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

hydrationLogSchema.index({ userId: 1, createdAt: -1 });
hydrationLogSchema.index({ userId: 1, localDate: 1 });
hydrationLogSchema.index(
  { userId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } }
);

export const HydrationLogModel = mongoose.model<IHydrationLog>('HydrationLog', hydrationLogSchema);
