// CP-N2.3 — "Envie a fila agora", sem carregar o envio (reconnectSync puxa
// API, i18n e stores). O reconnectSync se registra aqui quando carrega (no
// arranque, pelo useNetworkStatus); antes disso o pedido não faz nada — o
// envio do arranque cobre.

let handler: (() => void) | null = null;

export function registerQueueSyncHandler(next: (() => void) | null): void {
  handler = next;
}

/** Pede um envio da fila agora (best-effort). */
export function requestQueueSync(): void {
  try {
    handler?.();
  } catch {
    // Pedido de envio nunca quebra quem pediu.
  }
}
