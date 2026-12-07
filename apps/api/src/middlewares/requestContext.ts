// apps/api/src/middlewares/requestContext.ts
// CP-N0.1 — requestId de cada requisição. PRIMEIRO middleware da cadeia
// (antes do helmet, do CORS e do webhook): até um erro de CORS ou do parser
// sai com o id.
//
// • Gera um id (crypto.randomUUID) ou aceita o X-Request-Id do cliente se
//   tiver formato seguro (1 a 64 caracteres [A-Za-z0-9-]) — o app manda o
//   seu, assim um timeout que o app viu cruza com a linha do Railway.
//   Qualquer outro valor é ignorado (nada de texto livre do cliente no log).
// • Devolve no cabeçalho X-Request-Id da resposta.
// • Fica disponível para toda a requisição via AsyncLocalStorage
//   (utils/logger.ts lê dali). Escolha do AsyncLocalStorage: é nativo do
//   Node (sem biblioteca), segue a requisição por todo `await`, callback de
//   promise e timer, então services e utils fundo na pilha (aiProvider,
//   prompt builders) logam com o id sem mudar nenhuma assinatura. Passar
//   `req` por parâmetro exigiria mexer em dezenas de funções que nem
//   conhecem o Express. Testado com o Express 5 do projeto: o contexto
//   sobrevive ao express.json() e aos handlers async.

import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

import { runWithLogContext } from '../utils/logger';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

/** Id vindo do cliente, se tiver formato seguro; senão undefined. */
export function readSafeRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value) ? value : undefined;
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = readSafeRequestId(req.get(REQUEST_ID_HEADER)) ?? randomUUID();
  req.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  runWithLogContext({ requestId }, () => next());
}
