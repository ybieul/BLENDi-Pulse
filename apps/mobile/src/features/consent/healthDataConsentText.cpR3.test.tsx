// CP-R3 (decisão 6) — O texto legal do consentimento de dados de saúde é
// travado pela versão. Se qualquer palavra mudar (pt-BR ou en) sem subir
// HEALTH_DATA_CONSENT_VERSION no shared, este teste falha. Mudou de propósito?
//   1. suba HEALTH_DATA_CONSENT_VERSION (packages/shared/src/targets/targetConstants.ts);
//   2. acrescente o hash novo em PINNED_TEXT_HASHES com a versão nova (o antigo fica).
// Também confere que a tela só mostra chaves que entram no hash (texto novo
// fora da lista não passa despercebido).
import { createHash } from 'node:crypto';
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { HEALTH_DATA_CONSENT_VERSION } from '@blendi/shared';

import en from '../../locales/en.json';
import ptBR from '../../locales/pt-BR.json';

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { HealthDataConsentContent } from './HealthDataConsentContent';

/** Chaves do texto legal (o que a pessoa lê e as duas respostas). */
const LEGAL_KEYS = [
  'title',
  'intro',
  'usage',
  'declineTitle',
  'declineNoBody',
  'declineNoTargets',
  'declineNoModes',
  'declineDiaryKeeps',
  'version',
  'accept',
  'decline',
] as const;

/** Hash do texto por versão. Nunca apague uma entrada: só acrescente. */
const PINNED_TEXT_HASHES: Record<number, string> = {
  1: 'ce07b9ea8ba3e38cc1e1b774d7b61f8aa4d70904eb4f4f3845ef2a777f3f478c',
};

type ConsentTexts = Record<(typeof LEGAL_KEYS)[number], string>;

function textHash(): string {
  const locales = [
    ['pt-BR', ptBR.consent.healthData as ConsentTexts],
    ['en', en.consent.healthData as ConsentTexts],
  ] as const;
  const parts = locales.flatMap(([locale, texts]) =>
    LEGAL_KEYS.map((key) => `${locale}|consent.healthData.${key}|${texts[key]}`),
  );
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

describe('CP-R3 — texto do consentimento travado pela versão', () => {
  it('o texto atual é o da versão em vigor (mudou o texto → suba a versão)', () => {
    const pinned = PINNED_TEXT_HASHES[HEALTH_DATA_CONSENT_VERSION];
    expect(pinned).toBeDefined();
    expect(textHash()).toBe(pinned);
  });

  it('as duas línguas têm todas as chaves do texto legal, sem vazio', () => {
    for (const texts of [ptBR.consent.healthData as ConsentTexts, en.consent.healthData as ConsentTexts]) {
      for (const key of LEGAL_KEYS) {
        expect(typeof texts[key]).toBe('string');
        expect(texts[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('a tela mostra só chaves que entram no hash (e todas as do texto lido)', () => {
    const utils = render(<HealthDataConsentContent />);
    // Só textos com conteúdo (os ícones viram um Text vazio no teste).
    const shown = utils
      .UNSAFE_getAllByType(Text)
      .map((node) => node.props.children as unknown)
      .filter((children): children is string => typeof children === 'string');
    const allowed = new Set(LEGAL_KEYS.map((key) => `consent.healthData.${key}`));
    for (const text of shown) expect(allowed.has(text)).toBe(true);
    for (const key of LEGAL_KEYS.filter((key) => key !== 'accept' && key !== 'decline')) {
      expect(shown).toContain(`consent.healthData.${key}`);
    }
  });
});
