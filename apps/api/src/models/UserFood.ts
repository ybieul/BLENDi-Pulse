// apps/api/src/models/UserFood.ts
// CP-N3.1 — Meus alimentos: os macros de um alimento informados UMA vez, numa
// base (por 100 g, por 100 ml ou por unidade), com porções, peso da unidade e
// densidade. A dieta (DietPlan) e as refeições salvas (SavedMeal) apontam
// para cá pelo _id; as contas ficam em packages/shared/src/diet/dietMath.ts.
//
// • Apagar ARQUIVA (archivedAt, decisão 4): some de Meus alimentos, mas a
//   dieta e a refeição salva que usam o alimento continuam valendo.
// • Editar vale daqui para frente (decisão 3): a dieta passa a usar o valor
//   novo; o FoodLog guarda a cópia dos valores (snapshot) e não muda.
// • normalizedName (normalizeFoodName do shared: sem acento, minúsculas,
//   letras e números de QUALQUER escrita — CP-N3.2/D9) é o campo da busca de
//   GET /user-foods. Nunca vazio: o schema do shared recusa o nome sem letra
//   nem número antes de chegar aqui.
// • Todo limite vem de diet/dietConstants.ts (guarda dietConstants.guard.test.ts).
// • Sem TTL: é dado da pessoa (apagado só com a conta).

import {
  USER_FOOD_BASES,
  USER_FOOD_BRAND_MAX_LENGTH,
  USER_FOOD_CALORIES_PER_100ML_MAX,
  USER_FOOD_CALORIES_PER_100_MAX,
  USER_FOOD_DENSITY_MAX_G_PER_ML,
  USER_FOOD_DENSITY_MIN_G_PER_ML,
  USER_FOOD_MACRO_PER_100ML_MAX,
  USER_FOOD_MACRO_PER_100_MAX,
  USER_FOOD_NAME_MAX_LENGTH,
  USER_FOOD_ORIGINS,
  USER_FOOD_PER_UNIT_CALORIES_MAX,
  USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX,
  USER_FOOD_SERVINGS_MAX,
  USER_FOOD_SERVING_AMOUNT_MAX,
  USER_FOOD_SERVING_LABEL_MAX_LENGTH,
  USER_FOOD_STATES,
  USER_FOOD_UNIT_WEIGHT_MAX_GRAMS,
  DIET_ID_MAX_LENGTH,
  DIET_TEXT_MIN_LENGTH,
  type UserFoodBase,
  type UserFoodOrigin,
  type UserFoodState,
} from '@blendi/shared';
import mongoose from 'mongoose';

const RANGE = 'errors.validation.number_range';
const TOO_LONG = 'errors.validation.too_long';

export interface IUserFoodServing {
  id: string;
  label: string;
  grams?: number | null;
  ml?: number | null;
}

export interface IUserFood {
  userId: mongoose.Types.ObjectId;
  name: string;
  brand?: string | null;
  base: UserFoodBase;
  /** Macros POR BASE (100 g, 100 ml ou 1 unidade). */
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  unitWeightGrams?: number | null;
  densityGPerMl?: number | null;
  servings: IUserFoodServing[];
  state?: UserFoodState | null;
  origin: UserFoodOrigin;
  /** Reservados para a IA (nenhuma lógica no CP-N3.1). */
  aiSuggested: boolean;
  aiModel?: string | null;
  aiPromptVersion?: string | null;
  normalizedName: string;
  archivedAt?: Date | null;
  /** Reenvio do POST (fila offline) não cria outro alimento. */
  clientRequestId?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Teto de cada macro independente da base; o teto POR BASE é conferido pelo schema do shared. */
const FIELD_CALORIES_CEILING = Math.max(
  USER_FOOD_CALORIES_PER_100_MAX,
  USER_FOOD_CALORIES_PER_100ML_MAX,
  USER_FOOD_PER_UNIT_CALORIES_MAX
);
const FIELD_MACRO_CEILING = Math.max(
  USER_FOOD_MACRO_PER_100_MAX,
  USER_FOOD_MACRO_PER_100ML_MAX,
  USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX
);

const range = (min: number, ceiling: number) => ({
  min: [min, RANGE] as [number, string],
  max: [ceiling, RANGE] as [number, string],
});

const servingSchema = new mongoose.Schema<IUserFoodServing>(
  {
    id: { type: String, required: true, maxlength: [DIET_ID_MAX_LENGTH, TOO_LONG] },
    label: {
      type: String,
      required: true,
      minlength: DIET_TEXT_MIN_LENGTH,
      maxlength: [USER_FOOD_SERVING_LABEL_MAX_LENGTH, TOO_LONG],
    },
    grams: { type: Number, required: false, ...range(0, USER_FOOD_SERVING_AMOUNT_MAX) },
    ml: { type: Number, required: false, ...range(0, USER_FOOD_SERVING_AMOUNT_MAX) },
  },
  { _id: false, id: false }
);

const userFoodSchema = new mongoose.Schema<IUserFood>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: DIET_TEXT_MIN_LENGTH,
      maxlength: [USER_FOOD_NAME_MAX_LENGTH, TOO_LONG],
    },
    brand: { type: String, required: false, maxlength: [USER_FOOD_BRAND_MAX_LENGTH, TOO_LONG] },
    base: { type: String, enum: USER_FOOD_BASES, required: true },
    calories: { type: Number, required: true, ...range(0, FIELD_CALORIES_CEILING) },
    protein: { type: Number, required: true, ...range(0, FIELD_MACRO_CEILING) },
    carbs: { type: Number, required: true, ...range(0, FIELD_MACRO_CEILING) },
    fat: { type: Number, required: true, ...range(0, FIELD_MACRO_CEILING) },
    unitWeightGrams: { type: Number, required: false, ...range(0, USER_FOOD_UNIT_WEIGHT_MAX_GRAMS) },
    densityGPerMl: {
      type: Number,
      required: false,
      ...range(USER_FOOD_DENSITY_MIN_G_PER_ML, USER_FOOD_DENSITY_MAX_G_PER_ML),
    },
    servings: {
      type: [servingSchema],
      default: [],
      validate: {
        validator: (servings: unknown[]) => Array.isArray(servings) && servings.length <= USER_FOOD_SERVINGS_MAX,
        message: TOO_LONG,
      },
    },
    state: { type: String, enum: USER_FOOD_STATES, required: false },
    origin: { type: String, enum: USER_FOOD_ORIGINS, required: true },
    aiSuggested: { type: Boolean, required: true, default: false },
    aiModel: { type: String, required: false },
    aiPromptVersion: { type: String, required: false },
    normalizedName: { type: String, required: true },
    archivedAt: { type: Date, required: false, default: null },
    clientRequestId: { type: String, required: false },
  },
  {
    collection: 'user_foods',
    timestamps: true,
  }
);

// Lista e busca de Meus alimentos: só ativos (archivedAt null), por nome normalizado.
userFoodSchema.index({ userId: 1, archivedAt: 1, normalizedName: 1 });
// Contagem/ordem por criação (cota e teto total).
userFoodSchema.index({ userId: 1, createdAt: 1 });
// Reenvio do POST: o mesmo clientRequestId nunca grava duas vezes. Parcial
// por TIPO: alimento sem clientRequestId não entra no índice nem colide.
userFoodSchema.index(
  { userId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } }
);

export const UserFoodModel = mongoose.model<IUserFood>('UserFood', userFoodSchema);
