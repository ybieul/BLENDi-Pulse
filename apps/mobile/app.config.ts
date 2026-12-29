import * as path from 'node:path';

import type { ConfigContext, ExpoConfig } from 'expo/config';

// Le uma variavel de ambiente tratando ausente, vazia e so-espacos como "nao definida"
// (com `??` uma variavel definida como "" venceria o fallback e geraria valores invalidos).
const fromEnv = (name: string): string | undefined => {
  // process.env e tipado como any neste projeto; unknown + typeof evita propagar o any.
  const raw: unknown = process.env[name];
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value ? value : undefined;
};

// CP-N1.6: modulo JS puro (o loader do app.config nao transpila outros .ts). Tipos em
// plugins/posthogSourceMapsCheck.d.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { assertPostHogSourceMapVariables } = require('./plugins/posthogSourceMapsCheck') as typeof import('./plugins/posthogSourceMapsCheck');

// CP-R0: lista única das fontes (JS puro pelo mesmo motivo). Tipos em src/config/fonts.d.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildExpoFontPluginProps } = require('./src/config/fonts') as typeof import('./src/config/fonts');

// Pasta do pacote de fontes no disco. require.resolve segue os links do pnpm, então o
// caminho vale aqui e no servidor do EAS sem copiar os .ttf para o repo.
const resolveFontPackageDir = (pkg: string): string => path.dirname(require.resolve(`${pkg}/package.json`));

// O Expo injeta em `config` o conteudo de expo do app.json (config estatica), entao nao
// ha leitura manual do arquivo nem dependencia do diretorio de execucao (process.cwd()).
export default ({ config }: ConfigContext): ExpoConfig => {
  // CP-N1.6: build de preview/production no servidor do EAS sem HOG_PERSONAL_API_KEY /
  // HOG_PROJECT_ID para aqui, com mensagem que so cita os nomes. Fora do EAS nao faz nada.
  assertPostHogSourceMapVariables(process.env);

  // ExpoConfig.extra e { [k: string]: any }; tipamos so o trecho que usamos (extra.eas).
  const staticEas = (config.extra?.['eas'] ?? {}) as { projectId?: string };
  const expoProjectId = fromEnv('EXPO_PUBLIC_EXPO_PROJECT_ID') ?? staticEas.projectId;

  // google-services.json fica fora do git. Em builds EAS ele chega via a variavel de
  // ambiente de arquivo GOOGLE_SERVICES_JSON (o EAS injeta o caminho do arquivo);
  // em desenvolvimento local usa o arquivo em apps/mobile/ (fallback). O fallback aponta
  // para o arquivo mesmo se ele nao existir, para o build falhar alto em vez de sair sem FCM.
  const googleServicesFile = fromEnv('GOOGLE_SERVICES_JSON') ?? './google-services.json';

  return {
    // name e slug sempre vem do app.json; o cast so satisfaz o tipo Partial de `config`.
    ...(config as ExpoConfig),
    android: {
      ...config.android,
      googleServicesFile,
    },
    // CP-R0: fontes embutidas por família (Android: XML em res/font + ReactFontManager;
    // iOS: UIAppFonts). Assim fontFamily 'Syne' + fontWeight '800' acha o arquivo certo
    // nas duas plataformas. Os plugins do app.json continuam todos, na mesma ordem.
    plugins: [...(config.plugins ?? []), ['expo-font', buildExpoFontPluginProps(resolveFontPackageDir)]],
    extra: {
      ...config.extra,
      expoProjectId,
      revenueCatAppleApiKey: fromEnv('EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY'),
      revenueCatGoogleApiKey: fromEnv('EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY'),
      posthogApiKey: fromEnv('EXPO_PUBLIC_POSTHOG_API_KEY'),
      eas: {
        ...staticEas,
        projectId: expoProjectId,
      },
    },
  };
};
