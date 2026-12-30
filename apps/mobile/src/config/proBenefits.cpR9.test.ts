// CP-R9 (decisão 3) — Uma lista só de vantagens do Pro: o paywall usa as 6 e
// o card do Perfil as primeiras, sem textos próprios. As chaves antigas do
// Perfil (me.upgrade.benefit1-3) não voltam.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import ptBR from '../locales/pt-BR.json';
import en from '../locales/en.json';
import { PRO_BENEFIT_KEYS, PROFILE_CARD_BENEFIT_COUNT, PROFILE_CARD_BENEFIT_KEYS } from './proBenefits';

const SRC = join(__dirname, '..');
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

function lookup(dict: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dict);
}

describe('CP-R9 — lista única de vantagens do Pro', () => {
  it('o Perfil mostra as primeiras da mesma lista do paywall', () => {
    expect(PRO_BENEFIT_KEYS).toHaveLength(6);
    expect(PROFILE_CARD_BENEFIT_KEYS).toEqual(PRO_BENEFIT_KEYS.slice(0, PROFILE_CARD_BENEFIT_COUNT));
  });

  it('cada vantagem tem texto nas duas línguas', () => {
    for (const key of PRO_BENEFIT_KEYS) {
      expect(typeof lookup(ptBR, key)).toBe('string');
      expect(typeof lookup(en, key)).toBe('string');
    }
  });

  it('paywall e Perfil leem a lista daqui, e as chaves antigas do Perfil sumiram', () => {
    expect(read('screens/UpgradeScreen.tsx')).toContain('PRO_BENEFIT_KEYS');
    expect(read('screens/MeScreen.tsx')).toContain('PROFILE_CARD_BENEFIT_KEYS');
    for (const n of [1, 2, 3]) {
      expect(lookup(ptBR, `me.upgrade.benefit${n}`)).toBeUndefined();
      expect(lookup(en, `me.upgrade.benefit${n}`)).toBeUndefined();
    }
  });
});
