// apps/api/scripts/scriptErrors.ts
// CP-N1.3 — Erro de script sem vazar credencial: só nome e mensagem, com a
// parte usuário:senha de qualquer URI trocada (mesma regra do aiUsageReport).
export function describeScriptError(error: unknown): string {
  if (!(error instanceof Error)) return 'desconhecido';
  return `${error.name}: ${error.message.replace(/\/\/[^@\s]+@/g, '//[credenciais]@')}`;
}
