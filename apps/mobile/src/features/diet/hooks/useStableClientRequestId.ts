// apps/mobile/src/features/diet/hooks/useStableClientRequestId.ts
// CP-N3.2 (risco E3) — clientRequestId do POST de alimento/refeição salva:
// nasce quando o formulário abre, é o MESMO em todas as tentativas (timeout,
// 403 → compra → reenviar) e só muda depois de um SUCESSO (renew). Nunca
// gerar outro depois de um timeout: duplicaria o cadastro e gastaria cota.

import { useCallback, useState } from 'react';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';

export interface StableClientRequestId {
  clientRequestId: string;
  /** Depois do sucesso (o próximo cadastro do mesmo formulário é outro). */
  renew: () => void;
}

export function useStableClientRequestId(): StableClientRequestId {
  const [clientRequestId, setClientRequestId] = useState(generateClientRequestId);
  const renew = useCallback(() => setClientRequestId(generateClientRequestId()), []);
  return { clientRequestId, renew };
}
