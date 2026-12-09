import {
  assertPostHogSourceMapVariables,
  missingPostHogSourceMapVariables,
} from './posthogSourceMapsCheck';

// Valores falsos e reconhecíveis: o teste confere que nunca aparecem na mensagem.
const FAKE_KEY = 'phx_fake_key_never_printed';
const FAKE_PROJECT = '987654321';

describe('CP-N1.6 — checagem das credenciais de source maps do PostHog', () => {
  it.each(['preview', 'production'])('build EAS %s sem as duas variáveis falha com mensagem clara', profile => {
    const env = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: profile };
    expect(() => assertPostHogSourceMapVariables(env)).toThrow(
      `PostHog source maps: faltam HOG_PERSONAL_API_KEY/HOG_PROJECT_ID no ambiente "${profile}" do EAS.`
    );
  });

  it('aponta só a que falta e nunca mostra o valor da que existe', () => {
    const onlyKey = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', HOG_PERSONAL_API_KEY: FAKE_KEY };
    expect(missingPostHogSourceMapVariables(onlyKey)).toEqual(['HOG_PROJECT_ID']);
    expect(() => assertPostHogSourceMapVariables(onlyKey)).toThrow(/faltam HOG_PROJECT_ID no ambiente/);
    try {
      assertPostHogSourceMapVariables(onlyKey);
    } catch (error) {
      expect(String(error)).not.toContain(FAKE_KEY);
    }

    const onlyProject = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview', HOG_PROJECT_ID: FAKE_PROJECT };
    expect(missingPostHogSourceMapVariables(onlyProject)).toEqual(['HOG_PERSONAL_API_KEY']);
    try {
      assertPostHogSourceMapVariables(onlyProject);
    } catch (error) {
      expect(String(error)).not.toContain(FAKE_PROJECT);
    }
  });

  it('valor vazio ou só espaços conta como ausente', () => {
    const env = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', HOG_PERSONAL_API_KEY: '  ', HOG_PROJECT_ID: '' };
    expect(missingPostHogSourceMapVariables(env)).toEqual(['HOG_PERSONAL_API_KEY', 'HOG_PROJECT_ID']);
  });

  it('build EAS de preview/production com as duas variáveis passa', () => {
    const env = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', HOG_PERSONAL_API_KEY: FAKE_KEY, HOG_PROJECT_ID: FAKE_PROJECT };
    expect(() => assertPostHogSourceMapVariables(env)).not.toThrow();
  });

  it('não roda fora do servidor do EAS (máquina local, eas build local, jest)', () => {
    expect(() => assertPostHogSourceMapVariables({})).not.toThrow();
    expect(() => assertPostHogSourceMapVariables({ EAS_BUILD_PROFILE: 'production' })).not.toThrow();
    expect(() => assertPostHogSourceMapVariables({ EAS_BUILD: 'false', EAS_BUILD_PROFILE: 'preview' })).not.toThrow();
  });

  it('não roda no perfil development', () => {
    expect(() => assertPostHogSourceMapVariables({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' })).not.toThrow();
  });
});
