// apps/api/src/models/DailyTarget.ts
// CP-N1.1 — A meta que valeu em cada dia (decisão do Gabriel, 08/12):
// gravada no primeiro registro do dia e sempre que a pessoa muda as metas.
// Mudar a meta hoje não muda ontem. Leitura e regras em
// services/dailyTarget.service.ts.
//
// carbs null = gravado antes do CP-N1.3 numa conta sem meta de carboidrato.
// Desde o CP-N1.3 sempre gravado (resolveDailyTargets); o null antigo é
// derivado na leitura (dailyTarget.service, snapshotFromStored).
// goal = o goal da conta no dia (a regra de "meta batida" depende dele).
// Sem TTL: é o histórico da pessoa (apagado só com a conta).

import { DAILY_TARGET_SOURCES, USER_GOAL_VALUES, type DailyTargetSource, type UserGoal } from '@blendi/shared';
import mongoose, { type Document } from 'mongoose';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface IDailyTarget {
  userId: mongoose.Types.ObjectId;
  localDate: string;
  calories: number;
  protein: number;
  carbs: number | null;
  fat: number;
  hydrationMl: number;
  goal?: UserGoal | null;
  source: DailyTargetSource;
  updatedAt: Date;
}

export type DailyTargetDocument = Document<unknown, object, IDailyTarget> & IDailyTarget;

const dailyTargetSchema = new mongoose.Schema<IDailyTarget>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    localDate: { type: String, required: true, match: LOCAL_DATE_PATTERN },
    calories: { type: Number, required: true, min: 0 },
    protein: { type: Number, required: true, min: 0 },
    carbs: { type: Number, required: false, default: null, min: 0 },
    fat: { type: Number, required: true, min: 0 },
    hydrationMl: { type: Number, required: true, min: 0 },
    goal: { type: String, enum: [...USER_GOAL_VALUES, null], required: false, default: null },
    source: { type: String, enum: DAILY_TARGET_SOURCES, required: true, default: 'user_profile' },
  },
  {
    collection: 'daily_targets',
    timestamps: { createdAt: false, updatedAt: true },
  }
);

// Um por dia; serve também "a última antes do dia" (sort localDate -1).
dailyTargetSchema.index({ userId: 1, localDate: 1 }, { unique: true });

export const DailyTargetModel = mongoose.model<IDailyTarget>('DailyTarget', dailyTargetSchema);
