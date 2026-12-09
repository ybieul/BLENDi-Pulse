// CP-N1.6 — Em que build o app está rodando.
//
// EXPO_PUBLIC_APP_ENV vem do "env" de cada perfil do eas.json (development,
// preview, production) e é embutida no bundle na hora do build. Leitura com
// `process.env.EXPO_PUBLIC_APP_ENV` escrito por extenso: é o que o babel do
// Expo troca pelo valor.
//
// Regra de segurança: só 'development' e 'preview' contam como "não é
// produção". Valor ausente, vazio ou desconhecido conta como produção, para
// que nada de diagnóstico (ex.: o botão de erro de teste) apareça por engano
// para o usuário. Por isso, no `expo start` local, sem a variável no .env,
// o app também se comporta como produção.

const NON_PRODUCTION_APP_ENVS = ['development', 'preview'] as const;

/** Regra pura: só 'development' e 'preview' não são produção. */
export function isProductionAppEnv(appEnv: unknown): boolean {
  const value = typeof appEnv === 'string' ? appEnv.trim() : '';
  return !(NON_PRODUCTION_APP_ENVS as readonly string[]).includes(value);
}

/** O build atual é de produção (ou não diz o que é)? */
export function isProductionBuild(): boolean {
  // process.env é tipado como any neste projeto; unknown evita propagar o any.
  const appEnv: unknown = process.env.EXPO_PUBLIC_APP_ENV;
  return isProductionAppEnv(appEnv);
}
