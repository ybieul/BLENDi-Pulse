// CP-N2.2 — "Tem um blend por terminar?", para o botão "+ Registrar" voltar
// direto ao Blend: timer contando, OU tempo acabado e avaliação pendente (o
// blend só é gravado depois dela; sem voltar à tela, poderia se perder).
//
// `isTimerRunning` sozinho não basta: continua true se a gravação falhar, com
// o blend já na fila e a tela do Blend sem botões. Aí o "+" prenderia a
// pessoa lá, então o blend já entregue não conta (wasBlendHandedOff).

import { wasBlendHandedOff } from './pendingBlends.utils';

export interface BlendTimerState {
  isTimerRunning: boolean;
  /** Date na sessão; texto ISO depois de relido do aparelho (blend.store). */
  timerStartedAt: Date | string | null;
}

export function hasUnfinishedBlend(state: BlendTimerState): boolean {
  if (!state.isTimerRunning || state.timerStartedAt === null) return false;
  const startedAt = new Date(state.timerStartedAt).getTime();
  if (Number.isNaN(startedAt)) return false;
  return !wasBlendHandedOff(startedAt);
}
