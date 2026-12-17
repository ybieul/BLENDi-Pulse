// apps/mobile/src/features/diet/model/foodPickerResult.ts
// CP-N3.2 — Como o FoodPicker devolve o alimento escolhido a quem o abriu.
//
// Padrão escolhido: CANAL por requestId (em memória), não função nos params.
// • Params de rota precisam ser serializáveis (o React Navigation avisa com
//   callback nos params, e o estado da navegação pode ser restaurado).
// • `navigate(..., { merge: true })` com o resultado nos params da tela de
//   origem funcionaria para UMA origem, mas o editor de refeição da dieta E o
//   editor de refeição salva usam o mesmo FoodPicker — o canal não depende de
//   saber o nome da rota de origem.
// Fluxo:
//   1. a origem cria `const requestId = createFoodPickerRequestId()` (um por
//      abertura) e assina: useFoodPickerResult(requestId, result => …);
//   2. navega: navigation.navigate('FoodPicker', { target: { kind, requestId } });
//   3. o FoodPicker, ao confirmar quantidade + unidade, chama
//      deliverFoodPickerResult(target.requestId, result) e navigation.goBack();
//   4. a origem (que continuou montada embaixo na pilha) recebe UMA vez.
// O resultado leva o alimento inteiro (UserFoodResponse): a origem já tem o
// que precisa para os totais ao vivo (computeItemNutrients) e para o rótulo
// da porção; o FoodPicker também grava o alimento em ['userFood', id].

import { useEffect, useRef } from 'react';
import type { FoodUnit, UserFoodResponse } from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';

/** Quem abriu o FoodPicker (vai nos params da rota: só dados serializáveis). */
export type FoodPickerTarget =
  /** Editor de refeição da dieta: item novo na opção `optionId` da refeição `mealId`. */
  | { kind: 'dietOption'; requestId: string; mealId: string; optionId: string }
  /** Editor de refeição salva: item novo na lista. */
  | { kind: 'savedMeal'; requestId: string }
  /** CP-N3.3 — "Comi algo diferente": item novo no desvio (G4). */
  | { kind: 'deviation'; requestId: string };

export interface FoodPickerResult {
  food: UserFoodResponse;
  quantity: number;
  unit: FoodUnit;
  /** Só com unit = 'serving'. */
  servingId?: string;
}

type Listener = (result: FoodPickerResult) => void;

const pending = new Map<string, FoodPickerResult>();
const listeners = new Map<string, Listener>();

export function createFoodPickerRequestId(): string {
  return generateClientRequestId();
}

/** O FoodPicker entrega. Sem ninguém ouvindo ainda, fica guardado até a origem assinar. */
export function deliverFoodPickerResult(requestId: string, result: FoodPickerResult): void {
  const listener = listeners.get(requestId);
  if (listener) {
    listener(result);
    return;
  }
  pending.set(requestId, result);
}

/** A origem recebe o resultado (uma vez por entrega). */
export function useFoodPickerResult(requestId: string | null, onResult: Listener): void {
  const handlerRef = useRef(onResult);
  handlerRef.current = onResult;

  useEffect(() => {
    if (!requestId) return undefined;
    const listener: Listener = result => handlerRef.current(result);
    listeners.set(requestId, listener);
    const waiting = pending.get(requestId);
    if (waiting) {
      pending.delete(requestId);
      listener(waiting);
    }
    return () => {
      if (listeners.get(requestId) === listener) listeners.delete(requestId);
    };
  }, [requestId]);
}

/** Fim de sessão / testes. */
export function clearFoodPickerResults(): void {
  pending.clear();
  listeners.clear();
}
