// apps/api/src/middlewares/requestLogger.ts
// CP-N0.1 — Uma linha por requisição, em todos os ambientes (antes: só em
// development, em texto colorido). Em produção é JSON (utils/logger.ts):
//
//   {"level":"info","event":"http/request","msg":"GET /blend-logs/:id 200",
//    "requestId":"…","method":"GET","route":"/blend-logs/:id","status":200,
//    "durationMs":42.1,"userHash":"…"}
//
// Leva só: método, rota NO PADRÃO (nunca a URL com ids ou query), status,
// duração, requestId, código de erro nosso (quando a resposta é de erro) e o
// usuário em hash (só com LOG_USER_HASH_SALT). Nunca corpo, query,
// cabeçalhos, IP ou user-agent. /ping e /health vão em nível debug (fora do
// log de produção).
//
// CP-N2.3 — Para conferir o trust proxy (config/trustProxy.ts) no Railway:
//   • ipFromProxy: true quando o IP do cliente (req.ip) veio do
//     X-Forwarded-For, e não do socket (que é o proxy de borda);
//   • ipHash: o IP resolvido em hash com o sal do userHash (só com
//     LOG_USER_HASH_SALT). O IP em texto continua fora do log.

import type { NextFunction, Request, Response } from 'express';

import { getLogContext, hashIpForLog, hashUserIdForLog, logger, runWithLogContext } from '../utils/logger';

const HEALTH_CHECK_ROUTES = new Set(['/ping', '/health']);
const UNMATCHED_ROUTE = '(unmatched)';
const MAX_UNMATCHED_SEGMENTS = 6;
// Trecho fixo de rota com cara de segredo (ex.: o caminho do webhook do
// RevenueCat É o REVENUECAT_WEBHOOK_PATH_SECRET): nunca vai para o log.
const SECRET_LIKE_SEGMENT = /^[A-Za-z0-9_-]{24,}$/;
const SAFE_UNMATCHED_SEGMENT = /^[a-z][a-z-]{0,30}$/;

/**
 * Guarda a base do router (ex.: '/blend-logs') no momento em que ele é
 * montado. Necessário porque o Express 5 já restaurou `req.baseUrl` quando um
 * handler passa o erro adiante (next(err)), e a linha da requisição sairia
 * com '/:id' em vez de '/blend-logs/:id'. Usado no index.ts:
 * app.use('/blend-logs', rememberRouteBase, blendLogsRouter).
 */
export function rememberRouteBase(req: Request, res: Response, next: NextFunction): void {
  res.locals.routeBase = req.baseUrl;
  next();
}

function maskSecretSegments(path: string): string {
  return path
    .split('/')
    .map(segment => (segment.startsWith(':') || !SECRET_LIKE_SEGMENT.test(segment) ? segment : ':secret'))
    .join('/');
}

/** Rota sem match (404): só segmentos curtos em minúsculas ficam; o resto vira ':x'. */
function normalizeUnmatchedPath(originalUrl: string): string {
  const path = originalUrl.split(/[?#]/, 1)[0] ?? '';
  const segments = path.split('/').filter(Boolean);
  const kept = segments
    .slice(0, MAX_UNMATCHED_SEGMENTS)
    .map(segment => (SAFE_UNMATCHED_SEGMENT.test(segment) ? segment : ':x'));
  if (segments.length > MAX_UNMATCHED_SEGMENTS) kept.push('…');
  return `${UNMATCHED_ROUTE} /${kept.join('/')}`;
}

/** Rota no padrão do Express (ex.: '/blend-logs/:id'), sem ids, query nem segredo. */
export function resolveRoutePattern(req: Request, res: Response): string {
  try {
    const routePath: unknown = (req.route as { path?: unknown } | undefined)?.path;
    if (typeof routePath === 'string') {
      const base = typeof res.locals.routeBase === 'string' ? res.locals.routeBase : req.baseUrl;
      const joined = `${base}${routePath === '/' && base ? '' : routePath}` || '/';
      return maskSecretSegments(joined);
    }
    return normalizeUnmatchedPath(req.originalUrl ?? '');
  } catch {
    return UNMATCHED_ROUTE;
  }
}

/** IPv4 mapeado em IPv6 ('::ffff:1.2.3.4') e o mesmo IP: compara sem o prefixo. */
function plainIp(value: string | undefined): string | undefined {
  return value?.startsWith('::ffff:') ? value.slice(7) : value;
}

/** O IP do cliente veio do X-Forwarded-For (proxy confiável), e não do socket? */
export function isIpFromProxy(req: Request): boolean {
  const ip = plainIp(req.ip);
  const socketIp = plainIp(req.socket?.remoteAddress);
  return Boolean(ip && socketIp && ip !== socketIp);
}

function elapsedMs(startedAt: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 100_000) / 10;
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  const context = getLogContext();
  let logged = false;

  const logRequest = (): void => {
    if (logged) return;
    logged = true;

    try {
      const route = resolveRoutePattern(req, res);
      const status = res.statusCode;
      // 'close' sem 'finish': o cliente desistiu antes da resposta terminar
      // (ex.: timeout do app numa chamada de IA).
      const aborted = !res.writableFinished;
      const errorCode: unknown = res.locals.errorCode;
      const userHash = hashUserIdForLog(req.user?.sub);
      const ipHash = hashIpForLog(req.ip);
      const fields = {
        method: req.method,
        route,
        status,
        durationMs: elapsedMs(startedAt),
        ...(aborted && { aborted: true }),
        ...(typeof errorCode === 'string' && { code: errorCode }),
        ...(userHash && { userHash }),
        ipFromProxy: isIpFromProxy(req),
        ...(ipHash && { ipHash }),
      };
      const msg = `${req.method} ${route} ${status}${aborted ? ' (aborted)' : ''}`;
      const emit = (): void => {
        if (HEALTH_CHECK_ROUTES.has(route)) {
          logger.debug('http/request', msg, fields);
        } else if (status >= 500) {
          logger.warn('http/request', msg, fields);
        } else {
          logger.info('http/request', msg, fields);
        }
      };

      if (context) {
        runWithLogContext(context, emit);
      } else {
        emit();
      }
    } catch {
      // Melhor esforço.
    }
  };

  res.once('finish', logRequest);
  res.once('close', logRequest);
  next();
}
