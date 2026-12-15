// CP-N2.3 (achados #5, #7 e #9) — O que precisa parar quando a sessão acaba
// (Sair, logout forçado, excluir conta), sem o auth.store importar quem faz
// (a fila e o Desfazer puxam a API, que puxa o auth.store: ciclo). Cada
// módulo se registra ao carregar; o auth.store chama runSessionEndHandlers()
// no COMEÇO do logout, antes de revogar e tirar o token — assim nenhum envio
// novo sai com o token que está indo embora (e nenhum 401 dispara um segundo
// logout).

type SessionEndHandler = () => void;

const handlers = new Set<SessionEndHandler>();

/** Registra; devolve a função que tira o registro. */
export function onSessionEnd(handler: SessionEndHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** Roda todos (um que falhe não impede os outros). */
export function runSessionEndHandlers(): void {
  for (const handler of [...handlers]) {
    try {
      handler();
    } catch {
      // Melhor esforço: sair da conta nunca trava.
    }
  }
}
