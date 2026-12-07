// CP-N0.1 — Só para testes: lê a linha JSON do logger (utils/logger.ts) no
// formato que os testes antigos inspecionavam no console — [mensagem, campos].
// Assim os testes continuam conferindo exatamente os mesmos campos de antes.

const ENVELOPE_KEYS = new Set(['timestamp', 'level', 'event', 'msg', 'requestId', 'job', 'userHash']);

export interface ParsedLogLine {
  level: string;
  event: string;
  msg: string;
  /** Campos do log, sem o envelope (timestamp, level, event, msg, requestId…). */
  fields: Record<string, unknown>;
  entry: Record<string, unknown>;
}

export function parseLogLine(args: readonly unknown[]): ParsedLogLine | undefined {
  if (args.length !== 1 || typeof args[0] !== 'string') return undefined;
  try {
    const entry = JSON.parse(args[0]) as Record<string, unknown>;
    if (typeof entry.event !== 'string' || typeof entry.msg !== 'string') return undefined;
    const fields = Object.fromEntries(Object.entries(entry).filter(([key]) => !ENVELOPE_KEYS.has(key)));
    return { level: String(entry.level), event: entry.event, msg: entry.msg, fields, entry };
  } catch {
    return undefined;
  }
}

/**
 * Converte os argumentos de uma chamada de console feita pelo logger em
 * [mensagem, campos] (ou [mensagem] sem campos). Argumentos que não vieram
 * do logger voltam como estão.
 */
export function toLegacyLogArgs(args: readonly unknown[]): unknown[] {
  const parsed = parseLogLine(args);
  if (!parsed) return [...args];
  return Object.keys(parsed.fields).length > 0 ? [parsed.msg, parsed.fields] : [parsed.msg];
}
