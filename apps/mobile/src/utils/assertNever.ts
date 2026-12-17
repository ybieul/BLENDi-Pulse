// CP-N3.3 (M1) — Fecha um `switch` sobre uma união: um tipo novo que ninguém
// tratou vira erro de tipo (aqui no build), não um caso esquecido calado.
// Em execução (dado de um build mais novo que passou pela leitura), lança.

export function assertNever(value: never, context = 'valor'): never {
  throw new Error(`Caso não tratado (${context}): ${String(value)}`);
}
