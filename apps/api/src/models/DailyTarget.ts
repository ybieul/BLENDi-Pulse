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
//
// CP-N3.4 — campos opcionais novos (linhas antigas não têm; a leitura trata):
// • source 'diet_plan' / 'manual' (modo da meta; DAILY_TARGET_SOURCES);
// • dayTypeId: o tipo de dia da dieta que valeu (modo dieta); null nos outros;
// • calorieFloor: o piso de calorias que valia NO DIA (B4) — trocar o sexo
//   depois não muda o histórico nem o XP do dia gravado. Linha antiga sem ele
//   usa o piso atual na leitura;
// • warnings: códigos dos avisos da meta resolvida (TARGET_WARNING_CODES);
// • dayTypeSchedule: as metas de CADA tipo de dia (dieta do Pro com mais de
//   um tipo): um dia sem linha que herda esta (resolução 'previous') usa a
//   entrada do dia da semana DELE, não a do dia gravado (A2a).

import { DAILY_TARGET_SOURCES, USER_GOAL_VALUES, type DailyTargetSource, type UserGoal } from '@blendi/shared';
import mongoose, { type Document } from 'mongoose';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface IDailyTargetScheduleEntry {
  dayTypeId: string;
  /** ISO 1 = seg … 7 = dom (localDateWeekday). */
  weekdays: number[];
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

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
  dayTypeId?: string | null;
  calorieFloor?: number | null;
  warnings?: string[];
  dayTypeSchedule?: IDailyTargetScheduleEntry[];
  updatedAt: Date;
}

export type DailyTargetDocument = Document<unknown, object, IDailyTarget> & IDailyTarget;

const scheduleEntrySchema = new mongoose.Schema<IDailyTargetScheduleEntry>(
  {
    dayTypeId: { type: String, required: true },
    weekdays: { type: [Number], default: [] },
    calories: { type: Number, required: true, min: 0 },
    protein: { type: Number, required: true, min: 0 },
    carbs: { type: Number, required: true, min: 0 },
    fat: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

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
    // CP-N3.4 — opcionais, sem default (linha antiga continua sem eles).
    dayTypeId: { type: String, required: false },
    calorieFloor: { type: Number, required: false, min: 0 },
    warnings: { type: [String], default: undefined },
    dayTypeSchedule: { type: [scheduleEntrySchema], default: undefined },
  },
  {
    collection: 'daily_targets',
    timestamps: { createdAt: false, updatedAt: true },
  }
);

// Um por dia; serve também "a última antes do dia" (sort localDate -1).
dailyTargetSchema.index({ userId: 1, localDate: 1 }, { unique: true });

export const DailyTargetModel = mongoose.model<IDailyTarget>('DailyTarget', dailyTargetSchema);
