// CP-N2.2 — "Tem um blend por terminar?", para o botão "+ Registrar" voltar
// direto ao Blend: timer contando, OU tempo acabado e avaliação pendente (o
// blend só é gravado depois dela; sem voltar à tela, poderia se perder).
//
// CP-N2.2a: a tela do Blend encerra o blend (isTimerRunning false) quando ele
// vai para a fila ou é recusado de vez; falha com resposta do servidor deixa o
// blend ativo, com "Tentar de novo" na tela — e o "+" leva até lá. A conferência
// wasBlendHandedOff fica como rede de segurança para o estado gravado por um
// build anterior (blend na fila com o timer ainda marcado), que prenderia a
// pessoa numa tela sem botões.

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
