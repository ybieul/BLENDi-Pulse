// CP-N2.3 (achado #4) — entradas inválidas que escapavam como 500 viram 400
// com código EXISTENTE ('timezone/invalid' ou 'validation/invalid-input'),
// com mensagem fixa (nunca a do Mongoose/BSON, que traz o valor recebido).
// Erros de verdade (bug, banco) continuam 500. Servidor Express real.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';
import mongoose from 'mongoose';
import { parseLocalDate, todayLocalDate } from '@blendi/shared';

mock.module('../config/env', { namedExports: { env: { NODE_ENV: 'production' } } });

const SECRET_VALUE = 'pessoa@exemplo.com';

let server: Server;
let baseUrl: string;
let lines: string[] = [];
let restoreConsole: () => void = () => undefined;

const throwers: Record<string, () => unknown> = {
  // InvalidTimeZoneError do shared: tem code 'timezone/invalid' mas não statusCode → saía 500.
  'shared-timezone': () => todayLocalDate(`Fuso/${SECRET_VALUE}`, new Date()),
  // RangeError do Intl.
  'intl-timezone': () => new Intl.DateTimeFormat('en-US', { timeZone: 'Nao/Existe' }),
  'local-date': () => parseLocalDate(`2026-02-30${SECRET_VALUE}`),
  'cast-error': () => {
    throw new mongoose.Error.CastError('ObjectId', SECRET_VALUE, '_id');
  },
  'validation-error': () => {
    const Model = mongoose.models.CpN23Probe ?? mongoose.model('CpN23Probe', new mongoose.Schema({ amountMl: { type: Number, min: 1 } }));
    const error = new Model({ amountMl: -5 }).validateSync();
    throw error;
  },
  'bson-error': () => new mongoose.Types.ObjectId(SECRET_VALUE),
  'generic-range-error': () => {
    throw new RangeError('bug: índice fora do array');
  },
  'deliberate-409': () => {
    throw Object.assign(new Error('Conflito.'), { statusCode: 409, code: 'foodLog/client-request-id-conflict' });
  },
};

before(async () => {
  const { errorHandler } = await import('./errorHandler.js');
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ format: 'json', minLevel: 'debug' });
  const app = express();
  for (const [path, thrower] of Object.entries(throwers)) {
    app.get(`/${path}`, () => {
      thrower();
      throw new Error(`o caso ${path} não lançou`);
    });
  }
  app.use(errorHandler);
  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  restoreConsole();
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

async function call(path: string) {
  const res = await fetch(`${baseUrl}/${path}`);
  return { status: res.status, body: (await res.json()) as { code?: string; message?: string } };
}

describe('CP-N2.3 — entrada inválida → 400 com código existente', () => {
  for (const [path, code] of [
    ['shared-timezone', 'timezone/invalid'],
    ['intl-timezone', 'timezone/invalid'],
    ['local-date', 'validation/invalid-input'],
    ['cast-error', 'validation/invalid-input'],
    ['validation-error', 'validation/invalid-input'],
    ['bson-error', 'validation/invalid-input'],
  ] as const) {
    it(`${path} → 400 ${code}, sem o valor recebido na resposta nem no log`, async () => {
      const { status, body } = await call(path);
      assert.equal(status, 400);
      assert.equal(body.code, code);
      assert.equal(JSON.stringify(body).includes(SECRET_VALUE), false);
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(lines.join('\n').includes(SECRET_VALUE), false);
      // Fica um aviso (nome do erro), não um 'unhandled error'.
      assert.ok(lines.some(line => line.includes('client input error')));
      assert.equal(lines.some(line => line.includes('unhandled error')), false);
    });
  }
});

describe('CP-N2.3 — o resto não muda', () => {
  it('RangeError qualquer (bug) continua 500 unexpected-error', async () => {
    const { status, body } = await call('generic-range-error');
    assert.equal(status, 500);
    assert.equal(body.code, 'unexpected-error');
  });

  it('erro nosso com status (ex.: 409 do clientRequestId cruzado) sai como está', async () => {
    const { status, body } = await call('deliberate-409');
    assert.equal(status, 409);
    assert.equal(body.code, 'foodLog/client-request-id-conflict');
  });
});
