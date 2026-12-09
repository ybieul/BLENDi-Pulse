import { isProductionAppEnv, isProductionBuild } from './appEnv';

describe('CP-N1.6 — isProductionBuild', () => {
  it('development e preview não são produção', () => {
    expect(isProductionAppEnv('development')).toBe(false);
    expect(isProductionAppEnv('preview')).toBe(false);
    expect(isProductionAppEnv(' preview ')).toBe(false);
  });

  it('production, ausente, vazio ou desconhecido contam como produção', () => {
    expect(isProductionAppEnv('production')).toBe(true);
    expect(isProductionAppEnv(undefined)).toBe(true);
    expect(isProductionAppEnv('')).toBe(true);
    expect(isProductionAppEnv('staging')).toBe(true);
    expect(isProductionAppEnv('Preview')).toBe(true);
  });
});

describe('CP-N1.6 — isProductionBuild lê EXPO_PUBLIC_APP_ENV', () => {
  const original = process.env.EXPO_PUBLIC_APP_ENV as string | undefined;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = original;
  });

  it('sem a variável conta como produção; preview não', () => {
    delete process.env.EXPO_PUBLIC_APP_ENV;
    expect(isProductionBuild()).toBe(true);
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    expect(isProductionBuild()).toBe(true);
    process.env.EXPO_PUBLIC_APP_ENV = 'preview';
    expect(isProductionBuild()).toBe(false);
  });
});
