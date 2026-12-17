// apps/mobile/src/features/diet/model/savedMealForm.ts
// CP-N3.2 (Tarefa 6) — Editor de refeição salva, sem React e sem rede
// (testado em savedMealForm.cpN32.test.ts).
//
// • Dois modos, como a opção da dieta (DietItemsEditor): 'foods' (itens
//   alimento + quantidade + unidade; itens "só total" que vieram do servidor
//   continuam na lista) ou 'total' (kcal/P/C/G da refeição inteira → UM item
//   kind 'total' com o nome da refeição). O rascunho guarda os dois conteúdos
//   (trocar de modo e voltar não perde nada); só o do modo atual vai na API.
// • Os itens da refeição salva NÃO têm id no servidor: o editor dá ids
//   locais (generateClientRequestId) e tira antes do POST/PATCH.
// • Validação pelo schema do shared (createSavedMealSchema — o mesmo da API),
//   issues → erros por campo/item. Quantidade ≤ 0 → mensagem própria.
// • Totais ao vivo: computeItemNutrients (a mesma conta da API) para os itens
//   com alimento carregado; o total do servidor para o item não mexido; item
//   que não dá conta (ou ainda sem alimento) BLOQUEIA salvar.
// • PATCH só com o que mudou (nome, refeição sugerida, itens).

import {
  computeItemNutrients,
  createSavedMealSchema,
  savedMealResponseToInput,
  sumNutrients,
  type CreateSavedMealInput,
  type MealSlot,
  type NutrientTotals,
  type SavedMealItemInput,
  type SavedMealResponse,
  type UpdateSavedMealInput,
  type UserFoodResponse,
} from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import type { DietFieldError } from '../api/dietServiceError';
import type { DietItemsEditorServerItem } from '../components/DietItemsEditor';
import {
  resolveDraftTotals,
  type DietDraftItem,
  type DietDraftTotals,
  type DietOptionMode,
} from './dietDraft';
import { dietFieldErrorMessage } from './dietDraftValidation';

export interface SavedMealDraft {
  name: string;
  mealSlot: MealSlot | null;
  mode: DietOptionMode;
  /** Modo 'foods'. */
  items: DietDraftItem[];
  /** Modo 'total'. */
  totals: DietDraftTotals;
}

export const EMPTY_SAVED_MEAL_TOTALS: DietDraftTotals = { calories: null, protein: null, carbs: null, fat: null };

export const SAVED_MEAL_FORM_MESSAGES = {
  itemsRequired: 'savedMeals.editor.itemsRequired',
  quantityPositive: 'diet.errors.quantityPositive',
} as const;

export function emptySavedMealDraft(): SavedMealDraft {
  return { name: '', mealSlot: null, mode: 'foods', items: [], totals: { ...EMPTY_SAVED_MEAL_TOTALS } };
}

export interface SavedMealDraftFromServer {
  draft: SavedMealDraft;
  /** Itens como vieram, pelo id LOCAL (nome e total sem carregar o alimento). */
  serverItems: Map<string, DietItemsEditorServerItem>;
}

/**
 * Resposta → rascunho. Um único item "só total" abre no modo 'total' (é
 * como o editor grava esse modo); o resto abre em 'foods'.
 */
export function savedMealDraftFromResponse(
  meal: SavedMealResponse,
  generate: () => string = generateClientRequestId,
): SavedMealDraftFromServer {
  const serverItems = new Map<string, DietItemsEditorServerItem>();
  const only = meal.items.length === 1 ? meal.items[0] : undefined;
  if (only?.kind === 'total') {
    return {
      draft: {
        name: meal.name,
        mealSlot: meal.mealSlot,
        mode: 'total',
        items: [],
        totals: { calories: only.calories, protein: only.protein, carbs: only.carbs, fat: only.fat },
      },
      serverItems,
    };
  }
  const items: DietDraftItem[] = meal.items.map(item => {
    const id = generate();
    if (item.kind === 'total') {
      return { kind: 'total', id, name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
    }
    serverItems.set(id, {
      name: item.food?.name ?? '',
      quantity: item.quantity,
      unit: item.unit,
      servingId: item.servingId,
      servingLabel: item.servingLabel ?? null,
      nutrients: item.nutrients,
      unresolved: item.unresolved,
      archived: item.food?.archived ?? false,
    });
    return {
      kind: 'food',
      id,
      userFoodId: item.userFoodId,
      quantity: item.quantity,
      unit: item.unit,
      ...(item.servingId !== null && { servingId: item.servingId }),
    };
  });
  return {
    draft: { name: meal.name, mealSlot: meal.mealSlot, mode: 'foods', items, totals: { ...EMPTY_SAVED_MEAL_TOTALS } },
    serverItems,
  };
}

function hasAnyTotal(totals: DietDraftTotals): boolean {
  return [totals.calories, totals.protein, totals.carbs, totals.fat].some(value => value !== null);
}

/** Item do rascunho → item da API (sem o id local; mesma ordem de campos do mapeador do shared). */
function itemToInput(item: DietDraftItem): SavedMealItemInput {
  if (item.kind === 'total') {
    return { kind: 'total', name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  }
  return {
    kind: 'food',
    userFoodId: item.userFoodId,
    quantity: item.quantity,
    unit: item.unit,
    ...(item.servingId !== undefined && { servingId: item.servingId }),
  };
}

/** Rascunho → corpo do POST (sem clientRequestId). */
export function savedMealDraftToInput(draft: SavedMealDraft): CreateSavedMealInput {
  const items: SavedMealItemInput[] =
    draft.mode === 'total'
      ? hasAnyTotal(draft.totals)
        ? [{ kind: 'total', name: draft.name, ...resolveDraftTotals(draft.totals) }]
        : []
      : draft.items.map(itemToInput);
  return {
    name: draft.name,
    ...(draft.mealSlot !== null && { mealSlot: draft.mealSlot }),
    items,
  };
}

export interface SavedMealValidation {
  ok: boolean;
  /** 'name' | 'items' | 'mealSlot' | 'totals.<campo>' → mensagem. */
  fieldErrors: Record<string, string>;
  /** Por id LOCAL do item. */
  itemErrors: Record<string, string>;
}

/** Valida o rascunho com o schema do shared (o mesmo da API). */
export function validateSavedMealDraft(draft: SavedMealDraft): SavedMealValidation {
  const input = savedMealDraftToInput(draft);
  const fieldErrors: Record<string, string> = {};
  const itemErrors: Record<string, string> = {};
  const parsed = createSavedMealSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [head, index, leaf] = issue.path;
      if (head === 'items' && typeof index === 'number') {
        if (draft.mode === 'total') {
          // O item único do modo 'total' leva o nome da refeição e os 4 totais.
          const key = leaf === 'name' ? 'name' : `totals.${String(leaf)}`;
          fieldErrors[key] ??= issue.message;
        } else {
          const item = draft.items[index];
          if (item) itemErrors[item.id] ??= issue.message;
        }
      } else if (head === 'items') {
        fieldErrors.items ??= SAVED_MEAL_FORM_MESSAGES.itemsRequired;
      } else {
        fieldErrors[String(head)] ??= issue.message;
      }
    }
  }
  for (const item of draft.items) {
    if (draft.mode === 'foods' && item.kind === 'food' && Number.isFinite(item.quantity) && item.quantity <= 0) {
      itemErrors[item.id] = SAVED_MEAL_FORM_MESSAGES.quantityPositive;
    }
  }
  const ok = Object.keys(fieldErrors).length === 0 && Object.keys(itemErrors).length === 0;
  return { ok, fieldErrors, itemErrors };
}

/** Errors[] do 400 ('items.0.quantity') → os mesmos mapas da validação local. */
export function savedMealErrorsFromServer(
  draft: SavedMealDraft,
  errors: ReadonlyArray<DietFieldError>,
): Pick<SavedMealValidation, 'fieldErrors' | 'itemErrors'> {
  const fieldErrors: Record<string, string> = {};
  const itemErrors: Record<string, string> = {};
  for (const error of errors) {
    const { field } = error;
    // CP-N3.3: item sem conta → o motivo (diet.unresolved.<reason>) no item.
    const message = dietFieldErrorMessage(error);
    const [head, index] = field.split('.');
    if (head === 'items' && index !== undefined && /^\d+$/.test(index) && draft.mode === 'foods') {
      const item = draft.items[Number(index)];
      if (item) itemErrors[item.id] ??= message;
    } else if (head === 'items' && draft.mode === 'total') {
      fieldErrors['totals.calories'] ??= message;
    } else {
      fieldErrors[head] ??= message;
    }
  }
  return { fieldErrors, itemErrors };
}

/** Corpo do PATCH com SÓ o que mudou; null = nada mudou. */
export function buildSavedMealPatch(original: SavedMealResponse, input: CreateSavedMealInput): UpdateSavedMealInput | null {
  const before = savedMealResponseToInput(original);
  const patch: UpdateSavedMealInput = {};
  if (input.name !== before.name) patch.name = input.name;
  if ((input.mealSlot ?? null) !== (before.mealSlot ?? null)) patch.mealSlot = input.mealSlot ?? null;
  if (JSON.stringify(input.items) !== JSON.stringify(before.items)) patch.items = input.items;
  return Object.keys(patch).length > 0 ? patch : null;
}

export interface SavedMealLiveTotals {
  /** Soma dos itens que dão conta (null = nada para somar ainda). */
  totals: NutrientTotals | null;
  /** Itens que não dão conta ou ainda sem alimento carregado: bloqueiam salvar. */
  blockingItemIds: Set<string>;
}

/** O item não foi mexido desde o servidor (mesma quantidade/unidade/porção)? */
function untouched(item: Extract<DietDraftItem, { kind: 'food' }>, server: DietItemsEditorServerItem | undefined): boolean {
  return (
    server !== undefined &&
    server.quantity === item.quantity &&
    server.unit === item.unit &&
    server.servingId === (item.servingId ?? null)
  );
}

/** Total ao vivo do modo 'foods' e itens que bloqueiam o salvar. */
export function computeSavedMealLiveTotals(
  items: ReadonlyArray<DietDraftItem>,
  foods: ReadonlyMap<string, UserFoodResponse>,
  serverItems: ReadonlyMap<string, DietItemsEditorServerItem>,
): SavedMealLiveTotals {
  const parts: NutrientTotals[] = [];
  const blockingItemIds = new Set<string>();
  for (const item of items) {
    if (item.kind === 'total') {
      parts.push({ calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat });
      continue;
    }
    const food = foods.get(item.userFoodId);
    if (food) {
      const result = computeItemNutrients(food, item.quantity, item.unit, item.servingId);
      if (result.ok) parts.push({ calories: result.calories, protein: result.protein, carbs: result.carbs, fat: result.fat });
      else blockingItemIds.add(item.id);
      continue;
    }
    const server = serverItems.get(item.id);
    if (untouched(item, server) && server?.nutrients) parts.push(server.nutrients);
    else blockingItemIds.add(item.id);
  }
  return { totals: parts.length > 0 ? sumNutrients(parts) : null, blockingItemIds };
}

/** Assinatura do rascunho (sair com alterações → "Descartar alterações?"). */
export function savedMealDraftSignature(draft: SavedMealDraft): string {
  return JSON.stringify(savedMealDraftToInput(draft));
}
