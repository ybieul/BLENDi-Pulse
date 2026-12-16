// apps/api/src/models/dietItemSchema.ts
// CP-N3.1 — Item de uma refeição salva (SavedMeal) e de uma opção da dieta
// (DietPlan): alimento de Meus alimentos + quantidade + unidade (kind 'food')
// OU nome + macros já somados (kind 'total'). Não é um modelo (não registra
// coleção): só o subdocumento que os dois modelos usam. A forma exata (um
// tipo OU o outro) é garantida pelos schemas do shared; aqui só os tetos.
// Os valores calculados NUNCA são gravados: o servidor recalcula na leitura
// com os alimentos atuais (decisão 3).

import {
  DIET_ID_MAX_LENGTH,
  DIET_ITEM_KINDS,
  DIET_ITEM_QUANTITY_MAX,
  FOOD_UNITS,
  NUTRIENT_LIMITS,
  type DietItemKind,
  type FoodUnit,
} from '@blendi/shared';
import mongoose from 'mongoose';

const RANGE = 'errors.validation.number_range';
const TOO_LONG = 'errors.validation.too_long';

export interface IDietItem {
  kind: DietItemKind;
  /** Id estável (só na dieta; o app manda). */
  id?: string;
  userFoodId?: mongoose.Types.ObjectId;
  quantity?: number;
  unit?: FoodUnit;
  servingId?: string;
  name?: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

const range = (ceiling: number) => ({
  min: [0, RANGE] as [number, string],
  max: [ceiling, RANGE] as [number, string],
});

/** Subdocumento do item; `withId` = a dieta (id estável obrigatório). */
export function buildDietItemSchema({ withId }: { withId: boolean }) {
  return new mongoose.Schema<IDietItem>(
    {
      kind: { type: String, enum: DIET_ITEM_KINDS, required: true },
      id: { type: String, required: withId, maxlength: [DIET_ID_MAX_LENGTH, TOO_LONG] },
      userFoodId: { type: mongoose.Schema.Types.ObjectId, required: false },
      quantity: { type: Number, required: false, ...range(DIET_ITEM_QUANTITY_MAX) },
      unit: { type: String, enum: FOOD_UNITS, required: false },
      servingId: { type: String, required: false, maxlength: [DIET_ID_MAX_LENGTH, TOO_LONG] },
      name: { type: String, required: false, maxlength: [NUTRIENT_LIMITS.itemNameMaxLength, TOO_LONG] },
      calories: { type: Number, required: false, ...range(NUTRIENT_LIMITS.itemCaloriesMax) },
      protein: { type: Number, required: false, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
      carbs: { type: Number, required: false, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
      fat: { type: Number, required: false, ...range(NUTRIENT_LIMITS.itemMacroGramsMax) },
    },
    { _id: false, id: false }
  );
}
