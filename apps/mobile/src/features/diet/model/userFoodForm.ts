// apps/mobile/src/features/diet/model/userFoodForm.ts
// CP-N3.2 (Tarefa 5) — Formulário de Meus alimentos, sem React e sem rede
// (testado em userFoodForm.cpN32.test.ts).
//
// • O estado guarda TEXTOS (o que a pessoa digitou); a leitura vira números
//   com parseStrictDecimal (vírgula ou ponto). Texto inválido vira NaN e o
//   schema do shared acusa o campo.
// • kcal vazio = calculado pelos macros (caloriesFromMacros, 4/4/9 do shared,
//   como no registro rápido); macro vazio = 0. Tudo vazio = erro próprio.
// • A validação é a do shared (createUserFoodSchema — a mesma da API); os
//   issues viram erros por campo ('name', 'servings.0.amount'...). Algumas
//   mensagens genéricas do schema ganham texto próprio (soma dos macros,
//   porção que não dá conta, rótulo repetido, peso/quantidade > 0).
// • Edição: o mesmo schema confere o alimento INTEIRO (com a base original);
//   o PATCH leva só o que mudou (buildUserFoodPatch do shared).
// • Erros do servidor (400 errors[]) usam o mesmo mapa de caminho.

import {
  USER_FOOD_SERVINGS_MAX,
  caloriesFromMacros,
  createUserFoodSchema,
  hasMacroCalorieMismatch,
  type CreateUserFoodInput,
  type UpdateUserFoodInput,
  type UserFoodBase,
  type UserFoodResponse,
  type UserFoodState,
} from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { parseStrictDecimal } from '../../../utils/numericInput.utils';
import { DIET_MACRO_DECIMALS, DIET_QUANTITY_DECIMALS } from '../hooks/useDietFormat';

/** Casas aceitas nos campos de macro/kcal (as mesmas da dieta). */
export const USER_FOOD_MACRO_DECIMALS = DIET_MACRO_DECIMALS;
/** Casas aceitas em peso da unidade, densidade e quantidade da porção. */
export const USER_FOOD_AMOUNT_DECIMALS = DIET_QUANTITY_DECIMALS;

export type ServingMeasure = 'grams' | 'ml';

export interface UserFoodServingDraft {
  /** Id estável da porção (o da API ou um UUID novo — a dieta referencia). */
  id: string;
  label: string;
  amount: string;
  measure: ServingMeasure;
}

export interface UserFoodFormState {
  name: string;
  brand: string;
  base: UserFoodBase;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  unitWeight: string;
  density: string;
  state: UserFoodState | null;
  servings: UserFoodServingDraft[];
}

/** Número → texto do campo (sem milhar; vírgula no pt-BR) — useDietFormat().formatInputNumber. */
export type FormatInputNumber = (value: number, decimals: number) => string;

export const USER_FOOD_FORM_MESSAGES = {
  mustBePositive: 'userFoods.form.mustBePositive',
  macroSumTooHigh: 'userFoods.form.macroSumTooHigh',
  servingUnresolvable: 'userFoods.form.servingUnresolvable',
  servingDuplicate: 'userFoods.form.servingDuplicate',
  caloriesRequired: 'userFoods.form.caloriesRequired',
} as const;

const INVALID_OPTION = 'errors.validation.invalid_option';

export function emptyUserFoodForm(base: UserFoodBase = 'per_100g'): UserFoodFormState {
  return {
    name: '',
    brand: '',
    base,
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    unitWeight: '',
    density: '',
    state: null,
    servings: [],
  };
}

export function userFoodFormFromResponse(food: UserFoodResponse, format: FormatInputNumber): UserFoodFormState {
  const number = (value: number | null, decimals: number) => (value === null ? '' : format(value, decimals));
  return {
    name: food.name,
    brand: food.brand ?? '',
    base: food.base,
    calories: number(food.calories, USER_FOOD_MACRO_DECIMALS),
    protein: number(food.protein, USER_FOOD_MACRO_DECIMALS),
    carbs: number(food.carbs, USER_FOOD_MACRO_DECIMALS),
    fat: number(food.fat, USER_FOOD_MACRO_DECIMALS),
    unitWeight: number(food.unitWeightGrams, USER_FOOD_AMOUNT_DECIMALS),
    density: number(food.densityGPerMl, USER_FOOD_AMOUNT_DECIMALS),
    state: food.state,
    servings: food.servings.map(serving => ({
      id: serving.id,
      label: serving.label,
      amount: number(serving.grams ?? serving.ml, USER_FOOD_AMOUNT_DECIMALS),
      measure: serving.ml !== null && serving.grams === null ? 'ml' : 'grams',
    })),
  };
}

/** Porção nova (id UUID novo — nunca reaproveitado). */
export function newServingDraft(measure: ServingMeasure, generate: () => string = generateClientRequestId): UserFoodServingDraft {
  return { id: generate(), label: '', amount: '', measure };
}

export function canAddServing(form: Pick<UserFoodFormState, 'servings'>): boolean {
  return form.servings.length < USER_FOOD_SERVINGS_MAX;
}

/** Texto → número: undefined = vazio; NaN = inválido. */
export function readFormDecimal(text: string, decimals: number): number | undefined {
  if (text.trim().length === 0) return undefined;
  return parseStrictDecimal(text, decimals) ?? Number.NaN;
}

export interface UserFoodFormReading {
  /** Corpo do POST (sem clientRequestId) — também o "alimento inteiro" da edição. */
  input: CreateUserFoodInput;
  /** Erros por campo: chave i18n ou JSON de faixa (translateValidationMessage). */
  errors: Record<string, string>;
  /** kcal calculado pelos macros (campo kcal vazio); null se digitado ou sem macro. */
  calculatedCalories: number | null;
  /** kcal digitado não bate com os macros (aviso, não bloqueia). */
  macroMismatch: boolean;
}

/** Caminho de issue do schema/API → chave do campo no formulário. */
export function userFoodFieldKey(path: ReadonlyArray<string | number>): string {
  const [head, index, leaf] = path;
  if (head === 'servings' && typeof index === 'number') {
    if (leaf === 'grams' || leaf === 'ml') return `servings.${index}.amount`;
    if (leaf === 'label') return `servings.${index}.label`;
    return `servings.${index}`;
  }
  if (head === 'unitWeightGrams') return 'unitWeight';
  if (head === 'densityGPerMl') return 'density';
  return String(head ?? 'form');
}

/** Mensagem genérica do schema → texto próprio do formulário quando dá para saber o motivo. */
function friendlyMessage(path: ReadonlyArray<string | number>, message: string): string {
  if (message !== INVALID_OPTION) return message;
  const [head, index, leaf] = path;
  if (head === 'protein') return USER_FOOD_FORM_MESSAGES.macroSumTooHigh;
  if (head === 'servings' && typeof index === 'number' && leaf === undefined) return USER_FOOD_FORM_MESSAGES.servingUnresolvable;
  if (head === 'servings' && leaf === 'label') return USER_FOOD_FORM_MESSAGES.servingDuplicate;
  return message;
}

/** Issues (schema do shared ou errors[] do 400: 'servings.0.grams') → erros por campo (o primeiro vale). */
export function userFoodErrorsFromIssues(
  issues: ReadonlyArray<{ path: ReadonlyArray<string | number> | string; message: string }>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const path =
      typeof issue.path === 'string'
        ? issue.path.split('.').map(part => (/^\d+$/.test(part) ? Number(part) : part))
        : issue.path;
    const key = userFoodFieldKey(path);
    if (errors[key] === undefined) errors[key] = friendlyMessage(path, issue.message);
  }
  return errors;
}

function positiveError(value: number | undefined): string | undefined {
  return value !== undefined && Number.isFinite(value) && value <= 0 ? USER_FOOD_FORM_MESSAGES.mustBePositive : undefined;
}

/** Lê o formulário, monta o corpo e valida pelo schema do shared. */
export function readUserFoodForm(form: UserFoodFormState): UserFoodFormReading {
  const calories = readFormDecimal(form.calories, USER_FOOD_MACRO_DECIMALS);
  const protein = readFormDecimal(form.protein, USER_FOOD_MACRO_DECIMALS);
  const carbs = readFormDecimal(form.carbs, USER_FOOD_MACRO_DECIMALS);
  const fat = readFormDecimal(form.fat, USER_FOOD_MACRO_DECIMALS);
  const unitWeight = readFormDecimal(form.unitWeight, USER_FOOD_AMOUNT_DECIMALS);
  const density = readFormDecimal(form.density, USER_FOOD_AMOUNT_DECIMALS);

  const macros = [protein, carbs, fat];
  const macrosFinite = macros.every(value => value === undefined || Number.isFinite(value));
  const anyMacro = macros.some(value => value !== undefined);
  const calculatedCalories =
    calories === undefined && anyMacro && macrosFinite ? caloriesFromMacros(protein ?? 0, carbs ?? 0, fat ?? 0) : null;
  const finalCalories = calories ?? calculatedCalories ?? Number.NaN;

  const servings = form.servings.map(serving => {
    // Vazio: NaN no campo da medida (o schema acusa a quantidade, não "grams OU ml").
    const amount = readFormDecimal(serving.amount, USER_FOOD_AMOUNT_DECIMALS) ?? Number.NaN;
    return serving.measure === 'grams'
      ? { id: serving.id, label: serving.label, grams: amount }
      : { id: serving.id, label: serving.label, ml: amount };
  });

  const input: CreateUserFoodInput = {
    name: form.name,
    ...(form.brand.trim().length > 0 && { brand: form.brand }),
    base: form.base,
    calories: finalCalories,
    protein: protein ?? 0,
    carbs: carbs ?? 0,
    fat: fat ?? 0,
    ...(unitWeight !== undefined && { unitWeightGrams: unitWeight }),
    ...(density !== undefined && { densityGPerMl: density }),
    servings,
    ...(form.state !== null && { state: form.state }),
    origin: 'manual',
  };

  const parsed = createUserFoodSchema.safeParse(input);
  const errors = parsed.success ? {} : userFoodErrorsFromIssues(parsed.error.issues);

  // kcal e macros todos vazios: mensagem própria (não "valor entre 0 e 900").
  if (calories === undefined && !anyMacro) errors.calories = USER_FOOD_FORM_MESSAGES.caloriesRequired;
  // Peso e quantidade: "maior que zero" com mensagem própria (decisões: mínimo exclusivo).
  const weightZero = positiveError(unitWeight);
  if (weightZero) errors.unitWeight = weightZero;
  form.servings.forEach((serving, index) => {
    const zero = positiveError(readFormDecimal(serving.amount, USER_FOOD_AMOUNT_DECIMALS));
    if (zero) errors[`servings.${index}.amount`] = zero;
  });

  const macroMismatch =
    calories !== undefined &&
    Number.isFinite(calories) &&
    macrosFinite &&
    hasMacroCalorieMismatch({ calories, protein: protein ?? 0, carbs: carbs ?? 0, fat: fat ?? 0 });

  return { input, errors, calculatedCalories, macroMismatch };
}

/** O formulário inteiro no formato do PATCH (para buildUserFoodPatch). */
export function editableFromInput(input: CreateUserFoodInput): UpdateUserFoodInput {
  return {
    name: input.name,
    brand: input.brand ?? null,
    calories: input.calories,
    protein: input.protein,
    carbs: input.carbs,
    fat: input.fat,
    unitWeightGrams: input.unitWeightGrams ?? null,
    densityGPerMl: input.densityGPerMl ?? null,
    servings: input.servings ?? [],
    state: input.state ?? null,
  };
}

/** Assinatura do formulário (sair com alterações → "Descartar alterações?"). */
export function userFoodFormSignature(form: UserFoodFormState): string {
  return JSON.stringify(form);
}
