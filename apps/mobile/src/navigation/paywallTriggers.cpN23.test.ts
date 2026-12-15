// CP-N2.3 (achado #17) — Toda entrada do Upgrade diz o que abriu o paywall
// (paywall_viewed { trigger }), com um valor do catálogo (PAYWALL_TRIGGERS).
// O tipo da rota já obriga o parâmetro (navigation/types.ts); este teste
// confere cada chamada no código e o valor de cada uma.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

import { PAYWALL_TRIGGERS } from '@blendi/shared';

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

interface UpgradeCall {
  file: string;
  snippet: string;
}

function upgradeCalls(): UpgradeCall[] {
  const calls: UpgradeCall[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/navigate\(\s*['"]Upgrade['"]/g)) {
      calls.push({ file: relative(SRC, file), snippet: text.slice(match.index, match.index + 120) });
    }
    for (const match of text.matchAll(/openPaywall\(\s*[^,()]+,\s*/g)) {
      calls.push({ file: relative(SRC, file), snippet: text.slice(match.index, match.index + 120) });
    }
  }
  return calls;
}

describe('CP-N2.3 — gatilho do paywall em toda entrada do Upgrade', () => {
  const calls = upgradeCalls();

  it('as entradas conhecidas existem (o teste não está olhando para o nada)', () => {
    const files = new Set(calls.map(call => call.file));
    for (const expected of [
      'screens/MeScreen.tsx',
      'screens/WeeklyReportScreen.tsx',
      'screens/ShoppingListsScreen.tsx',
      'screens/PulseAIScreen.tsx',
      'screens/PantryScannerScreen.tsx',
      'screens/HomeScreen.tsx',
      'components/pulseAi/ChatInput.tsx',
      'screens/DiaryScreen.tsx',
    ]) {
      expect(files).toContain(expected);
    }
  });

  it('nenhum navigate("Upgrade") sem { trigger }', () => {
    const missing = calls
      .filter(call => call.snippet.startsWith('navigate'))
      .filter(call => !/^navigate\(\s*['"]Upgrade['"]\s*,\s*\{\s*trigger\b/.test(call.snippet))
      .map(call => `${call.file}: ${call.snippet.split('\n')[0]}`);
    expect(missing).toEqual([]);
  });

  it('todo gatilho escrito no código está no catálogo', () => {
    const allowed = new Set<string>(PAYWALL_TRIGGERS);
    const literals = calls.flatMap(call => {
      const direct = /trigger:\s*['"]([a-z_]+)['"]/.exec(call.snippet)?.[1];
      const helper = /^openPaywall\(\s*[^,()]+,\s*['"]([a-z_]+)['"]/.exec(call.snippet)?.[1];
      return [direct, helper].filter((value): value is string => Boolean(value)).map(value => ({ file: call.file, value }));
    });
    expect(literals.length).toBeGreaterThan(0);
    expect(literals.filter(({ value }) => !allowed.has(value))).toEqual([]);
  });
});
