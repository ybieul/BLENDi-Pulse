// apps/api/src/models/ActivityDay.ts
// CP-N1.4a — Dias de atividade: um documento por (conta, dia) em que existe
// pelo menos um registro ELEGÍVEL para o streak (comida em qualquer status,
// inclusive "Pulei", blend, água ou suplemento). Regras de elegibilidade e
// do streak em packages/shared/src/dates/streak.ts.
//
// • Escrito SÓ pelo ponto único de efeitos (services/dayEffects.service.ts),
//   que o deriva dos registros a cada mudança no dia — nunca à mão — e pelo
//   script scripts/backfill-activity-days.ts.
// • Sem TTL: o streak lê a sequência inteira (apagado só com a conta).
// • Nenhum dado do registro aqui: só a conta e o dia.

import mongoose, { type Document } from 'mongoose';

export interface IActivityDay {
  userId: mongoose.Types.ObjectId;
  /** 'YYYY-MM-DD' (o localDate dos registros). */
  localDate: string;
  createdAt: Date;
}

export type ActivityDayDocument = Document<unknown, object, IActivityDay> & IActivityDay;

const activityDaySchema = new mongoose.Schema<IActivityDay>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    localDate: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
  },
  {
    collection: 'activity_days',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Um dia por conta; também serve a leitura do streak (userId + localDate desc).
activityDaySchema.index({ userId: 1, localDate: 1 }, { unique: true });

export const ActivityDayModel = mongoose.model<IActivityDay>('ActivityDay', activityDaySchema);
