// CP-R0 — Fonte única da lista de fontes do app.
//
// Lida por três consumidores, sempre deste arquivo:
//   1. app.config.ts → plugin do expo-font (embute as fontes no build nativo: no Android,
//      uma família por nome com os pesos; no iOS, os arquivos em UIAppFonts);
//   2. src/config/fontAssets.ts → mapa do useFonts (reserva para rodar sem build nativo e
//      para os estilos que usam o nome da chave, ex. 'DMSans_400Regular');
//   3. src/config/fonts.guard.test.ts → teste-guarda.
//
// JS puro (CommonJS, sem imports de Node) porque o loader do app.config.ts não transpila
// outros .ts e porque o Metro também empacota este arquivo. Tipos em fonts.d.ts.
//
// Cada face é um arquivo `${key}.ttf` na raiz do pacote @expo-google-fonts (convenção dos
// pacotes 0.2.x; o teste confere no disco). Só entram pesos com arquivo de verdade: o
// Android declara exatamente estas faces, sem apontar um peso para o arquivo de outro.

/** @type {import('./fonts').FontFamilyDefinition[]} */
const FONT_FAMILIES = [
  {
    family: 'Syne',
    package: '@expo-google-fonts/syne',
    faces: [
      { weight: 400, key: 'Syne_400Regular' },
      { weight: 500, key: 'Syne_500Medium' },
      { weight: 600, key: 'Syne_600SemiBold' },
      { weight: 700, key: 'Syne_700Bold' },
      { weight: 800, key: 'Syne_800ExtraBold' },
    ],
  },
  {
    family: 'DM Sans',
    package: '@expo-google-fonts/dm-sans',
    // O pacote 0.2.3 traz o DM Sans v1.200, que só tem 400, 500 e 700 (sem Light nem
    // SemiBold). O Light só existe na v4 (pacote 0.4.x), que muda o desenho: não usado.
    faces: [
      { weight: 400, key: 'DMSans_400Regular' },
      { weight: 500, key: 'DMSans_500Medium' },
      { weight: 700, key: 'DMSans_700Bold' },
    ],
  },
  {
    family: 'DM Mono',
    package: '@expo-google-fonts/dm-mono',
    // DM Mono só existe em 300, 400 e 500.
    faces: [
      { weight: 300, key: 'DMMono_300Light' },
      { weight: 400, key: 'DMMono_400Regular' },
      { weight: 500, key: 'DMMono_500Medium' },
    ],
  },
];

// Pesos pedidos sem arquivo que são aceitos de propósito, com o peso que o aparelho mostra.
// Não viram entrada no XML do Android: os dois sistemas escolhem sozinhos o peso mais
// próximo, e o teste confere que essa escolha é única (sem empate) e igual a `resolvesTo`
// (sem negrito falso no Android).
/** @type {import('./fonts').WeightFallback[]} */
const WEIGHT_FALLBACKS = [
  // fontWeights.light com fonts.body → Regular (decisão do Gabriel, 29/12).
  { family: 'DM Sans', requested: 300, resolvesTo: 400 },
];

/** Todas as faces, achatadas, com família, pacote e nome do arquivo. */
function listFontFaces() {
  return FONT_FAMILIES.flatMap((definition) =>
    definition.faces.map((face) => ({
      family: definition.family,
      package: definition.package,
      weight: face.weight,
      key: face.key,
      file: `${face.key}.ttf`,
    }))
  );
}

/**
 * Props do config plugin do expo-font. `resolvePackageDir` recebe o nome do pacote e
 * devolve a pasta dele no disco (no app.config.ts, via require.resolve).
 */
function buildExpoFontPluginProps(resolvePackageDir) {
  const pathOf = (face) => `${resolvePackageDir(face.package)}/${face.file}`;
  return {
    android: {
      fonts: FONT_FAMILIES.map((definition) => ({
        fontFamily: definition.family,
        fontDefinitions: listFontFaces()
          .filter((face) => face.family === definition.family)
          .map((face) => ({ path: pathOf(face), weight: face.weight, style: 'normal' })),
      })),
    },
    ios: {
      fonts: listFontFaces().map(pathOf),
    },
  };
}

module.exports = {
  FONT_FAMILIES,
  WEIGHT_FALLBACKS,
  listFontFaces,
  buildExpoFontPluginProps,
};
