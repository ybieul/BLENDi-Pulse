// apps/api/src/models/FoodLog.ts
// CP-N1.1 — Registro de uma refeição: FONTE ÚNICA de calorias e macros do dia
// no contador de calorias.
//
// • localDate é o dia do registro ('YYYY-MM-DD', calculado pelo app no fuso
//   do aparelho — regra em packages/shared/src/dates/localDate.ts). Toda
//   leitura por dia usa este campo, nunca createdAt.
// • items guarda a CÓPIA dos valores no momento do registro: mudar um
//   alimento salvo depois não muda o passado.
// • totals é sempre a soma dos itens com roundNutrient, calculada pelo
//   servidor (services/foodLog.service.ts) — nunca vem do app.
// • Sem TTL: é o histórico da pessoa (apagado só com a conta).

import {
  DIET_ID_MAX_LENGTH,
  DIET_MARK_REQUEST_IDS_MAX,
  FOOD_LOG_SOURCES,
  FOOD_LOG_STATUSES,
  FOOD_UNITS,
  MEAL_SLOTS,
  NUTRIENT_LIMITS,
  isDietPortionFraction,
  type FoodLogSource,
  type FoodLogStatus,
  type FoodUnit,
  type MealSlot,
  type NutrientTotals,
} from '@blendi/shared';
import mongoose, { type Document } from 'mongoose';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface IFoodLogItem {
  _id: mongoose.Types.ObjectId;
  name: string;
  quantity?: number;
  unit?: FoodUnit;
  resolvedGrams?: number;
  resolvedMl?: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Reservados (alimento salvo e dieta): nenhuma lógica no CP-N1.1. */
  userFoodId?: mongoose.Types.ObjectId;
  dietMealId?: string;
  dietOptionId?: string;
  /** CP-N3.3 — porção do alimento (unit 'serving'), gravada só pelo servidor. */
  servingId?: string;
}

export interface IFoodLog {
  userId: mongoose.Types.ObjectId;
  localDate: string;
  mealSlot: MealSlot;
  source: FoodLogSource;
  status: FoodLogStatus;
  items: IFoodLogItem[];
  totals: NutrientTotals;
  clientRequestId: string;
  /** Reservado para o CP-N1.2 (blend gravado no FoodLog). */
  blendLogId?: mongoose.Types.ObjectId;
  /**
   * CP-N1.4a — conta para o streak? Decidido pelo servidor quando o registro
   * é gravado (isStreakEligible no fuso da conta); o PATCH que muda o dia
   * decide de novo. Ausente só em registro anterior ao CP-N1.4a (tratado
   * como elegível e marcado pelo script backfill-activity-days).
   */
  streakEligible?: boolean;
  /**
   * CP-N2.3 — cópia (source 'copy'): o registro de origem (sem cascata —
   * apagar a origem não mexe na cópia) e o clientRequestId do LOTE de cópia
   * (a ação "copiar"), que acha o reenvio. Nunca leva blendLogId.
   */
  copiedFromId?: mongoose.Types.ObjectId;
  copyBatchId?: string;
  /** Reservados para a dieta. */
  dietPlanId?: mongoose.Types.ObjectId;
  dietPlanVersion?: number;
  /**
   * CP-N3.3 — marcação da dieta (source 'diet_plan'), gravada SÓ pelo
   * servidor (o POST/PATCH manual descarta vínculo mandado pelo app):
   * • dietPlanRevision: a revision da versão no momento da marcação (a dieta
   *   pode ser regravada no mesmo dia);
   * • dietMealId / dietOptionId: a refeição e a opção marcada (sem opção em
   *   "pulei" e em "comi diferente" sem base) — uma marcação por refeição por
   *   dia (índice único parcial abaixo);
   * • portionFraction: a porção de "comi" (DIET_PORTION_FRACTIONS);
   * • markRequestIds: os clientRequestId das marcações que SUBSTITUÍRAM esta
   *   (o clientRequestId do registro é o da 1ª e não muda); só os últimos
   *   DIET_MARK_REQUEST_IDS_MAX;
   * • clientMarkedAt: o instante do toque da marcação aplicada (marcação
   *   mais antiga que chega depois pela fila não se aplica).
   */
  dietPlanRevision?: number;
  dietMealId?: string;
  dietOptionId?: string;
  portionFraction?: number;
  markRequestIds?: string[];
  clientMarkedAt?: Date;
  /**
   * CP-N4.5 — hora do toque (registro rápido, alimento, refeição salva; no
   * blend, o completedAt), gravada só se cair no MESMO dia local do registro
   * e sem futuro além da folga (resolveLoggedAt). Ausente = vale o createdAt.
   * Mudar o dia do registro tira o campo (a hora era do outro dia).
   */
  loggedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type FoodLogDocument = Document<unknown, object, IFoodLog> & IFoodLog;

const range = (max: number) => ({
  min: [0, 'errors.validation.number_range'] as [number, string],
  max: [max, 'errors.validation.number_range'] as [number, string],
});

const foodLogItemSchema = new mongoose.Schema<IFoodLogItem>({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: NUTRIENT_LIMITS.itemNameMinLength,
    maxlength: NUTRIENT_LIMITS.itemNameMaxLength,
  },
  quantity: { type: Number, required: false, ...range(NUTRIENT_LIMITS.quantityMax) },
  unit: { type: String, enum: FOOD_UNITS, required: false },
  resolvedGrams: { type: Number, required: false, ...range(NUTRIENT_LIMITS.resolvedAmountMax) },
  resolvedMl: { type: Number, required: false, ...range(NUTRIENT_LIMITS.resolvedAmountMax) },
  calories: { type: Number, required: true, ...range(NUTRIENT_LIMITS.itemCaloriesMax) },
  protein: { type: Number, required: true, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
  carbs: { type: Number, required: true, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
  fat: { type: Number, required: true, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
  userFoodId: { type: mongoose.Schema.Types.ObjectId, required: false },
  dietMealId: { type: String, required: false, maxlength: NUTRIENT_LIMITS.reservedIdMaxLength },
  dietOptionId: { type: String, required: false, maxlength: NUTRIENT_LIMITS.reservedIdMaxLength },
  servingId: { type: String, required: false, maxlength: DIET_ID_MAX_LENGTH },
});

const totalsSchema = new mongoose.Schema<NutrientTotals>(
  {
    calories: { type: Number, required: true, min: 0 },
    protein: { type: Number, required: true, min: 0 },
    carbs: { type: Number, required: true, min: 0 },
    fat: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const foodLogSchema = new mongoose.Schema<IFoodLog>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    localDate: {
      type: String,
      required: true,
      match: LOCAL_DATE_PATTERN,
    },
    mealSlot: { type: String, enum: MEAL_SLOTS, required: true },
    source: { type: String, enum: FOOD_LOG_SOURCES, required: true },
    status: { type: String, enum: FOOD_LOG_STATUSES, required: true, default: 'eaten' },
    items: {
      type: [foodLogItemSchema],
      required: true,
      validate: {
        validator: (items: unknown[]) =>
          Array.isArray(items) && items.length >= 1 && items.length <= NUTRIENT_LIMITS.itemsPerLogMax,
        message: 'errors.validation.too_long',
      },
    },
    totals: { type: totalsSchema, required: true },
    clientRequestId: { type: String, required: true },
    blendLogId: { type: mongoose.Schema.Types.ObjectId, ref: 'BlendLog', required: false },
    streakEligible: { type: Boolean, required: false },
    copiedFromId: { type: mongoose.Schema.Types.ObjectId, required: false },
    copyBatchId: { type: String, required: false },
    dietPlanId: { type: mongoose.Schema.Types.ObjectId, required: false },
    dietPlanVersion: { type: Number, required: false },
    dietPlanRevision: { type: Number, required: false, min: 0 },
    dietMealId: { type: String, required: false, maxlength: DIET_ID_MAX_LENGTH },
    dietOptionId: { type: String, required: false, maxlength: DIET_ID_MAX_LENGTH },
    portionFraction: {
      type: Number,
      required: false,
      validate: { validator: isDietPortionFraction, message: 'errors.validation.invalid_option' },
    },
    markRequestIds: {
      type: [String],
      default: undefined,
      validate: {
        validator: (ids: unknown[]) => !Array.isArray(ids) || ids.length <= DIET_MARK_REQUEST_IDS_MAX,
        message: 'errors.validation.too_long',
      },
    },
    clientMarkedAt: { type: Date, required: false },
    // CP-N4.5 — hora do toque validada (resolveLoggedAt).
    loggedAt: { type: Date, required: false },
  },
  {
    collection: 'food_logs',
    timestamps: true,
  }
);

// Leitura por dia e por intervalo (/nutrition/day e /history).
foodLogSchema.index({ userId: 1, localDate: 1 });
// Idempotência do POST: o mesmo clientRequestId nunca grava duas vezes.
foodLogSchema.index({ userId: 1, clientRequestId: 1 }, { unique: true });
// CP-N1.2: um blend vira no máximo um registro. Parcial por TIPO (não
// $exists): um blendLogId null não entra no índice nem colide.
foodLogSchema.index(
  { userId: 1, blendLogId: 1 },
  { unique: true, partialFilterExpression: { blendLogId: { $type: 'objectId' } } }
);

// CP-N2.3: reenvio de uma cópia (mesmo lote) acha o que já foi gravado.
// Parcial: só registros que são cópia entram no índice.
foodLogSchema.index(
  { userId: 1, copyBatchId: 1 },
  { partialFilterExpression: { copyBatchId: { $type: 'string' } } }
);

// CP-N3.3 (decisão 1): UMA marcação da dieta por refeição por dia. Parcial:
// só registros da dieta com a refeição (o resto nunca colide). A ordem
// (userId, dietMealId, localDate) também serve "a última opção comida
// naquela refeição" (localDate decrescente). NOME explícito: o E11000 do
// insertMany (MongoBulkWriteError) NÃO traz keyPattern/keyValue, só o errmsg
// com o nome do índice — é por ele que a cópia reconhece a colisão.
export const DIET_MARK_UNIQUE_INDEX_NAME = 'diet_mark_unique';
foodLogSchema.index(
  { userId: 1, dietMealId: 1, localDate: 1 },
  {
    name: DIET_MARK_UNIQUE_INDEX_NAME,
    unique: true,
    partialFilterExpression: { source: 'diet_plan', dietMealId: { $type: 'string' } },
  }
);

// CP-N3.3: reenvio de uma marcação que substituiu outra (o id dela fica em
// markRequestIds). NÃO único; parcial: só marcações da dieta entram.
foodLogSchema.index({ userId: 1, markRequestIds: 1 }, { partialFilterExpression: { source: 'diet_plan' } });

export const FoodLogModel = mongoose.model<IFoodLog>('FoodLog', foodLogSchema);
