// Tipos de fonts.js (JS puro para o app.config.ts carregar sem transpilar).

export type FontPackage = '@expo-google-fonts/syne' | '@expo-google-fonts/dm-sans' | '@expo-google-fonts/dm-mono';

export interface FontFace {
  weight: number;
  /** Nome da exportação no pacote e do arquivo (`${key}.ttf`); também a chave do useFonts. */
  key: string;
}

export interface FontFamilyDefinition {
  /** Nome usado nos estilos (tokens `fonts`), igual ao nome interno da família no .ttf. */
  family: string;
  package: FontPackage;
  faces: readonly FontFace[];
}

export interface WeightFallback {
  family: string;
  requested: number;
  resolvesTo: number;
}

export interface ListedFontFace extends FontFace {
  family: string;
  package: FontPackage;
  file: string;
}

export interface ExpoFontPluginProps {
  android: {
    fonts: {
      fontFamily: string;
      fontDefinitions: { path: string; weight: number; style: 'normal' }[];
    }[];
  };
  ios: { fonts: string[] };
}

export declare const FONT_FAMILIES: readonly FontFamilyDefinition[];
export declare const WEIGHT_FALLBACKS: readonly WeightFallback[];
export declare function listFontFaces(): ListedFontFace[];
export declare function buildExpoFontPluginProps(resolvePackageDir: (pkg: FontPackage) => string): ExpoFontPluginProps;
