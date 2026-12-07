// CP-N0.4 — Pro decidido num ponto só: getEntitlement, requirePro e o guarda
// que impede ler `.isPro` direto fora daqui.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { before, beforeEach, describe, it, mock } from 'node:test';
import type { NextFunction, Request, Response } from 'express';

import { ENTITLEMENT_PROJECTION, PRO_REQUIRED_CODE, getEntitlement } from './entitlement.utils';

let storedUser: Record<string, unknown> | null = null;
const selects: unknown[] = [];

mock.module('../models/User', {
  namedExports: {
    UserModel: {
      findById: () => {
        const query = {
          select: (projection: unknown) => {
            selects.push(projection);
            return query;
          },
          lean: () => query,
          exec: async () => storedUser,
        };
        return query;
      },
    },
  },
});

let requirePro: (typeof import('../middlewares/requirePro.js'))['requirePro'];

before(async () => {
  ({ requirePro } = await import('../middlewares/requirePro.js'));
});

beforeEach(() => {
  storedUser = null;
  selects.length = 0;
});

async function callRequirePro(sub: string | undefined) {
  const result: { statusCode?: number; body?: Record<string, unknown>; nextCalled: boolean; nextError?: unknown } = {
    nextCalled: false,
  };
  const res = {
    locals: {},
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return this;
    },
  } as unknown as Response;
  const next = ((error?: unknown) => {
    result.nextCalled = true;
    result.nextError = error;
  }) as NextFunction;
  await requirePro({ user: sub ? { sub } : undefined } as unknown as Request, res, next);
  return result;
}

describe('CP-N0.4 — getEntitlement', () => {
  it('Pro só com isPro === true; ausente, null ou conta inexistente = grátis', () => {
    assert.deepEqual(getEntitlement({ isPro: true }), { isPro: true });
    assert.deepEqual(getEntitlement({ isPro: false }), { isPro: false });
    assert.deepEqual(getEntitlement({}), { isPro: false });
    assert.deepEqual(getEntitlement({ isPro: null }), { isPro: false });
    assert.deepEqual(getEntitlement(null), { isPro: false });
    assert.deepEqual(getEntitlement(undefined), { isPro: false });
  });
});

describe('CP-N0.4 — requirePro (só para rotas novas)', () => {
  it('Pro: segue (next sem erro) e lê o plano do banco com a projeção única', async () => {
    storedUser = { isPro: true };
    const result = await callRequirePro('64b7f0c2a1b2c3d4e5f60718');
    assert.equal(result.nextCalled, true);
    assert.equal(result.nextError, undefined);
    assert.deepEqual(selects, [ENTITLEMENT_PROJECTION]);
  });

  it(`grátis: 403 ${PRO_REQUIRED_CODE}`, async () => {
    storedUser = { isPro: false };
    const result = await callRequirePro('64b7f0c2a1b2c3d4e5f60718');
    assert.equal(result.statusCode, 403);
    assert.equal(result.body?.code, 'plan/pro-required');
    assert.equal(result.nextCalled, false);
  });

  it('sem login: 401; conta inexistente: 404', async () => {
    assert.equal((await callRequirePro(undefined)).statusCode, 401);
    assert.equal((await callRequirePro('64b7f0c2a1b2c3d4e5f60718')).statusCode, 404);
  });

  it('não está aplicado em nenhuma rota existente', () => {
    const routesDir = join(__dirname, '..', 'routes');
    for (const file of readdirSync(routesDir)) {
      assert.doesNotMatch(readFileSync(join(routesDir, file), 'utf8'), /requirePro/, file);
    }
  });
});

// ─── Guarda: ninguém lê `.isPro` direto ──────────────────────────────────────

const SRC = join(__dirname, '..');
// Arquivos que podem citar o campo: a fonte única e o modelo. O webhook e a
// compra ESCREVEM isPro (`isPro: true/false` no $set), o que não é leitura.
const ALLOWED = new Set(['utils/entitlement.utils.ts', 'models/User.ts']);

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listSourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('CP-N0.4 — guarda: Pro só por getEntitlement', () => {
  it('fora de entitlement.utils e do modelo, nenhum arquivo lê `.isPro`', () => {
    const offenders: string[] = [];
    for (const path of listSourceFiles(SRC)) {
      const file = relative(SRC, path);
      if (ALLOWED.has(file)) continue;
      const code = readFileSync(path, 'utf8')
        .replace(/\/\/.*$/gm, '')
        .replace(/getEntitlement\([^()]*\)\.isPro\b/g, '');
      code.split('\n').forEach((line, index) => {
        if (/\.isPro\b/.test(line) || /\[['"]isPro['"]\]/.test(line)) offenders.push(`${file}:${index + 1}`);
      });
    }
    assert.deepEqual(offenders, [], `leia o plano com getEntitlement(user).isPro: ${offenders.join(', ')}`);
  });

  it('as consultas que buscam o plano usam ENTITLEMENT_PROJECTION, não { isPro: 1 }', () => {
    const offenders: string[] = [];
    for (const path of listSourceFiles(SRC)) {
      const file = relative(SRC, path);
      if (ALLOWED.has(file)) continue;
      if (/\bisPro:\s*1\b/.test(readFileSync(path, 'utf8'))) offenders.push(file);
    }
    assert.deepEqual(offenders, []);
  });
});
