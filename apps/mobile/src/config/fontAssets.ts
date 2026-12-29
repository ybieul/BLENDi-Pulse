// CP-R0 — Mapa do useFonts montado a partir da lista única (fonts.js).
//
// O Metro só empacota arquivos com require estático, por isso os três pacotes são
// importados aqui; as chaves que entram no useFonts saem da lista, não deste arquivo.
// Os pacotes já exportam um require por arquivo; o teste-guarda confere que cada chave da
// lista existe na exportação do pacote e que estes são exatamente os pacotes da lista.
import * as DMMono from '@expo-google-fonts/dm-mono';
import * as DMSans from '@expo-google-fonts/dm-sans';
import * as Syne from '@expo-google-fonts/syne';
import type { FontSource } from 'expo-font';

import { listFontFaces, type FontPackage } from './fonts';

export const FONT_PACKAGE_EXPORTS: Readonly<Record<FontPackage, Readonly<Record<string, unknown>>>> = {
  '@expo-google-fonts/syne': Syne,
  '@expo-google-fonts/dm-sans': DMSans,
  '@expo-google-fonts/dm-mono': DMMono,
};

export function buildFontAssetMap(
  packageExports: Readonly<Record<FontPackage, Readonly<Record<string, unknown>>>> = FONT_PACKAGE_EXPORTS
): Record<string, FontSource> {
  const map: Record<string, FontSource> = {};
  for (const face of listFontFaces()) {
    const asset = packageExports[face.package][face.key];
    if (asset === undefined || asset === null) {
      // Falha alta: uma fonte sumida viraria fonte do sistema em silêncio.
      throw new Error(`Fonte ${face.key} não exportada por ${face.package}.`);
    }
    map[face.key] = asset;
  }
  return map;
}

/** Passado ao useFonts no App.tsx (constante de módulo: mesma referência a cada render). */
export const fontAssetMap = buildFontAssetMap();
