// CP-L1 — O que vai para o log quando algo falha, sem dado da conta.
//
// Objetos de erro brutos carregam mais do que parece: o erro de validação
// do `jose` traz o `payload` do token (com e-mail), o MongoServerError de
// chave duplicada traz `keyValue` (userId, e-mail), o nodemailer traz o
// destinatário na mensagem e no `envelope`, erros de push trazem tokens.
// Regra: log de erro leva o nome e o código do erro, nunca o objeto inteiro,
// nunca userId, e-mail, nome ou token. A mensagem só entra quando quem chama
// sabe que ela é montada sem valores da conta (`includeMessage`).

import { redactSensitiveText } from '@blendi/shared';

export interface ErrorLogInfo {
  errorName: string;
  errorCode?: string | number;
  statusCode?: number;
  errorMessage?: string;
}

// CP-N0.1: os padrões moram no redator único do @blendi/shared (mesmo usado
// pelo app antes de enviar erro ao PostHog). Além de e-mail, JWT, token de
// push e credencial de URI, agora também Bearer, base64, query string e
// "password=/token=/api_key=" soltos na mensagem.

/** Mascara credenciais, e-mail, tokens, base64 e query string num texto que vai para o log. */
export function redactForLog(text: string, options: { maxLength?: number } = {}): string {
  return redactSensitiveText(text, options);
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function describeErrorForLog(err: unknown, options: { includeMessage?: boolean } = {}): ErrorLogInfo {
  if (!(err instanceof Error)) {
    return { errorName: typeof err === 'object' && err !== null ? 'NonErrorObject' : typeof err };
  }

  const record = err as Error & { code?: unknown; statusCode?: unknown; status?: unknown; responseCode?: unknown };
  const code = typeof record.code === 'string' || typeof record.code === 'number' ? record.code : undefined;
  const statusCode = readNumber(record.statusCode) ?? readNumber(record.status) ?? readNumber(record.responseCode);

  return {
    errorName: err.name,
    ...(code !== undefined && { errorCode: code }),
    ...(statusCode !== undefined && { statusCode }),
    ...(options.includeMessage && { errorMessage: redactForLog(err.message) }),
  };
}
