import mongoose, { type Document } from 'mongoose';

export interface ISupplementLog {
  userId: mongoose.Types.ObjectId;
  supplementId: string;
  supplementName: string;
  /**
   * Dosagem/meta diária do suplemento no momento do registro (mesmo shape de
   * IUserSupplement.dosage/dailyTargetCount no supplementStack) — opcionais
   * para não quebrar logs anteriores a esta correção (FIX-4 Tarefa 9), que não
   * têm esses campos. Usados pelas agregações de histórico/relatório semanal
   * para não reavaliar dias passados contra uma dosagem que só passou a valer
   * depois (ou contra um suplemento já desativado no stack atual).
   */
  snapshotDosage?: string;
  snapshotDailyTargetCount?: number;
  logDate: string;
  consumedCount: number;
  /**
   * CP-N1.4a — conta para o streak? O check é sempre do dia de hoje (fuso da
   * conta), então é sempre true na gravação. Ausente só em registro anterior
   * ao CP-N1.4a (elegível).
   */
  streakEligible?: boolean;
  /**
   * CP-N4.2 — ids (clientRequestId) dos checks e unchecks já aplicados neste
   * registro, os SUPPLEMENT_CHECK_REQUEST_IDS_MAX mais novos: o reenvio da
   * fila offline não conta duas vezes. Ausente em registro antigo.
   */
  requestIds?: string[];
  createdAt: Date;
}

export type SupplementLogDocument = Document<unknown, object, ISupplementLog> & ISupplementLog;

const supplementLogSchema = new mongoose.Schema<ISupplementLog>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    supplementId: {
      type: String,
      required: true,
      trim: true,
    },
    supplementName: {
      type: String,
      required: true,
      trim: true,
    },
    snapshotDosage: {
      type: String,
      required: false,
      trim: true,
    },
    snapshotDailyTargetCount: {
      type: Number,
      required: false,
      min: 1,
    },
    logDate: {
      type: String,
      required: true,
      trim: true,
    },
    consumedCount: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    streakEligible: {
      type: Boolean,
      required: false,
    },
    requestIds: {
      type: [String],
      default: undefined,
    },
  },
  {
    collection: 'supplement_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// CP-N1.3 — Sem TTL: é o histórico da pessoa (apagado só com a conta). O
// índice TTL que já existe no banco é apagado por
// scripts/drop-history-ttl-indexes.ts (o Mongo não apaga sozinho).
supplementLogSchema.index({ userId: 1, createdAt: -1 });
supplementLogSchema.index({ userId: 1, supplementId: 1, logDate: 1 }, { unique: true });
// CP-N1.4a — "o dia tem suplemento?" do ponto único de efeitos (dayEffects).
supplementLogSchema.index({ userId: 1, logDate: 1 });

export const SupplementLogModel = mongoose.model<ISupplementLog>('SupplementLog', supplementLogSchema);