// CP-N0.4 — Pro decidido num ponto só: getEntitlement, requirePro e o guarda
// que impede ler `.isPro` direto fora daqui.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { before, beforeEach, describe, it, mock } from 'node:test';
import type { NextFunction, Request, Response } from 'express';

import {
  ENTITLEMENT_PROJECTION,
  FREE_PLAN_QUERY_FILTER,
  PRO_PLAN_QUERY_FILTER,
  PRO_REQUIRED_CODE,
  getEntitlement,
  type EntitlementSource,
} from './entitlement.utils';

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

// ─── CP-N0.4a: o plano como filtro de consulta ───────────────────────────────

/**
 * Casamento de igualdade do Mongo para um campo escalar: `{ campo: valor }`
 * casa só se o documento TEM o campo com esse valor. Campo ausente ou null
 * não casa com `false` nem com `true`.
 */
function mongoEqualityMatches(doc: Record<string, unknown>, filter: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(filter).every(([key, value]) => Object.prototype.hasOwnProperty.call(doc, key) && doc[key] === value);
}

const PLAN_DOCS: Array<[string, Record<string, unknown>]> = [
  ['isPro true', { isPro: true }],
  ['isPro false', { isPro: false }],
  ['sem o campo', {}],
  ['isPro null', { isPro: null }],
];

describe('CP-N0.4a — filtro de consulta do plano', () => {
  it('filtro final idêntico ao que estava escrito à mão', () => {
    assert.deepEqual({ ...FREE_PLAN_QUERY_FILTER }, { isPro: false });
    assert.deepEqual({ ...PRO_PLAN_QUERY_FILTER }, { isPro: true });
    assert.ok(Object.isFrozen(FREE_PLAN_QUERY_FILTER) && Object.isFrozen(PRO_PLAN_QUERY_FILTER));
  });

  it('seguro para espalhar: nenhum operador ($or, $and...) no topo do filtro', () => {
    for (const filter of [FREE_PLAN_QUERY_FILTER, PRO_PLAN_QUERY_FILTER]) {
      for (const key of Object.keys(filter)) assert.ok(!key.startsWith('$'), key);
    }
  });

  it('Pro: filtro ⇔ getEntitlement(doc).isPro === true, em todos os casos', () => {
    for (const [label, doc] of PLAN_DOCS) {
      assert.equal(mongoEqualityMatches(doc, PRO_PLAN_QUERY_FILTER), getEntitlement(doc as EntitlementSource).isPro, label);
    }
  });

  it('grátis: filtro ⇔ getEntitlement(doc).isPro === false quando o campo existe (true/false)', () => {
    for (const [label, doc] of PLAN_DOCS.slice(0, 2)) {
      assert.equal(mongoEqualityMatches(doc, FREE_PLAN_QUERY_FILTER), !getEntitlement(doc as EntitlementSource).isPro, label);
    }
  });

  it('divergência conhecida (mantida de propósito): conta sem o campo ou com null é grátis no código, mas NÃO casa com o filtro', () => {
    // Comportamento de antes do CP-N0.4a, preservado. O schema grava
    // isPro: false na criação; ver docs/fixes/cp-n0-4a-filtro-plano-eventos.md.
    for (const [label, doc] of PLAN_DOCS.slice(2)) {
      assert.equal(getEntitlement(doc as EntitlementSource).isPro, false, label);
      assert.equal(mongoEqualityMatches(doc, FREE_PLAN_QUERY_FILTER), false, label);
    }
  });
});

/**
 * Objeto que envolve a posição `index`: volta até a `{` que abre o objeto e
 * devolve o que vem antes dela (ex.: '$set: ').
 */
function enclosingObjectPrefix(code: string, index: number): string {
  let depth = 0;
  for (let i = index; i >= 0; i -= 1) {
    const char = code[i];
    if (char === '}') depth += 1;
    else if (char === '{') {
      if (depth === 0) return code.slice(Math.max(0, i - 40), i);
      depth -= 1;
    }
  }
  return '';
}

describe('CP-N0.4a — guarda: plano escrito à mão em consulta', () => {
  it('fora de entitlement.utils e do modelo, `isPro: false|true|{` só dentro de $set (escrita do webhook/compra)', () => {
    const offenders: string[] = [];
    let writes = 0;
    for (const path of listSourceFiles(SRC)) {
      const file = relative(SRC, path);
      if (ALLOWED.has(file)) continue;
      const code = readFileSync(path, 'utf8').replace(/\/\/.*$/gm, match => ' '.repeat(match.length));
      for (const match of code.matchAll(/['"]?isPro['"]?\s*:\s*(false|true|\{)/g)) {
        const index = match.index ?? 0;
        if (/\$set\s*:\s*$/.test(enclosingObjectPrefix(code, index - 1))) {
          writes += 1;
          continue;
        }
        offenders.push(`${file}:${code.slice(0, index).split('\n').length}`);
      }
    }
    assert.deepEqual(offenders, [], `use FREE_PLAN_QUERY_FILTER / PRO_PLAN_QUERY_FILTER: ${offenders.join(', ')}`);
    // As 3 escritas de hoje: webhook (ativa e expira) e verificação de compra.
    assert.equal(writes, 3);
  });

  it('o próprio guarda pega um filtro escrito à mão (inclusive variantes)', () => {
    for (const sample of [
      'Model.updateOne({ _id: id, isPro: false, n: 1 })',
      "Model.find({ 'isPro': true })",
      'Model.find({ isPro: { $ne: true } })',
    ]) {
      const match = /['"]?isPro['"]?\s*:\s*(false|true|\{)/.exec(sample);
      assert.ok(match, sample);
      assert.doesNotMatch(enclosingObjectPrefix(sample, (match?.index ?? 0) - 1), /\$set\s*:\s*$/, sample);
    }
    const write = 'Model.updateOne({ _id }, { $set: { isPro: false } })';
    const index = write.indexOf('isPro');
    assert.match(enclosingObjectPrefix(write, index - 1), /\$set\s*:\s*$/);
  });
});
