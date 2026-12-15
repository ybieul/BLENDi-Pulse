// apps/api/src/middlewares/errorHandler.ts
// Middleware global de tratamento de erros — deve ser o ÚLTIMO middleware registrado.
// Captura qualquer erro não tratado e retorna resposta JSON padronizada.

import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import {
  DEFAULT_ERROR_CODE,
  DEFAULT_ERROR_MESSAGE,
  VALIDATION_ERROR_CODE,
  type ApiError,
} from '../utils/error.utils';
import { describeErrorForLog, safeStackForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { resolveRoutePattern } from './requestLogger';

/**
 * Mensagem genérica para erros não tratados explicitamente em produção.
 * Código dedicado ('unexpected-error', sem prefixo de domínio) para que o
 * mobile resolva a tradução via `errors.unexpected_error` — mesma convenção
 * flat de `code.replace(/[/-]/g, '_')` usada em todo o app
 * (`apps/mobile/src/utils/error.utils.ts`).
 */
const UNEXPECTED_ERROR_CODE = 'unexpected-error';
const UNEXPECTED_ERROR_MESSAGE = 'An unexpected error occurred.';

/**
 * Erros do body-parser (express.json) são do cliente, não do servidor: o
 * corpo passou do limite ou não é JSON. Sem este mapa eles caíam no código
 * genérico de erro interno, mesmo com o status certo (413/400).
 */
const BODY_PARSER_ERRORS: Record<string, { statusCode: number; code: string; message: string }> = {
  'entity.too.large': {
    statusCode: 413,
    code: 'request/payload-too-large',
    message: 'Request body is too large.',
  },
  'entity.parse.failed': {
    statusCode: 400,
    code: 'request/invalid-json',
    message: 'Request body is not valid JSON.',
  },
};

const TIMEZONE_INVALID_CODE = 'timezone/invalid';
const INVALID_LOCAL_DATE_MESSAGE = /^(Invalid LocalDate|LocalDate out of range)/;
const INTL_INVALID_TIME_ZONE_MESSAGE = /^Invalid time zone specified/i;
/** Mongoose (CastError, ValidationError, StrictModeError) e BSON (ObjectId malformado). */
const INVALID_INPUT_ERROR_NAMES = new Set(['CastError', 'ValidationError', 'StrictModeError', 'BSONError']);

/**
 * CP-N2.3 — Entradas inválidas que escapavam como 500 (achado #4): passam a
 * 400 com um código EXISTENTE. A mensagem é sempre a nossa, fixa — a do
 * Mongoose/BSON traz o valor recebido.
 *   • fuso inválido: InvalidTimeZoneError do shared (tem `code`, mas não
 *     `statusCode`, então saía 500 'timezone/invalid') e o RangeError do Intl;
 *   • data inválida (RangeError do shared ao ler 'YYYY-MM-DD');
 *   • id/valor que o Mongoose não converte ou não valida.
 */
export function resolveClientInputError(err: unknown): { code: string; message: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const { name, message, code, statusCode } = err as { name?: unknown; message?: unknown; code?: unknown; statusCode?: unknown };
  // Erro nosso já com status: nada a mudar.
  if (typeof statusCode === 'number') return null;
  const text = typeof message === 'string' ? message : '';
  if (code === TIMEZONE_INVALID_CODE || name === 'InvalidTimeZoneError' || (err instanceof RangeError && INTL_INVALID_TIME_ZONE_MESSAGE.test(text))) {
    return { code: TIMEZONE_INVALID_CODE, message: 'Invalid IANA timezone.' };
  }
  if (err instanceof RangeError && INVALID_LOCAL_DATE_MESSAGE.test(text)) {
    return { code: VALIDATION_ERROR_CODE, message: 'Invalid date.' };
  }
  if (typeof name === 'string' && INVALID_INPUT_ERROR_NAMES.has(name)) {
    return { code: VALIDATION_ERROR_CODE, message: 'Invalid input.' };
  }
  return null;
}

/** Código nosso, no formato 'domínio/erro' (ex.: 'timezone/invalid', 'shoppingList/not-found'). */
const DELIBERATE_ERROR_CODE = /^[A-Za-z][A-Za-z0-9-]*\/[a-z0-9-]+$/;

export function isDeliberateErrorCode(code: unknown): code is string {
  return typeof code === 'string' && DELIBERATE_ERROR_CODE.test(code);
}

export function errorHandler(
  err: ApiError,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  const isDev = env.NODE_ENV === 'development';

  const bodyParserError = typeof err.type === 'string' ? BODY_PARSER_ERRORS[err.type] : undefined;
  if (bodyParserError) {
    res.locals.errorCode = bodyParserError.code;
    res.status(bodyParserError.statusCode).json({
      success: false,
      code: bodyParserError.code,
      message: bodyParserError.message,
    });
    return;
  }

  const clientInputError = resolveClientInputError(err);
  if (clientInputError) {
    // Fica no log (pode ser dado corrompido no banco, não só entrada do
    // cliente) — só o nome do erro e a rota, nunca a mensagem (tem o valor).
    logger.warn('http/error', 'client input error', {
      method: req.method,
      route: resolveRoutePattern(req, res),
      statusCode: 400,
      code: clientInputError.code,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    res.locals.errorCode = clientInputError.code;
    res.status(400).json({ success: false, code: clientInputError.code, message: clientInputError.message });
    return;
  }

  const statusCode = err.statusCode ?? 500;

  // Erro "deliberado": foi construído com `code` explícito no formato
  // 'domínio/erro' (ex: buildInvalidTimezoneError → 'timezone/invalid') —
  // a mensagem já é controlada pelo time e segura para expor em qualquer
  // ambiente. Usamos só `code`, não `statusCode`, como critério: bibliotecas
  // de terceiros também setam `.statusCode` em seus próprios erros por
  // convenção (ex: o `SyntaxError` do body-parser em JSON malformado tem
  // `.statusCode = 400`, mas não é um erro nosso) — usar `statusCode` como
  // critério classificaria esse caso como "deliberado" e vazaria a mensagem
  // crua da biblioteca mesmo em produção, exatamente o problema que esta
  // tarefa resolve.
  // CP-N0.1: e não basta ter `code`: MongoServerError (`code: 11000`, com o
  // valor da chave duplicada — ex.: e-mail — na mensagem), erros do Node
  // (`ECONNRESET`), do jose (`ERR_JWT_...`) e do axios (`ERR_BAD_RESPONSE`)
  // também têm. Antes eles passavam por "deliberados": a mensagem crua ia na
  // resposta em produção e nada ia para o log. Agora só conta o formato
  // nosso, 'domínio/erro' (DELIBERATE_ERROR_CODE).
  // Erro "não deliberado": exceção genérica não tratada por um controller
  // (erro de biblioteca, bug de código, falha de conexão do Mongoose) — a
  // mensagem original pode conter detalhe interno e só deve vazar em
  // desenvolvimento, para facilitar debug.
  const isDeliberate = isDeliberateErrorCode(err.code);

  // Antes só o app recebia o 'unexpected-error': em produção a causa não ia
  // para lugar nenhum. Só o que NÃO é deliberado entra aqui (os 4xx de
  // negócio seguem fora do nível error: o `code` deles já sai na linha
  // http/request do requestLogger, sem mensagem livre). Nome, mensagem e
  // stack vão para o log do servidor, nunca para a resposta; sem corpo nem
  // query da requisição.
  //
  // CP-N0.1: logger estruturado (requestId vem do contexto) e a rota no
  // PADRÃO, não `req.path` — o caminho real tem ids e, no webhook do
  // RevenueCat, o próprio segredo da URL.
  if (!isDeliberate) {
    logger.error('http/error', 'unhandled error', {
      method: req.method,
      route: resolveRoutePattern(req, res),
      statusCode,
      // CP-L1: mensagem e stack mascaradas pelo logger (e-mail, token,
      // base64, query; ex.: chave duplicada do Mongo traz o valor na mensagem).
      ...describeErrorForLog(err, { includeMessage: true }),
      errorName: err instanceof Error ? err.name : 'UnknownError',
      // CP-N1.2: a 1ª linha da stack repete a mensagem (Mongoose: com o valor).
      stack: safeStackForLog(err),
    });
  }

  const code = isDeliberate ? err.code ?? DEFAULT_ERROR_CODE : isDev ? DEFAULT_ERROR_CODE : UNEXPECTED_ERROR_CODE;
  res.locals.errorCode = code;
  const message = isDeliberate || isDev
    ? err.message || DEFAULT_ERROR_MESSAGE
    : UNEXPECTED_ERROR_MESSAGE;

  res.status(statusCode).json({
    success: false,
    code,
    message,
    // Stack trace apenas em desenvolvimento — nunca exponha em produção
    ...(isDev && { stack: err.stack }),
  });
}
