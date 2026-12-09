import mongoose, { type Document } from 'mongoose';
import { XP_EVENTS, type XPEventType } from '@blendi/shared';

export const XP_LOG_TTL_SECONDS = 7_776_000;
// CP-N1.4b: até dois sufixos (`YYYY-MM-DD_blend_<blendLogId>`).
const xpLogDatePattern = /^\d{4}-\d{2}-\d{2}(?:_[a-z0-9]+){0,2}$/;
const xpEventTypeValues = Object.keys(XP_EVENTS) as XPEventType[];

export interface IXPLog {
  userId: mongoose.Types.ObjectId;
  xpType: XPEventType;
  logDate: string;
  amount: number;
  createdAt: Date;
}

export type XPLogDocument = Document<unknown, object, IXPLog> & IXPLog;

const xpLogSchema = new mongoose.Schema<IXPLog>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'errors.validation.required'],
      index: true,
    },
    xpType: {
      type: String,
      required: [true, 'errors.validation.required'],
      enum: xpEventTypeValues,
    },
    // Convenção de idempotência do XP:
    // - eventos únicos por dia usam `YYYY-MM-DD`
    // - eventos multi-ocorrência (`blend`, `pulseAi`, `favoriteRecipe`, `pantryScanner`)
    //   usam `YYYY-MM-DD_<timestampBase36><sufixoAleatorioBase36>` para tornar cada
    //   ocorrência única mesmo sob duas gravações no mesmo milissegundo, sem depender
    //   de índices parciais mais complexos.
    // - CP-N1.4b: o blend novo usa `YYYY-MM-DD_blend_<blendLogId>` (o XP sai
    //   quando o blend é apagado); as metas do dia usam o dia DA META.
    logDate: {
      type: String,
      required: [true, 'errors.validation.required'],
      trim: true,
      match: [xpLogDatePattern, 'errors.validation.invalid_option'],
    },
    amount: {
      type: Number,
      required: [true, 'errors.validation.required'],
      min: [1, 'errors.validation.number_range'],
      validate: {
        validator: Number.isInteger,
        message: 'errors.validation.integer',
      },
    },
  },
  {
    collection: 'xp_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

xpLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: XP_LOG_TTL_SECONDS });
xpLogSchema.index({ userId: 1, xpType: 1, logDate: 1 }, { unique: true, sparse: false });

export const XPLogModel = mongoose.model<IXPLog>('XPLog', xpLogSchema);
