// CP-N1.6 — Build de preview/production no EAS sem as credenciais do PostHog
// falha alto, em vez de sair sem source maps (decisão do Gabriel, 09/12).
//
// Roda dentro do app.config.ts. Só age no servidor do EAS (EAS_BUILD=true,
// variável que o EAS põe em todas as etapas do build e que não existe quando
// o app.config é lido na máquina local, no `expo start`, no `eas build` local
// nem no jest). Lá as variáveis do ambiente do EAS, inclusive as secretas, já
// estão definidas.
//
// Só testa PRESENÇA: nunca imprime, compara nem devolve o valor de nenhuma
// variável. A mensagem leva apenas os NOMES que faltam.

const REQUIRED_VARIABLES = ['HOG_PERSONAL_API_KEY', 'HOG_PROJECT_ID'];
const PROFILES_THAT_UPLOAD = ['preview', 'production'];

function isDefined(env, name) {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Nomes das variáveis que faltam para o envio dos source maps neste build.
 * Lista vazia quando o build não envia (fora do EAS ou perfil sem envio).
 */
function missingPostHogSourceMapVariables(env) {
  if (env.EAS_BUILD !== 'true') return [];
  if (!PROFILES_THAT_UPLOAD.includes(env.EAS_BUILD_PROFILE)) return [];
  return REQUIRED_VARIABLES.filter(name => !isDefined(env, name));
}

/** Lança com mensagem clara quando um build de preview/production no EAS não tem as credenciais. */
function assertPostHogSourceMapVariables(env = process.env) {
  const missing = missingPostHogSourceMapVariables(env);
  if (missing.length === 0) return;
  throw new Error(
    `PostHog source maps: faltam ${missing.join('/')} no ambiente "${env.EAS_BUILD_PROFILE}" do EAS. ` +
      'Crie as variáveis no expo.dev (Project → Environment variables) ou com `eas env:create` ' +
      'e rode o build de novo. Passo a passo: docs/fixes/cp-n1-6-source-maps-posthog.md.'
  );
}

module.exports = {
  PROFILES_THAT_UPLOAD,
  REQUIRED_VARIABLES,
  assertPostHogSourceMapVariables,
  missingPostHogSourceMapVariables,
};
