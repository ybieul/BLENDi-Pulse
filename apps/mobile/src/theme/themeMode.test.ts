// CP-D1 — resolução do tema efetivo: Claro/Escuro ignoram o aparelho;
// Automático segue o aparelho; sem informação do aparelho, claro.
import { isThemeMode, normalizeColorScheme, resolveTheme, THEME_MODES } from './themeMode';

describe('CP-D1 — resolveTheme', () => {
  it.each([
    ['system', 'light', 'light'],
    ['system', 'dark', 'dark'],
    ['system', null, 'light'],
    ['system', undefined, 'light'],
    ['light', 'dark', 'light'],
    ['light', 'light', 'light'],
    ['dark', 'light', 'dark'],
    ['dark', 'dark', 'dark'],
    // valor corrompido de preferência é tratado como Automático
    ['sepia', 'dark', 'dark'],
    [undefined, 'light', 'light'],
  ] as const)('mode=%s + aparelho=%s → %s', (mode, system, expected) => {
    expect(resolveTheme(mode, system)).toBe(expected);
  });

  it('normalizeColorScheme: só "dark" é escuro', () => {
    expect(normalizeColorScheme('dark')).toBe('dark');
    expect(normalizeColorScheme('light')).toBe('light');
    expect(normalizeColorScheme(null)).toBe('light');
    expect(normalizeColorScheme('unspecified')).toBe('light');
  });

  it('isThemeMode e a ordem das opções (Automático primeiro)', () => {
    expect(THEME_MODES).toEqual(['system', 'light', 'dark']);
    expect(THEME_MODES.every(isThemeMode)).toBe(true);
    expect(isThemeMode('auto')).toBe(false);
    expect(isThemeMode(null)).toBe(false);
  });
});

// Guarda contra regressão: ler `mode` cru do store e comparar com 'dark'
// erra no Automático. Só estes arquivos podem ler a preferência crua.
describe('CP-D1 — ninguém lê o modo cru do tema fora dos pontos permitidos', () => {
  it('useThemeStore(... .mode) só em useResolvedTheme, useThemeSync e MeScreen', () => {
    /* eslint-disable @typescript-eslint/no-require-imports -- fs/path só no teste */
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const root = path.join(__dirname, '..', '..');
    const allowed = new Set([
      'src/hooks/useResolvedTheme.ts',
      'src/hooks/useThemeSync.ts',
      'src/screens/MeScreen.tsx',
    ]);
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) return walk(full);
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
      });
    const offenders = [...walk(path.join(root, 'src')), path.join(root, 'App.tsx')]
      .filter((file) => /useThemeStore\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.mode\s*\)/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file).split(path.sep).join('/'))
      .filter((file) => !allowed.has(file));
    expect(offenders).toEqual([]);
  });
});
