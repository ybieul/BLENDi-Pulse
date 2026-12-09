// apps/api/src/models/BlendLog.ts
// Registro de cada blend consumido pelo usuário.
//
// CP-N1.2 — Todo blend novo grava também um FoodLog (source 'blend') na mesma
// transação (services/blendFoodLog.service.ts). O BlendLog guarda os macros
// CHEIOS da receita; o FoodLog, a parte bebida (× portionFraction).
// CP-N1.5 — Sem migração (decisão do Gabriel, 09/12): blends sem localDate
// (dados de teste anteriores ao CP-N1.2) ficam no banco, mas são ignorados em
// todo lugar — toda leitura filtra pelo localDate.

import { isBlendPortionFraction, type BlendPortionFraction } from '@blendi/shared';
import mongoose, { type Document } from 'mongoose';
import type { BlendiModel } from './User';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface IBlendLog {
  userId: mongoose.Types.ObjectId;
  recipeName?: string;
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
  blendiModel: BlendiModel;
  durationSeconds: number;
  rating?: number;
  /** CP-N1.2 — id do envio (UUID minúsculo): reenvio não duplica. */
  clientRequestId?: string;
  /** CP-N1.2 — dia do blend ('YYYY-MM-DD', fuso do aparelho). */
  localDate?: string;
  /** CP-N1.2 — parte bebida (BLEND_PORTION_FRACTIONS); padrão 1. */
  portionFraction?: BlendPortionFraction;
  createdAt: Date;
}

export type BlendLogDocument = Document<unknown, object, IBlendLog> & IBlendLog;

const blendLogSchema = new mongoose.Schema<IBlendLog>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipeName: {
      type: String,
      required: false,
      trim: true,
    },
    protein: {
      type: Number,
      required: true,
      min: [0, 'errors.validation.number_range'],
    },
    carbs: {
      type: Number,
      required: true,
      min: [0, 'errors.validation.number_range'],
    },
    fat: {
      type: Number,
      required: true,
      min: [0, 'errors.validation.number_range'],
    },
    calories: {
      type: Number,
      required: true,
      min: [0, 'errors.validation.number_range'],
      validate: {
        validator: Number.isInteger,
        message: 'errors.validation.integer',
      },
    },
    blendiModel: {
      type: String,
      enum: ['Lite', 'ProPlus', 'Steel'] satisfies BlendiModel[],
      required: true,
      trim: true,
    },
    durationSeconds: {
      type: Number,
      required: true,
      min: [5, 'errors.validation.number_range'],
      validate: {
        validator: Number.isInteger,
        message: 'errors.validation.integer',
      },
    },
    rating: {
      type: Number,
      required: false,
      min: [1, 'errors.validation.number_range'],
      max: [5, 'errors.validation.number_range'],
      validate: {
        validator: (value: number | null | undefined) => value == null || Number.isInteger(value),
        message: 'errors.validation.integer',
      },
    },
    clientRequestId: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
    },
    localDate: {
      type: String,
      required: false,
      match: LOCAL_DATE_PATTERN,
    },
    portionFraction: {
      type: Number,
      required: false,
      default: 1,
      // Uma de BLEND_PORTION_FRACTIONS (0.25, 0.5, 0.75, 1).
      validate: {
        validator: (value: unknown) => value == null || isBlendPortionFraction(value),
        message: 'errors.validation.invalid_option',
      },
    },
  },
  {
    collection: 'blend_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

blendLogSchema.index({ userId: 1, createdAt: -1 });
// CP-N1.5 — Leituras pelo dia gravado (hoje, histórico de blends, relatório).
blendLogSchema.index({ userId: 1, localDate: -1, createdAt: -1 });
// CP-N1.2 — Idempotência do POST: o mesmo clientRequestId nunca cria dois
// blends. Parcial por TIPO: blends sem o campo (dados antigos) não entram nem colidem.
blendLogSchema.index(
  { userId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } }
);

export const BlendLogModel = mongoose.model<IBlendLog>('BlendLog', blendLogSchema);