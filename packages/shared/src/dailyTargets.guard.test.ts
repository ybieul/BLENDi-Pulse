// CP-N1.3 — Guarda da função única de metas: falha se alguém voltar a
// inventar o carbo (o antigo `?? 200` ou o default 200 do schema do User) ou
// a escrever a meta de água 2500 fora do shared, na API ou no app.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

const REPO = join(__dirname, '..', '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Código sem os comentários (um comentário pode citar o número antigo). */
function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const files = ['apps/api/src', 'apps/api/scripts', 'apps/mobile/src'].flatMap(dir =>
  sourceFiles(join(REPO, dir)).map(path => ({
    path: relative(REPO, path),
    code: withoutComments(readFileSync(path, 'utf8')),
  }))
);

const FORBIDDEN: Array<{ label: string; pattern: RegExp }> = [
  // Meta de carbo com número próprio. `?? 0` não entra: é o "ainda
  // carregando" dos anéis da Home (proteína e calorias usam o mesmo), não uma
  // meta inventada — o servidor sempre manda o valor (CP-N1.3).
  {
    label: 'meta de carbo com padrão numérico',
    pattern: /(dailyCarbTarget|carbsTarget|carbTarget|targets?\??\.carbs)\s*(\?\?|\|\|)\s*[1-9]/,
  },
  { label: 'default numérico do carbo no schema', pattern: /dailyCarbTarget:\s*\{[^}]*default:\s*\d/s },
  { label: 'default numérico da água no schema', pattern: /dailyHydrationTarget:\s*\{[^}]*default:\s*\d/s },
  { label: 'água com padrão 2500 (?? 2500)', pattern: /\?\?\s*2_?500\b/ },
  { label: 'constante de água com 2500', pattern: /(HYDRATION|Hydration|hydration|WATER|Water|water|goalMl)\w*\s*[:=]\s*2_?500\b/ },
];

describe('CP-N1.3 — guarda das metas (função única)', () => {
  it('o guarda enxerga a API, os scripts e o app', () => {
    assert.ok(files.some(file => file.path.startsWith('apps/api/src/controllers/')));
    assert.ok(files.some(file => file.path.startsWith('apps/api/scripts/')));
    assert.ok(files.some(file => file.path.startsWith('apps/mobile/src/screens/')));
  });

  it('o guarda pega os padrões de antes', () => {
    const before = [
      'dailyCarbTarget: user.dailyCarbTarget ?? 200,',
      "dailyCarbTarget: {\n  type: Number,\n  required: false,\n  default: 200,\n}",
      'dailyHydrationTarget: {\n  type: Number,\n  default: 2500,\n}',
      'const DEFAULT_HYDRATION_GOAL_ML = 2500;',
      'const DEFAULT_DAILY_HYDRATION_TARGET = 2500;',
      'hydrationSummaryData?.dailyHydrationTarget ?? 2500;',
    ];
    for (const code of before) {
      assert.ok(FORBIDDEN.some(({ pattern }) => pattern.test(code)), code);
    }
  });

  it('nenhum carbo inventado nem água 2500 fora do shared', () => {
    const hits = files.flatMap(({ path, code }) =>
      FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(({ label }) => `${path}: ${label}`)
    );
    assert.deepEqual(hits, []);
  });

  it('as respostas da API usam a função única', () => {
    const uses: Record<string, string[]> = {
      'apps/api/src/utils/userProfile.utils.ts': ['resolveDailyTargets'],
      'apps/api/src/controllers/auth.controller.ts': ['resolveDailyTargets', 'getAccountCreationMacroTargets'],
      'apps/api/src/controllers/purchase.controller.ts': ['resolveDailyTargets'],
      'apps/api/src/controllers/user.controller.ts': ['resolveDailyTargets'],
      'apps/api/src/controllers/pantryScanner.controller.ts': ['resolveDailyTargets'],
      'apps/api/src/controllers/apple.controller.ts': ['resolveDailyTargets', 'getAccountCreationMacroTargets'],
      'apps/api/src/controllers/google.controller.ts': ['getAccountCreationMacroTargets'],
      'apps/api/src/controllers/pulseAi.controller.ts': ['resolveDailyTargets'],
      'apps/api/src/services/dailyTarget.service.ts': ['resolveDailyTargets'],
      'apps/api/src/models/User.ts': ['DEFAULT_DAILY_HYDRATION_TARGET_ML'],
      'apps/api/src/jobs/notifications.jobs.ts': ['DEFAULT_DAILY_HYDRATION_TARGET_ML'],
      'apps/api/src/controllers/hydration.controller.ts': ['DEFAULT_DAILY_HYDRATION_TARGET_ML'],
    };
    for (const [path, names] of Object.entries(uses)) {
      const file = files.find(item => item.path === path);
      assert.ok(file, path);
      for (const name of names) {
        assert.match(file.code, new RegExp(`\\b${name}\\b`), `${path} não usa ${name}`);
      }
    }
  });
});
