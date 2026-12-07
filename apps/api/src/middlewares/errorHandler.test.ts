// Testes do errorHandler global com um servidor Express real e os mesmos parsers
// do index.ts (json 50kb e raw 1mb): erros do body-parser saem com código próprio,
// e não como erro interno. Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it, mock } from 'node:test';

import express from 'express';

const envMock = { NODE_ENV: 'production' };
mock.module('../config/env', { namedExports: { env: envMock } });

const WEBHOOK_SECRET = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';

let server: Server;
let baseUrl: string;

before(async () => {
  const { errorHandler } = await import('./errorHandler.js');
  const { rememberRouteBase } = await import('./requestLogger.js');
  const app = express();
  app.post('/raw', express.raw({ type: 'application/json', limit: '1mb' }), (_req, res) => {
    res.json({ success: true });
  });
  app.use(express.json({ limit: '50kb' }));
  app.post('/json', (_req, res) => {
    res.json({ success: true });
  });
  app.get('/boom', () => {
    throw new Error('segredo interno do banco');
  });
  app.get('/mongo-duplicate', () => {
    throw Object.assign(new Error('E11000 duplicate key error dup key: { email: "pessoa@exemplo.com" }'), {
      name: 'MongoServerError',
      code: 11000,
    });
  });
  const webhooks = express.Router();
  webhooks.post(`/revenuecat/${WEBHOOK_SECRET}`, () => {
    throw new Error('falha no webhook');
  });
  app.use('/webhooks', rememberRouteBase, webhooks);
  app.get('/deliberate', () => {
    throw Object.assign(new Error('Fuso inválido.'), { statusCode: 400, code: 'timezone/invalid' });
  });
  app.use(errorHandler);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function post(path: string, body: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

for (const nodeEnv of ['production', 'development']) {
  describe(`errorHandler (${nodeEnv})`, () => {
    before(() => {
      envMock.NODE_ENV = nodeEnv;
    });

    it('JSON acima de 50kb: 413 request/payload-too-large, sem stack', async () => {
      const result = await post('/json', JSON.stringify({ productId: 'a'.repeat(60_000) }));

      assert.equal(result.status, 413);
      assert.deepEqual(result.body, {
        success: false,
        code: 'request/payload-too-large',
        message: 'Request body is too large.',
      });
    });

    it('corpo cru acima de 1mb (rota do webhook): 413 request/payload-too-large', async () => {
      const result = await post('/raw', JSON.stringify({ x: 'a'.repeat(1_100_000) }));

      assert.equal(result.status, 413);
      assert.equal(result.body.code, 'request/payload-too-large');
    });

    it('JSON malformado: 400 request/invalid-json, sem vazar a mensagem do parser', async () => {
      const result = await post('/json', '{"productId": ');

      assert.equal(result.status, 400);
      assert.deepEqual(result.body, {
        success: false,
        code: 'request/invalid-json',
        message: 'Request body is not valid JSON.',
      });
    });

    it('corpo dentro do limite continua passando', async () => {
      const result = await post('/json', JSON.stringify({ productId: 'a'.repeat(40_000) }));

      assert.equal(result.status, 200);
    });

    it('erro deliberado continua com o próprio código', async () => {
      const res = await fetch(`${baseUrl}/deliberate`);
      const body = (await res.json()) as Record<string, unknown>;

      assert.equal(res.status, 400);
      assert.equal(body.code, 'timezone/invalid');
    });
  });
}

describe('errorHandler — erro não tratado continua igual', () => {
  it('em produção: 500 unexpected-error, sem a mensagem original', async () => {
    envMock.NODE_ENV = 'production';
    const res = await fetch(`${baseUrl}/boom`);
    const body = (await res.json()) as Record<string, unknown>;

    assert.equal(res.status, 500);
    assert.equal(body.code, 'unexpected-error');
    assert.equal(body.message, 'An unexpected error occurred.');
    assert.equal(body.stack, undefined);
  });

  it('em desenvolvimento: 500 network/internal-server-error com a mensagem', async () => {
    envMock.NODE_ENV = 'development';
    const res = await fetch(`${baseUrl}/boom`);
    const body = (await res.json()) as Record<string, unknown>;

    assert.equal(res.status, 500);
    assert.equal(body.code, 'network/internal-server-error');
    assert.equal(body.message, 'segredo interno do banco');
  });
});

describe('errorHandler — log do erro não tratado', () => {
  function captureErrorLines(): { lines: () => Array<Record<string, unknown>>; restore: () => void } {
    const errorLog = mock.method(console, 'error', () => undefined);
    return {
      lines: () => errorLog.mock.calls.map(call => JSON.parse(String(call.arguments[0])) as Record<string, unknown>),
      restore: () => errorLog.mock.restore(),
    };
  }

  it('em produção: uma linha JSON http/error com rota no padrão, nome, mensagem e stack — sem vazar na resposta', async () => {
    envMock.NODE_ENV = 'production';
    const capture = captureErrorLines();

    try {
      const res = await fetch(`${baseUrl}/boom`);
      const body = (await res.json()) as Record<string, unknown>;

      assert.equal(res.status, 500);
      assert.equal(body.message, 'An unexpected error occurred.');
      const lines = capture.lines();
      assert.equal(lines.length, 1);

      const [line] = lines;
      assert.equal(line?.level, 'error');
      assert.equal(line?.event, 'http/error');
      assert.equal(line?.method, 'GET');
      assert.equal(line?.route, '/boom');
      assert.equal(line?.statusCode, 500);
      assert.equal(line?.errorName, 'Error');
      assert.equal(line?.errorMessage, 'segredo interno do banco');
      assert.match(String(line?.stack), /segredo interno do banco/);
      assert.equal('path' in (line ?? {}), false);
    } finally {
      capture.restore();
    }
  });

  it('erro deliberado (4xx de negócio) e erro do body-parser não entram no log de erro', async () => {
    envMock.NODE_ENV = 'production';
    const capture = captureErrorLines();

    try {
      await fetch(`${baseUrl}/deliberate`);
      await post('/json', '{"productId": ');

      assert.equal(capture.lines().length, 0);
    } finally {
      capture.restore();
    }
  });

  it('CP-N0.1: erro de biblioteca com `code` (ex.: Mongo 11000) não passa por deliberado — resposta genérica e log', async () => {
    envMock.NODE_ENV = 'production';
    const capture = captureErrorLines();

    try {
      const res = await fetch(`${baseUrl}/mongo-duplicate`);
      const body = (await res.json()) as Record<string, unknown>;

      assert.equal(res.status, 500);
      assert.equal(body.code, 'unexpected-error');
      assert.equal(JSON.stringify(body).includes('pessoa@exemplo.com'), false);

      const [line] = capture.lines();
      assert.equal(line?.event, 'http/error');
      assert.equal(line?.errorCode, 11000);
      assert.equal(JSON.stringify(line).includes('pessoa@exemplo.com'), false);
    } finally {
      capture.restore();
    }
  });

  it('CP-N0.1: rota com segredo no caminho (webhook) sai mascarada no log', async () => {
    envMock.NODE_ENV = 'production';
    const capture = captureErrorLines();

    try {
      await fetch(`${baseUrl}/webhooks/revenuecat/${WEBHOOK_SECRET}`, { method: 'POST' });

      const [line] = capture.lines();
      assert.equal(line?.route, '/webhooks/revenuecat/:secret');
      assert.equal(JSON.stringify(capture.lines()).includes(WEBHOOK_SECRET), false);
    } finally {
      capture.restore();
    }
  });
});
