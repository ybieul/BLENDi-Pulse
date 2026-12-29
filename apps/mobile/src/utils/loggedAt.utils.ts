// CP-N4.5 — A hora do toque no corpo do POST.

/**
 * { loggedAt } em ISO, ou nada se a hora falta ou é inválida (item de build
 * antigo sem a hora: não inventa). O envio online manda a MESMA hora que a
 * fila guardaria; o servidor só a aceita no dia do registro (resolveLoggedAt).
 */
export function loggedAtField(loggedAt: Date | string | undefined): { loggedAt?: string } {
  if (loggedAt === undefined) return {};
  const date = loggedAt instanceof Date ? loggedAt : new Date(loggedAt);
  return Number.isFinite(date.getTime()) ? { loggedAt: date.toISOString() } : {};
}
