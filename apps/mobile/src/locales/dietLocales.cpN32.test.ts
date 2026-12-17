// CP-N3.2 — Textos da dieta nos dois idiomas: mesmas chaves (inclusive os
// plurais _one/_other das unidades), nenhum texto vazio, os mesmos
// {{placeholders}} e os códigos de erro da API (userfood_*, savedmeal_*,
// dietplan_*) e de item sem conta (diet.unresolved.*) cobertos.
import { createInstance } from 'i18next';
import { DIET_ITEM_PROBLEM_CODES, FOOD_UNITS } from '@blendi/shared';

import en from './en.json';
import ptBR from './pt-BR.json';

type Json = { [key: string]: Json | string };

const NAMESPACES = ['diet', 'userFoods', 'savedMeals', 'foodPicker', 'dietLists'] as const;
const ERROR_PREFIXES = ['userfood_', 'savedmeal_', 'dietplan_'];

function leaves(node: Json | string, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof node === 'string') {
    out.set(prefix, node);
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    for (const [path, text] of leaves(value, prefix ? `${prefix}.${key}` : key)) out.set(path, text);
  }
  return out;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]).sort();
}

const enRoot = en as unknown as Json;
const ptRoot = ptBR as unknown as Json;

describe('CP-N3.2 — textos da dieta (en e pt-BR)', () => {
  it.each(NAMESPACES)('%s: mesmas chaves, sem texto vazio, mesmos placeholders', namespace => {
    const enLeaves = leaves(enRoot[namespace], namespace);
    const ptLeaves = leaves(ptRoot[namespace], namespace);
    expect([...ptLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
    for (const [path, text] of enLeaves) {
      const pt = ptLeaves.get(path) ?? '';
      expect({ path, empty: text.trim() === '' || pt.trim() === '' }).toEqual({ path, empty: false });
      expect({ path, vars: placeholders(pt) }).toEqual({ path, vars: placeholders(text) });
    }
  });

  it('cada FOOD_UNIT tem singular e plural nos dois idiomas', () => {
    for (const root of [enRoot, ptRoot]) {
      const units = (root.diet as Json).units as Json;
      for (const unit of FOOD_UNITS) {
        expect(typeof units[`${unit}_one`]).toBe('string');
        expect(typeof units[`${unit}_other`]).toBe('string');
      }
    }
  });

  it('cada motivo de item sem conta tem texto', () => {
    for (const root of [enRoot, ptRoot]) {
      const unresolved = (root.diet as Json).unresolved as Json;
      for (const code of DIET_ITEM_PROBLEM_CODES) expect(typeof unresolved[code]).toBe('string');
    }
  });

  it('erros da API da dieta e name_not_searchable existem nos dois idiomas', () => {
    const enErrors = Object.keys(enRoot.errors as Json).filter(key => ERROR_PREFIXES.some(prefix => key.startsWith(prefix)));
    const ptErrors = Object.keys(ptRoot.errors as Json).filter(key => ERROR_PREFIXES.some(prefix => key.startsWith(prefix)));
    expect(enErrors.length).toBeGreaterThan(0);
    expect(ptErrors.sort()).toEqual(enErrors.sort());
    for (const root of [enRoot, ptRoot]) {
      expect(typeof ((root.errors as Json).validation as Json).name_not_searchable).toBe('string');
    }
  });
});

describe('CP-N3.2 (correções) — textos montados pelo i18n', () => {
  async function translator(lng: 'en' | 'pt-BR') {
    const i18n = createInstance();
    await i18n.init({
      lng,
      resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } },
      interpolation: { escapeValue: false },
    });
    return i18n.t.bind(i18n) as (key: string, options?: Record<string, unknown>) => string;
  }

  it('totais lidos pelo leitor de tela têm plural por nutriente ("1 grama", "2 gramas")', async () => {
    const pt = await translator('pt-BR');
    expect(pt('diet.totals.a11yProtein', { count: 1, value: '1' })).toBe('1 grama de proteína');
    expect(pt('diet.totals.a11yProtein', { count: 2, value: '2' })).toBe('2 gramas de proteína');
    expect(pt('diet.totals.a11yKcal', { count: 1, value: '1' })).toBe('1 quilocaloria');
    const english = await translator('en');
    expect(english('diet.totals.a11yFat', { count: 1, value: '1' })).toBe('1 gram of fat');
    expect(english('diet.totals.a11yFat', { count: 2.5, value: '2.5' })).toBe('2.5 grams of fat');
    expect(english('diet.totals.a11yKcal', { count: 1, value: '1' })).toBe('1 kilocalorie');
  });

  it('separador, pontuação e ordem ficam no texto traduzido', async () => {
    const pt = await translator('pt-BR');
    expect(pt('userFoods.rowMeta', { brand: 'Tio João', perBase: 'por 100 g' })).toBe('Tio João · por 100 g');
    expect(pt('diet.a11y.labelWithUnit', { label: 'Proteína', unit: 'g' })).toBe('Proteína (g)');
    expect(pt('diet.common.markOptionPro', { label: pt('diet.optionLetters.b') })).toBe('Marcar a opção B é Pro');
    expect(pt('diet.plan.menuTargets')).toBe(pt('diet.plan.targetsTitle'));
    const english = await translator('en');
    expect(english('diet.plan.menuTargets')).toBe(english('diet.plan.targetsTitle'));
    expect(english('diet.common.saveUnconfirmed')).toBe("We couldn't confirm the save. Try again.");
    expect(pt('diet.common.saveUnconfirmed')).toBe('Não deu para confirmar o salvamento. Tente de novo.');
  });

  it('a chave comingSoon (placeholder removido) não existe mais', () => {
    expect(leaves(enRoot.diet, 'diet').has('diet.common.comingSoon')).toBe(false);
    expect(leaves(ptRoot.diet, 'diet').has('diet.common.comingSoon')).toBe(false);
  });
});
