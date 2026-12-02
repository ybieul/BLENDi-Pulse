// CP-D1 — Tema claro branco, sem bege/manila; tema escuro intocado.
// Guarda: (1) os 3 hex do bege antigo não voltam em nenhum código-fonte do
// repo; (2) as superfícies claras são cinzas neutros (sem tom quente);
// (3) texto claro passa WCAG AA sobre as 3 superfícies; (4) os degraus de
// contraste fundo→card→sheet repetem os do bege; (5) o escuro não mudou.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import { colors, darkColors, lightColors } from './tokens';

const REPO = join(__dirname, '..', '..', '..');
const OLD_BEIGE = ['#f5ede4', '#efe4d8', '#e8dbc9'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|js|json)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('CP-D1 — paleta clara branca', () => {
  it('fundo branco puro e superfícies #f5f5f7 / #ececef', () => {
    assert.equal(lightColors.background.primary, '#ffffff');
    assert.equal(lightColors.background.secondary, '#f5f5f7');
    assert.equal(lightColors.background.tertiary, '#ececef');
    assert.equal(lightColors.background.primaryTransparent, 'rgba(255,255,255,0)');
  });

  it('nenhum dos 3 hex do bege antigo existe no tema claro nem no export estático', () => {
    const serialized = JSON.stringify([lightColors, colors]).toLowerCase();
    for (const hex of OLD_BEIGE) assert.ok(!serialized.includes(hex), `${hex} voltou nos tokens`);
  });

  it('nenhum código-fonte de apps/ e packages/ declara os hex do bege antigo', () => {
    const files = ['apps', 'packages'].flatMap(dir => sourceFiles(join(REPO, dir)));
    const offenders = files.filter(file => {
      const text = readFileSync(file, 'utf8').toLowerCase();
      return OLD_BEIGE.some(hex => text.includes(hex));
    });
    assert.deepEqual(offenders.map(file => relative(REPO, file)), []);
  });

  it('superfícies claras são cinzas neutros: sem tom quente (azul ≥ vermelho e verde)', () => {
    for (const surface of ['secondary', 'tertiary'] as const) {
      const [r, g, b] = rgb(lightColors.background[surface]);
      assert.ok(b >= r && b >= g, `${surface} puxa pro quente`);
      assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 4, `${surface} não é neutro`);
    }
  });

  it('degraus fundo→card→sheet iguais aos do bege (±0.02)', () => {
    const bg = lightColors.background;
    assert.ok(Math.abs(contrast(bg.primary, bg.secondary) - contrast('#f5ede4', '#efe4d8')) <= 0.02);
    assert.ok(Math.abs(contrast(bg.primary, bg.tertiary) - contrast('#f5ede4', '#e8dbc9')) <= 0.02);
    assert.ok(contrast(bg.secondary, bg.tertiary) > 1.05, 'sheet precisa se destacar do card');
  });

  it('texto primary/secondary/tertiary passa WCAG AA (≥ 4.5) sobre as 3 superfícies', () => {
    const { text, background } = lightColors;
    for (const tone of ['primary', 'secondary', 'tertiary'] as const) {
      for (const surface of ['primary', 'secondary', 'tertiary'] as const) {
        const ratio = contrast(text[tone], background[surface]);
        assert.ok(ratio >= 4.5, `text.${tone} sobre background.${surface}: ${ratio.toFixed(2)}`);
      }
    }
  });
});

describe('CP-D1 — tema escuro sem mudança', () => {
  it('superfícies e textos escuros iguais aos de antes', () => {
    assert.deepEqual(darkColors.background, {
      primary: '#2b1429',
      secondary: '#3d1f3b',
      tertiary: '#4f2a4d',
      primaryTransparent: 'transparent',
    });
    assert.deepEqual(darkColors.text, {
      primary: '#ffffff',
      secondary: '#e2d5e1',
      tertiary: '#a888a5',
      inverse: '#ffffff',
    });
  });

  it('overlays continuam invertidos por tema', () => {
    assert.equal(darkColors.overlay.plum[8], lightColors.overlay.white[8]);
    assert.equal(darkColors.overlay.white[8], lightColors.overlay.plum[8]);
  });
});
