// apps/api/src/models/SavedMeal.ts
// CP-N3.1 — Refeição salva: nome, refeição do dia (opcional) e itens
// (alimento + quantidade OU "só total"). Os totais NÃO são gravados: o
// servidor calcula na leitura com os alimentos atuais (computeOptionTotals
// do shared), então editar um alimento vale daqui para frente (decisão 3).
// Item com alimento ARQUIVADO continua somando e é marcado (decisão 4).
// DELETE apaga de verdade. Sem TTL (apagada só com a conta).

import {
  DIET_LIST_MIN_LENGTH,
  DIET_TEXT_MIN_LENGTH,
  MEAL_SLOTS,
  SAVED_MEAL_ITEMS_MAX,
  SAVED_MEAL_NAME_MAX_LENGTH,
  type MealSlot,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { buildDietItemSchema, type IDietItem } from './dietItemSchema';

export interface ISavedMeal {
  userId: mongoose.Types.ObjectId;
  name: string;
  mealSlot?: MealSlot | null;
  items: IDietItem[];
  clientRequestId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const savedMealSchema = new mongoose.Schema<ISavedMeal>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: DIET_TEXT_MIN_LENGTH,
      maxlength: [SAVED_MEAL_NAME_MAX_LENGTH, 'errors.validation.too_long'],
    },
    mealSlot: { type: String, enum: MEAL_SLOTS, required: false },
    items: {
      type: [buildDietItemSchema({ withId: false })],
      required: true,
      validate: {
        validator: (items: unknown[]) =>
          Array.isArray(items) && items.length >= DIET_LIST_MIN_LENGTH && items.length <= SAVED_MEAL_ITEMS_MAX,
        message: 'errors.validation.too_long',
      },
    },
    clientRequestId: { type: String, required: false },
  },
  {
    collection: 'saved_meals',
    timestamps: true,
  }
);

// Lista (mais recentes primeiro) e contagem da cota.
savedMealSchema.index({ userId: 1, createdAt: -1 });
// Reenvio do POST (parcial por TIPO, como no UserFood).
savedMealSchema.index(
  { userId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } }
);

export const SavedMealModel = mongoose.model<ISavedMeal>('SavedMeal', savedMealSchema);
