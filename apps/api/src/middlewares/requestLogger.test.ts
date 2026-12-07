// CP-N0.1 — requestId e log de requisição com um servidor Express real, na
// mesma ordem do index.ts: requestContext → requestLogger → json → rotas
// (com rememberRouteBase) → errorHandler.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';

mock.module('../config/env', { namedExports: { env: { NODE_ENV: 'production' } } });

const EMAIL = 'pessoa.real@exemplo.com';
const USER_ID = '665f1b2c3d4e5f6a7b8c9d0e';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let server: Server;
let baseUrl: string;
let lines: string[] = [];
let restoreConsole: () => void = () => undefined;

before(async () => {
  const { errorHandler } = await import('./errorHandler.js');
  const { requestContext } = await import('./requestContext.js');
  const { rememberRouteBase, requestLogger } = await import('./requestLogger.js');
  const { configureLogger, logger } = await import('../utils/logger.js');
  const { sendErrorResponse } = await import('../utils/error.utils.js');
  configureLogger({ userHashSalt: 'sal-de-teste-com-16+' });

  const app = express();
  app.use(requestContext);
  app.use(requestLogger);
  app.use(express.json());

  const ping = express.Router();
  ping.get('/ping', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const blendLogs = express.Router();
  blendLogs.use((req, _res, next) => {
    req.user = { sub: USER_ID, email: EMAIL, iat: 0, exp: 0 };
    next();
  });
  blendLogs.get('/:id', async (_req, res) => {
    await new Promise(resolve => setTimeout(resolve, 2));
    logger.info('ai/request', 'log dentro do handler');
    res.json({ ok: true });
  });
  blendLogs.post('/', (_req, res) => {
    res.status(201).json({ ok: true });
  });
  blendLogs.get('/:id/boom', async () => {
    await new Promise(resolve => setTimeout(resolve, 1));
    throw new Error(`falhou para ${EMAIL}`);
  });
  blendLogs.get('/:id/limit', (_req, res) => {
    sendErrorResponse(res, { statusCode: 403, code: 'blend/free-tier-limit', message: `limite de ${EMAIL}` });
  });

  app.use('/', rememberRouteBase, ping);
  app.use('/blend-logs', rememberRouteBase, blendLogs);
  app.use((_req, res) => {
    sendErrorResponse(res, { statusCode: 404, code: 'resource/not-found', message: 'Route not found.' });
  });
  app.use(errorHandler);

  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => {
  restoreConsole();
  lines = [];
  const mocks = (['debug', 'info', 'warn', 'error'] as const).map(level =>
    mock.method(console, level, (line: unknown) => {
      lines.push(String(line));
    })
  );
  restoreConsole = () => mocks.forEach(m => m.mock.restore());
});

after(() => restoreConsole());

// A linha da requisição é gravada no 'finish', logo depois da resposta.
async function settle(): Promise<Array<Record<string, unknown>>> {
  await new Promise(resolve => setTimeout(resolve, 20));
  return lines.map(line => JSON.parse(line) as Record<string, unknown>);
}

function requestLines(entries: Array<Record<string, unknown>>) {
  return entries.filter(entry => entry.event === 'http/request');
}

describe('CP-N0.1 — requestId', () => {
  it('gera um UUID e devolve no X-Request-Id da resposta', async () => {
    const res = await fetch(`${baseUrl}/blend-logs/665f00000000000000000001`);
    assert.match(res.headers.get('x-request-id') ?? '', UUID);
  });

  it('aceita X-Request-Id do cliente com formato seguro e o usa no log', async () => {
    const res = await fetch(`${baseUrl}/blend-logs/abc`, { headers: { 'X-Request-Id': 'app-abc-123' } });
    assert.equal(res.headers.get('x-request-id'), 'app-abc-123');
    const [line] = requestLines(await settle());
    assert.equal(line?.requestId, 'app-abc-123');
  });

  it('ignora X-Request-Id inseguro (texto livre, grande demais) e gera outro', async () => {
    for (const unsafe of [`<script>${EMAIL}`, 'a'.repeat(65), 'com espaço', 'x_y']) {
      const res = await fetch(`${baseUrl}/blend-logs/abc`, { headers: { 'X-Request-Id': unsafe } });
      assert.match(res.headers.get('x-request-id') ?? '', UUID, unsafe);
    }
    assert.equal(lines.join('\n').includes(EMAIL), false);
  });
});

describe('CP-N0.1 — requestLogger', () => {
  it('uma linha por requisição: rota no padrão, status, duração, requestId e userHash — sem id, query nem corpo', async () => {
    const res = await fetch(`${baseUrl}/blend-logs/665f00000000000000000001?from=2026-01-01&email=${EMAIL}`);
    const entries = await settle();
    const [line] = requestLines(entries);

    assert.equal(requestLines(entries).length, 1);
    assert.equal(line?.level, 'info');
    assert.equal(line?.method, 'GET');
    assert.equal(line?.route, '/blend-logs/:id');
    assert.equal(line?.status, 200);
    assert.equal(typeof line?.durationMs, 'number');
    assert.equal(line?.requestId, res.headers.get('x-request-id'));
    assert.match(String(line?.userHash), /^[a-f0-9]{16}$/);

    const text = lines.join('\n');
    for (const forbidden of ['665f00000000000000000001', 'from=', '2026-01-01', EMAIL, USER_ID]) {
      assert.equal(text.includes(forbidden), false, forbidden);
    }
    // O log de dentro do handler (depois de um await) leva o mesmo requestId.
    assert.equal(entries.find(entry => entry.msg === 'log dentro do handler')?.requestId, line?.requestId);
  });

  it('nunca registra corpo nem cabeçalhos (POST com alergia, dieta, e-mail, foto e Authorization)', async () => {
    await fetch(`${baseUrl}/blend-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc' },
      body: JSON.stringify({ email: EMAIL, allergies: ['amendoim'], diet: 'vegano', imageBase64: 'iVBORw0KGgo'.repeat(20) }),
    });
    const [line] = requestLines(await settle());
    assert.equal(line?.route, '/blend-logs');
    assert.equal(line?.status, 201);
    const text = lines.join('\n');
    for (const forbidden of [EMAIL, 'amendoim', 'vegano', 'iVBORw0KGgo', 'eyJhbGci', 'Bearer', 'user-agent', '127.0.0.1']) {
      assert.equal(text.includes(forbidden), false, forbidden);
    }
  });

  it('erro no handler: linha http/error + linha da requisição com o mesmo requestId e a rota completa', async () => {
    const res = await fetch(`${baseUrl}/blend-logs/665f00000000000000000001/boom`);
    const entries = await settle();
    const error = entries.find(entry => entry.event === 'http/error');
    const [request] = requestLines(entries);

    assert.equal(res.status, 500);
    assert.equal(error?.level, 'error');
    assert.equal(error?.route, '/blend-logs/:id/boom');
    assert.equal(request?.route, '/blend-logs/:id/boom');
    assert.equal(request?.level, 'warn');
    assert.equal(request?.code, 'unexpected-error');
    assert.equal(error?.requestId, res.headers.get('x-request-id'));
    assert.equal(request?.requestId, error?.requestId);
    assert.equal(lines.join('\n').includes(EMAIL), false);
  });

  it('4xx de negócio: só a linha da requisição, com o code (sem mensagem livre), nada em nível error', async () => {
    await fetch(`${baseUrl}/blend-logs/abc/limit`);
    const entries = await settle();
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.status, 403);
    assert.equal(entries[0]?.code, 'blend/free-tier-limit');
    assert.equal(entries[0]?.level, 'info');
    assert.equal(lines.join('\n').includes('limite de'), false);
  });

  it('rota inexistente (404): segmentos com id/segredo viram ":x"', async () => {
    await fetch(`${baseUrl}/webhooks/revenuecat/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6?token=abc`);
    const [line] = requestLines(await settle());
    assert.equal(line?.status, 404);
    assert.equal(line?.route, '(unmatched) /webhooks/revenuecat/:x');
  });

  it('/ping fica fora do log de produção (nível debug)', async () => {
    await fetch(`${baseUrl}/ping`);
    assert.equal(requestLines(await settle()).length, 0);
  });
});
