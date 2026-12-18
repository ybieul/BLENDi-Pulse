// apps/api/src/models/DietPlan.ts
// CP-N3.1 — Dieta com versões: UM documento por VERSÃO. A versão nova vale a
// partir de HOJE no dia local da conta (decisão 1); os dias passados
// continuam com a versão que valia. Regras de gravação em
// services/dietPlan.service.ts.
//
// • activeFrom / activeTo ('YYYY-MM-DD', activeTo EXCLUSIVO): a versão vale em
//   activeFrom ≤ dia < activeTo (sem activeTo: até hoje).
// • status: 'active' (a que vale agora — no máximo UMA por pessoa, índice
//   único parcial), 'superseded' (trocada por uma versão nova) ou
//   'deactivated' (a pessoa ficou sem dieta; decisão 5).
// • version: 1, 2, … (salvar de novo no mesmo dia mantém o número);
//   revision: conta cada gravação da conta (o baseRevision do próximo PUT).
// • format é DERIVADO pelo servidor (deriveDietFormat), nunca vem do app.
// • Ids de refeição/opção/item/tipo de dia são estáveis (o app manda; os
//   mesmos passam de uma versão para a outra).
// • Opção B/C e tipos de dia são GUARDADOS para todos os planos (decisão 2);
//   o limite do grátis vale no USO (N3.3/N3.4), não aqui.
// • Totais NÃO são gravados: o servidor calcula na leitura com os alimentos
//   atuais (decisão 3). Sem TTL: é o histórico da pessoa.
// • CP-N3.4 (D3) — metas declaradas PARCIAIS: só as kcal são obrigatórias
//   (proteína, carbo e gordura opcionais). Schema PRÓPRIO
//   (declaredTargetsSchema): o totalsSchema das opções (formato 2) continua
//   exigindo os 4 — afrouxar o dele deixaria uma opção sem macro passar. A
//   API completa na leitura (completePartialTargets, com a proteína do perfil).

import {
  DIET_AUTHORS,
  DIET_DAY_TYPES_MAX,
  DIET_DAY_TYPE_NAME_MAX_LENGTH,
  DIET_FORMATS,
  DIET_ID_MAX_LENGTH,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_LIST_MIN_LENGTH,
  DIET_MEALS_MAX,
  DIET_MEAL_NAME_MAX_LENGTH,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  DIET_PLAN_STATUSES,
  DIET_SOURCES,
  DIET_TEXT_MIN_LENGTH,
  MEAL_SLOTS,
  WEEKDAYS,
  type DietAuthor,
  type DietFormat,
  type DietOptionLabel,
  type DietPlanStatus,
  type DietSource,
  type MealSlot,
  type NutrientTotals,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { buildDietItemSchema, type IDietItem } from './dietItemSchema';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TOO_LONG = 'errors.validation.too_long';
const INVALID = 'errors.validation.invalid_option';

/** CP-N3.4 — metas declaradas gravadas como vieram (só kcal obrigatória). */
export interface IDietDeclaredTargets {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export interface IDietDayType {
  id: string;
  name: string;
  weekdays: number[];
  declaredTargets?: IDietDeclaredTargets;
}

export interface IDietOption {
  id: string;
  label: DietOptionLabel;
  /** Ausente quando a opção não tem itens. */
  items?: IDietItem[];
  /** Totais INFORMADOS (formato 2). */
  totals?: NutrientTotals;
}

export interface IDietMeal {
  id: string;
  name: string;
  time?: string;
  mealSlot?: MealSlot;
  dayTypeIds: string[];
  referenceOptionId: string;
  options: IDietOption[];
}

export interface IDietPlan {
  userId: mongoose.Types.ObjectId;
  version: number;
  revision: number;
  activeFrom: string;
  activeTo?: string | null;
  status: DietPlanStatus;
  author: DietAuthor;
  source: DietSource;
  format: DietFormat;
  declaredTargets?: IDietDeclaredTargets;
  dayTypes: IDietDayType[];
  meals: IDietMeal[];
  createdAt: Date;
  updatedAt: Date;
}

const listCap = (ceiling: number, min = 0) => ({
  validator: (list: unknown[]) => Array.isArray(list) && list.length >= min && list.length <= ceiling,
  message: TOO_LONG,
});

const idField = { type: String, required: true, maxlength: [DIET_ID_MAX_LENGTH, TOO_LONG] as [number, string] };

const totalsSchema = new mongoose.Schema<NutrientTotals>(
  {
    calories: { type: Number, required: true, min: 0 },
    protein: { type: Number, required: true, min: 0 },
    carbs: { type: Number, required: true, min: 0 },
    fat: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

// CP-N3.4 (D3) — metas declaradas parciais: schema próprio (ver o cabeçalho).
const declaredTargetsSchema = new mongoose.Schema<IDietDeclaredTargets>(
  {
    calories: { type: Number, required: true, min: 0 },
    protein: { type: Number, required: false, min: 0 },
    carbs: { type: Number, required: false, min: 0 },
    fat: { type: Number, required: false, min: 0 },
  },
  { _id: false }
);

const dayTypeSchema = new mongoose.Schema<IDietDayType>(
  {
    id: idField,
    name: {
      type: String,
      required: true,
      minlength: DIET_TEXT_MIN_LENGTH,
      maxlength: [DIET_DAY_TYPE_NAME_MAX_LENGTH, TOO_LONG],
    },
    weekdays: {
      type: [Number],
      default: [],
      validate: {
        validator: (days: number[]) =>
          days.length <= WEEKDAYS.length && days.every(day => (WEEKDAYS as readonly number[]).includes(day)),
        message: INVALID,
      },
    },
    declaredTargets: { type: declaredTargetsSchema, required: false },
  },
  { _id: false, id: false }
);

const optionSchema = new mongoose.Schema<IDietOption>(
  {
    id: idField,
    label: { type: String, enum: DIET_OPTION_LABELS, required: true },
    items: {
      type: [buildDietItemSchema({ withId: true })],
      default: undefined,
      validate: listCap(DIET_ITEMS_PER_OPTION_MAX),
    },
    totals: { type: totalsSchema, required: false },
  },
  { _id: false, id: false }
);

const mealSchema = new mongoose.Schema<IDietMeal>(
  {
    id: idField,
    name: {
      type: String,
      required: true,
      minlength: DIET_TEXT_MIN_LENGTH,
      maxlength: [DIET_MEAL_NAME_MAX_LENGTH, TOO_LONG],
    },
    time: { type: String, required: false },
    mealSlot: { type: String, enum: MEAL_SLOTS, required: false },
    dayTypeIds: { type: [String], default: [], validate: listCap(DIET_DAY_TYPES_MAX) },
    referenceOptionId: idField,
    options: { type: [optionSchema], required: true, validate: listCap(DIET_OPTIONS_PER_MEAL_MAX, DIET_LIST_MIN_LENGTH) },
  },
  { _id: false, id: false }
);

const dietPlanSchema = new mongoose.Schema<IDietPlan>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, required: true, min: 1 },
    revision: { type: Number, required: true, min: 0 },
    activeFrom: { type: String, required: true, match: LOCAL_DATE_PATTERN },
    activeTo: { type: String, required: false, match: LOCAL_DATE_PATTERN },
    status: { type: String, enum: DIET_PLAN_STATUSES, required: true },
    author: { type: String, enum: DIET_AUTHORS, required: true },
    source: { type: String, enum: DIET_SOURCES, required: true },
    format: { type: String, enum: DIET_FORMATS, required: true },
    declaredTargets: { type: declaredTargetsSchema, required: false },
    dayTypes: {
      type: [dayTypeSchema],
      required: true,
      validate: listCap(DIET_DAY_TYPES_MAX, DIET_LIST_MIN_LENGTH),
    },
    meals: { type: [mealSchema], default: [], validate: listCap(DIET_MEALS_MAX) },
  },
  {
    collection: 'diet_plans',
    timestamps: true,
  }
);

// Uma única versão ATIVA por pessoa (parcial: as antigas não entram).
dietPlanSchema.index({ userId: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
// Número da versão sem repetir.
dietPlanSchema.index({ userId: 1, version: 1 }, { unique: true });
// Uma versão por dia de início; também serve o GET ?date= (a última com
// activeFrom ≤ data).
dietPlanSchema.index({ userId: 1, activeFrom: 1 }, { unique: true });

export const DietPlanModel = mongoose.model<IDietPlan>('DietPlan', dietPlanSchema);
