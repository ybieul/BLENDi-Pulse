// CP-N3.5 (Tarefa 7) — i18n completo em en e pt-BR.
// 1) Paridade global: toda chave existe nas duas línguas (não havia teste).
// 2) Textos novos do N3.5 (info, tutorials, diet.preview, timeWheel) seguem as
//    regras do roteiro do tutorial: sem travessão, sem "!", e o que fala de
//    números de nutrição diz que são estimativas.
jest.mock('../hooks/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

import en from './en.json';
import ptBR from './pt-BR.json';
import { INFO_TOPICS } from '../components/ui/infoTopics';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const locales = { en: flatten(en), 'pt-BR': flatten(ptBR) };
const N35_NAMESPACES = ['info.', 'tutorials.', 'diet.preview.', 'timeWheel.'];
const isN35 = (key: string) => N35_NAMESPACES.some(prefix => key.startsWith(prefix)) || key === 'tutorial.replayRow';
const NUTRITION_INFO = ['declaredTargets', 'mealMode', 'targetsBasis'] as const;

describe('locales — CP-N3.5', () => {
  it('en e pt-BR têm exatamente as mesmas chaves', () => {
    const enKeys = [...locales.en.keys()];
    const ptKeys = [...locales['pt-BR'].keys()];
    expect(enKeys.filter(key => !locales['pt-BR'].has(key))).toEqual([]);
    expect(ptKeys.filter(key => !locales.en.has(key))).toEqual([]);
  });

  it.each(Object.entries(locales))('%s: textos do N3.5 sem travessão nem "!", e nada vazio', (_, map) => {
    const keys = [...map.keys()].filter(isN35);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const text = map.get(key) ?? '';
      expect({ key, ok: text.trim().length > 0 && !/[–—!]/.test(text) }).toEqual({ key, ok: true });
    }
  });

  it.each(Object.entries(locales))('%s: todo tema do ⓘ tem topic, title e body', (_, map) => {
    for (const keys of Object.values(INFO_TOPICS)) {
      for (const key of [keys.topic, keys.title, keys.body]) expect({ key, has: map.has(key) }).toEqual({ key, has: true });
    }
    expect(map.has('info.a11yLabel')).toBe(true);
    expect(map.get('info.a11yLabel')).toContain('{{topic}}');
    expect(map.has('info.close')).toBe(true);
  });

  it('ⓘ que falam de números de nutrição dizem que são estimativas', () => {
    for (const name of NUTRITION_INFO) {
      expect(locales.en.get(`info.${name}.body`)).toMatch(/estimate/i);
      expect(locales['pt-BR'].get(`info.${name}.body`)).toMatch(/estimativa/i);
    }
  });
});
