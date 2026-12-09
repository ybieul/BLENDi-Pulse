// CP-N1.6 — Metro com o plugin do PostHog para source maps.
//
// getPostHogExpoConfig devolve a configuração padrão do Expo (getDefaultConfig
// de expo/metro-config, com o mesmo tratamento de monorepo pnpm) e só
// acrescenta um plugin de serialização que injeta um debug ID no bundle e no
// .map. É esse ID que liga um erro do app ao mapa enviado ao PostHog no build
// do EAS (ver docs/fixes/cp-n1-6-source-maps-posthog.md).
//
// Não envia nada: o envio acontece só no build nativo (Xcode/Gradle), pelo
// plugin "posthog-react-native/expo" do app.json.
const { getPostHogExpoConfig } = require('posthog-react-native/metro');

module.exports = getPostHogExpoConfig(__dirname);
