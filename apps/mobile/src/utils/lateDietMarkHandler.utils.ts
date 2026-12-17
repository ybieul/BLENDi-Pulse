// apps/mobile/src/utils/lateDietMarkHandler.utils.ts
// CP-N3.3 (revisão) — Registro, sem dependências, de quem resolve a marcação
// da dieta que chegou ao servidor DEPOIS da lápide (desmarcada/desfeita com o
// envio no ar). A fila (reconnectSync) lê; a marcação (features/diet/marking/
// lateDietMark) registra. Módulo à parte para que registrar não puxe a fila
// inteira para quem só usa a marcação.

import type { DietMealLogResponse } from '@blendi/shared';
import type { PendingDietMealLog } from './pendingBlends.utils';

export type LateDietMarkHandler = (item: PendingDietMealLog, response: DietMealLogResponse) => Promise<void>;

let registered: LateDietMarkHandler | null = null;

/** null volta ao padrão da fila (apaga só se ainda é ela e não há nada mais novo). */
export function setLateDietMarkHandler(handler: LateDietMarkHandler | null): void {
  registered = handler;
}

export function getLateDietMarkHandler(): LateDietMarkHandler | null {
  return registered;
}
