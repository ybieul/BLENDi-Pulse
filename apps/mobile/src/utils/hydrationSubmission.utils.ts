// CP-N1.3 — Id do envio (clientRequestId) e dia local de um registro de água.
//
// Gerados UMA vez por toque no botão e reaproveitados em qualquer reenvio da
// mesma ação (o interceptor de 401 reenvia a mesma requisição, com o mesmo
// corpo): o servidor devolve o registro já gravado em vez de duplicar.
//
// O dia é "hoje" no fuso do APARELHO (o mesmo critério do blend). Fuso
// ilegível cai em UTC e nunca lança.

import { todayLocalDate, type LocalDate } from '@blendi/shared';

import { generateClientRequestId } from './clientRequestId.utils';

export interface HydrationSubmissionIds {
  clientRequestId: string;
  localDate: LocalDate;
}

function deviceToday(instant: Date): LocalDate {
  const valid = Number.isFinite(instant.getTime()) ? instant : new Date();
  try {
    return todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone, valid);
  } catch {
    return todayLocalDate('UTC', valid);
  }
}

export function createHydrationSubmissionIds(
  now: Date = new Date(),
  /** CP-N2.1 — copo registrado num dia passado pelo Diário (dentro da janela). */
  localDate?: LocalDate,
): HydrationSubmissionIds {
  return { clientRequestId: generateClientRequestId(), localDate: localDate ?? deviceToday(now) };
}
