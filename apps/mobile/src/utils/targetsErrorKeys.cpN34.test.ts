// CP-N3.4 — Os erros novos da API de metas/consentimento (TARGETS_ERROR_CODES)
// que chegam pelo caminho genérico (getApiErrorTranslationKey: PATCH
// /users/me no onboarding, no Perfil, no Corpo…) têm texto nos dois idiomas
// — antes o 400 targets/minor-deficit-blocked aparecia como a chave crua
// errors.targets_minor_deficit_blocked.
import { TARGETS_ERROR_CODES } from '@blendi/shared';

import en from '../locales/en.json';
import ptBR from '../locales/pt-BR.json';
import { getApiErrorTranslationKey } from './error.utils';

function lookup(root: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    root
  );
}

describe('CP-N3.4 — chaves dos erros de metas e consentimento', () => {
  it.each(Object.values(TARGETS_ERROR_CODES))('%s tem texto em en e pt-BR', code => {
    const key = getApiErrorTranslationKey(code);
    for (const locale of [en, ptBR]) {
      const text = lookup(locale, key);
      expect(typeof text).toBe('string');
      expect((text as string).trim().length).toBeGreaterThan(0);
    }
  });

  it('a explicação do onboarding (menor de 18) existe nos dois idiomas', () => {
    for (const locale of [en, ptBR]) {
      expect(lookup(locale, 'onboardingPlan.minorBlocked')).toEqual(expect.any(String));
      expect(lookup(locale, 'onboardingPlan.minorBlockedBack')).toEqual(expect.any(String));
    }
  });
});
