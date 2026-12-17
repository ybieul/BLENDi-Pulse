// apps/mobile/src/features/diet/model/deviationDraft.ts
// CP-N3.3 (Tarefa 5, T6, G4) — Estado local do "Comi algo diferente": um
// reducer simples (sem dietDraftStore — o rascunho da dieta é outro fluxo).
//
// • Começa com os itens da opção de base (alimentos e/ou totais; opção só
//   com totais informados vira 1 item "total" com o nome da refeição).
// • Itens de alimento e "total" avulsos podem se misturar (G4).
// • Totais ao vivo: alimento carregado → computeItemNutrients (a mesma conta
//   da API). Sem o alimento (offline), mesma unidade/porção do servidor →
//   escala LINEAR dos valores que o servidor devolveu (T6); outra unidade sem
//   o alimento → sem conta (o envio vai sem valor do aparelho: precisa de
//   internet). Item com motivo (unresolved) bloqueia o salvar.
// • Salvar como nova opção C fica para depois (fora do N3.3).

import {
  computeItemNutrients,
  roundNutrient,
  sumNutrients,
  type DietDeviationItemInput,
  type DietPlanResponse,
  type NutrientTotals,
  type UserFoodResponse,
} from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import type { DietItemsEditorServerItem } from '../components/DietItemsEditor';
import type { DietDraftItem, DietItemPatch } from './dietDraft';

type DietOptionResponse = DietPlanResponse['meals'][number]['options'][number];

export interface DeviationDraft {
  items: DietDraftItem[];
  /** Mexeu em algo (sair pergunta "Descartar?"). */
  dirty: boolean;
}

export type DeviationAction =
  | { type: 'update'; itemId: string; patch: DietItemPatch }
  | { type: 'remove'; itemId: string }
  | { type: 'add'; item: DietDraftItem };

export interface DeviationInit {
  draft: DeviationDraft;
  /** Itens (alimento) como o servidor devolveu, pelo id LOCAL. */
  serverItems: Map<string, DietItemsEditorServerItem>;
}

/** Opção de base → rascunho inicial. Sem opção: lista vazia. */
export function deviationDraftFromOption(
  option: DietOptionResponse | null,
  mealName: string,
  generate: () => string = generateClientRequestId,
): DeviationInit {
  const serverItems = new Map<string, DietItemsEditorServerItem>();
  if (!option) return { draft: { items: [], dirty: false }, serverItems };
  if (!option.items || option.items.length === 0) {
    const declared = option.declaredTotals ?? option.totals;
    const items: DietDraftItem[] = declared ? [{ kind: 'total', id: generate(), name: mealName, ...declared }] : [];
    return { draft: { items, dirty: false }, serverItems };
  }
  const items = option.items.map((item): DietDraftItem => {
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
  return { draft: { items, dirty: false }, serverItems };
}

function withPatch(item: DietDraftItem, patch: DietItemPatch): DietDraftItem {
  const next: DietDraftItem = { ...item, ...patch };
  // Saiu de 'serving': a porção não vale mais (o schema recusa servingId com outra unidade).
  if (next.kind === 'food' && next.unit !== 'serving' && next.servingId !== undefined) {
    const rest = { ...next };
    delete rest.servingId;
    return rest;
  }
  return next;
}

export function deviationReducer(state: DeviationDraft, action: DeviationAction): DeviationDraft {
  switch (action.type) {
    case 'update':
      return { dirty: true, items: state.items.map(item => (item.id === action.itemId ? withPatch(item, action.patch) : item)) };
    case 'remove':
      return { dirty: true, items: state.items.filter(item => item.id !== action.itemId) };
    case 'add':
      return { dirty: true, items: [...state.items, action.item] };
    default:
      return state;
  }
}

export interface DeviationTotals {
  /** Soma do que deu conta (null sem nenhum item com conta). */
  totals: NutrientTotals | null;
  /** Todos os itens deram conta no aparelho (pode ir para a fila — M7). */
  computed: boolean;
  /** Itens com motivo (unresolved): bloqueiam o salvar. */
  blockingItemIds: Set<string>;
}

function scaleLinear(nutrients: NutrientTotals, factor: number): NutrientTotals {
  return {
    calories: roundNutrient(nutrients.calories * factor),
    protein: roundNutrient(nutrients.protein * factor),
    carbs: roundNutrient(nutrients.carbs * factor),
    fat: roundNutrient(nutrients.fat * factor),
  };
}

export function computeDeviationTotals(
  items: ReadonlyArray<DietDraftItem>,
  foods: ReadonlyMap<string, UserFoodResponse>,
  serverItems: ReadonlyMap<string, DietItemsEditorServerItem>,
): DeviationTotals {
  const parts: NutrientTotals[] = [];
  const blockingItemIds = new Set<string>();
  let computed = true;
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
    const sameUnit = server !== undefined && server.unit === item.unit && server.servingId === (item.servingId ?? null);
    if (sameUnit && server.nutrients && server.quantity > 0 && Number.isFinite(item.quantity)) {
      parts.push(scaleLinear(server.nutrients, item.quantity / server.quantity));
      continue;
    }
    if (server?.unresolved) blockingItemIds.add(item.id);
    computed = false;
  }
  return {
    totals: parts.length > 0 ? sumNutrients(parts) : null,
    computed: computed && blockingItemIds.size === 0,
    blockingItemIds,
  };
}

/** Itens do rascunho → corpo da marcação (sem o id local). */
export function deviationItemsToInput(items: ReadonlyArray<DietDraftItem>): DietDeviationItemInput[] {
  return items.map(item => {
    if (item.kind === 'total') {
      return { kind: 'total', name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
    }
    return {
      kind: 'food',
      userFoodId: item.userFoodId,
      quantity: item.quantity,
      unit: item.unit,
      ...(item.unit === 'serving' && item.servingId ? { servingId: item.servingId } : {}),
    };
  });
}
