// CP-N2.3 (achado #5) — trust proxy: o IP do cliente atrás da borda do
// Railway, sem deixar o cliente escolher o próprio IP, e o campo no log para
// conferir depois do deploy (ipFromProxy + ipHash, nunca o IP em texto).
// Servidor Express real, na ordem do index.ts.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';

mock.module('../config/env', { namedExports: { env: { NODE_ENV: 'production' } } });
// O limitador só usa o verifyAccessToken para o limite autenticado (aqui não).
mock.module('../services/auth.service', {
  namedExports: {
    verifyAccessToken: () => {
      throw new Error('sem token');
    },
  },
});

const CLIENT_A = '203.0.113.7';
const CLIENT_B = '198.51.100.23';

interface TestServer {
  server: Server;
  baseUrl: string;
}

let proxied: TestServer;
let direct: TestServer;
let lines: string[] = [];
let restoreConsole: () => void = () => undefined;

async function startApp(hops: number): Promise<TestServer> {
  const { errorHandler } = await import('./errorHandler.js');
  const { requestContext } = await import('./requestContext.js');
  const { requestLogger } = await import('./requestLogger.js');
  const { authRegisterLimiter } = await import('./rateLimiter.js');

  const app = express();
  app.set('trust proxy', hops);
  app.use(requestContext);
  app.use(requestLogger);
  app.use(express.json());
  app.get('/ip', (req, res) => {
    res.json({ ip: req.ip });
  });
  app.post('/auth/register', authRegisterLimiter, (_req, res) => {
    res.status(400).json({ success: false });
  });
  app.use(errorHandler);

  const server = await new Promise<Server>(resolve => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  return { server, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

before(async () => {
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ userHashSalt: 'sal-de-teste-com-16+', format: 'json', minLevel: 'debug' });
  const { resolveTrustProxyHops } = await import('../config/trustProxy.js');
  proxied = await startApp(resolveTrustProxyHops('production', undefined));
  direct = await startApp(resolveTrustProxyHops('development', undefined));
});

after(async () => {
  restoreConsole();
  for (const { server } of [proxied, direct]) {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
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

/** Como a borda do Railway entrega: acrescenta à direita o IP de quem conectou nela. */
function viaEdge(clientIp: string, sentByClient?: string): Record<string, string> {
  return { 'X-Forwarded-For': sentByClient ? `${sentByClient}, ${clientIp}` : clientIp };
}

async function ipSeen(target: TestServer, headers: Record<string, string>): Promise<string> {
  const res = await fetch(`${target.baseUrl}/ip`, { headers });
  return ((await res.json()) as { ip: string }).ip;
}

async function requestLines(): Promise<Array<Record<string, unknown>>> {
  await new Promise(resolve => setTimeout(resolve, 20));
  return lines
    .map(line => JSON.parse(line) as Record<string, unknown>)
    .filter(entry => entry.event === 'http/request');
}

describe('CP-N2.3 — número de saltos', () => {
  it('production/staging: 1 (borda do Railway); development: 0; a variável manda quando existe', async () => {
    const { resolveTrustProxyHops } = await import('../config/trustProxy.js');
    assert.equal(resolveTrustProxyHops('production', undefined), 1);
    assert.equal(resolveTrustProxyHops('staging', undefined), 1);
    assert.equal(resolveTrustProxyHops('development', undefined), 0);
    assert.equal(resolveTrustProxyHops('production', 2), 2);
    assert.equal(resolveTrustProxyHops('production', 0), 0);
  });
});

describe('CP-N2.3 — req.ip com trust proxy = 1', () => {
  it('é o IP que a borda escreveu (o mais à direita)', async () => {
    assert.equal(await ipSeen(proxied, viaEdge(CLIENT_A)), CLIENT_A);
    assert.equal(await ipSeen(proxied, viaEdge(CLIENT_B)), CLIENT_B);
  });

  it('X-Forwarded-For inventado pelo cliente fica à esquerda e é ignorado', async () => {
    for (const spoof of ['1.1.1.1', '10.0.0.1, 8.8.8.8', CLIENT_B, 'lixo']) {
      assert.equal(await ipSeen(proxied, viaEdge(CLIENT_A, spoof)), CLIENT_A, spoof);
    }
  });

  it('development (0 saltos): ignora o cabeçalho e usa o socket', async () => {
    assert.equal(await ipSeen(direct, viaEdge(CLIENT_A, '1.1.1.1')), '127.0.0.1');
  });
});

describe('CP-N2.3 — limite por IP (cadastro) separa os clientes', () => {
  it('o cliente A no limite não bloqueia o B; trocar o X-Forwarded-For não livra o A', async () => {
    let status = 0;
    for (let attempt = 0; attempt < 30 && status !== 429; attempt += 1) {
      const res = await fetch(`${proxied.baseUrl}/auth/register`, { method: 'POST', headers: viaEdge(CLIENT_A) });
      status = res.status;
    }
    assert.equal(status, 429, 'o cliente A chega ao limite');

    const spoofed = await fetch(`${proxied.baseUrl}/auth/register`, {
      method: 'POST',
      headers: viaEdge(CLIENT_A, '9.9.9.9'),
    });
    assert.equal(spoofed.status, 429, 'cabeçalho inventado não fura o limite');

    const other = await fetch(`${proxied.baseUrl}/auth/register`, { method: 'POST', headers: viaEdge(CLIENT_B) });
    assert.equal(other.status, 400, 'o cliente B segue com a própria cota');
  });
});

describe('CP-N2.3 — log para conferir no Railway', () => {
  it('ipFromProxy true e ipHash (16 hex) — sem o IP em texto', async () => {
    await ipSeen(proxied, viaEdge(CLIENT_A));
    const [line] = await requestLines();
    assert.equal(line?.ipFromProxy, true);
    assert.match(String(line?.ipHash), /^[a-f0-9]{16}$/);
    assert.equal(lines.join('\n').includes(CLIENT_A), false);
  });

  it('mesmo cliente com cabeçalho inventado → mesmo ipHash; outro cliente → outro ipHash', async () => {
    await ipSeen(proxied, viaEdge(CLIENT_A));
    await ipSeen(proxied, viaEdge(CLIENT_A, '1.1.1.1'));
    await ipSeen(proxied, viaEdge(CLIENT_B));
    const [first, spoofed, other] = await requestLines();
    assert.equal(spoofed?.ipHash, first?.ipHash);
    assert.notEqual(other?.ipHash, first?.ipHash);
    assert.equal(lines.join('\n').includes('1.1.1.1'), false);
  });

  it('sem proxy (development): ipFromProxy false', async () => {
    await ipSeen(direct, viaEdge(CLIENT_A));
    const [line] = await requestLines();
    assert.equal(line?.ipFromProxy, false);
  });

  it('o ipHash não é o userHash do mesmo texto (domínio separado)', async () => {
    const { hashIpForLog, hashUserIdForLog } = await import('../utils/logger.js');
    assert.notEqual(hashIpForLog(CLIENT_A), hashUserIdForLog(CLIENT_A));
  });
});
