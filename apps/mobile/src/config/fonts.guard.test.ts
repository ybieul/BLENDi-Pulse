// CP-R0 — Teste-guarda das fontes.
//
// Falha se:
//   - um estilo do código (objeto de estilo ou atributo JSX, lidos pela árvore do
//     TypeScript) pedir família + peso sem arquivo na lista (src/config/fonts.js), a não
//     ser pelos pesos aceitos de propósito em WEIGHT_FALLBACKS;
//   - um nome de chave usado direto (ex. 'DMSans_400Regular') não estiver no useFonts, ou
//     vier com um peso diferente do arquivo;
//   - o plugin do expo-font (app.config.ts) e o useFonts (App.tsx) lerem listas diferentes;
//   - um arquivo da lista não existir no disco, ou o .ttf não for da família/peso declarado;
//   - os comentários de pesos em packages/shared/src/tokens.ts divergirem da lista.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { fonts as tokenFonts, fontWeights as tokenFontWeights } from '@blendi/shared';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import * as ts from 'typescript';

import appConfig from '../../app.config';
import { FONT_PACKAGE_EXPORTS, buildFontAssetMap, fontAssetMap } from './fontAssets';
import {
  FONT_FAMILIES,
  WEIGHT_FALLBACKS,
  buildExpoFontPluginProps,
  listFontFaces,
  type ExpoFontPluginProps,
} from './fonts';

const MOBILE_ROOT = path.resolve(__dirname, '../..');
const packageDir = (pkg: string): string => path.dirname(require.resolve(`${pkg}/package.json`));

// ─── Leitura do .ttf (tabelas name e OS/2) ───────────────────────────────────

interface TtfInfo {
  family: string;
  weightClass: number;
}

function readTtfInfo(filePath: string): TtfInfo {
  const buffer = fs.readFileSync(filePath);
  const tableCount = buffer.readUInt16BE(4);
  const tables = new Map<string, number>();
  for (let i = 0; i < tableCount; i++) {
    const record = 12 + i * 16;
    tables.set(buffer.toString('ascii', record, record + 4), buffer.readUInt32BE(record + 8));
  }
  const nameOffset = tables.get('name');
  const os2Offset = tables.get('OS/2');
  if (nameOffset === undefined || os2Offset === undefined) {
    throw new Error(`${filePath}: .ttf sem tabela name ou OS/2`);
  }
  const names = new Map<number, string>();
  const count = buffer.readUInt16BE(nameOffset + 2);
  const stringsOffset = nameOffset + buffer.readUInt16BE(nameOffset + 4);
  for (let i = 0; i < count; i++) {
    const record = nameOffset + 6 + i * 12;
    const platformId = buffer.readUInt16BE(record);
    const nameId = buffer.readUInt16BE(record + 6);
    if (platformId !== 3) continue; // Windows/Unicode (UTF-16BE)
    const start = stringsOffset + buffer.readUInt16BE(record + 10);
    const raw = buffer.subarray(start, start + buffer.readUInt16BE(record + 8));
    let text = '';
    for (let j = 0; j < raw.length; j += 2) text += String.fromCharCode(raw.readUInt16BE(j));
    names.set(nameId, text);
  }
  // 16 = família tipográfica (quando o arquivo separa por peso); 1 = família.
  const family = names.get(16) ?? names.get(1);
  if (!family) throw new Error(`${filePath}: .ttf sem nome de família`);
  return { family, weightClass: buffer.readUInt16BE(os2Offset + 4) };
}

// ─── Leitura dos estilos do código ───────────────────────────────────────────

interface FontUsage {
  location: string;
  /** null = estilo com peso e sem família (fonte do sistema). */
  families: string[] | null;
  /** null = sem fontWeight (o aparelho usa 400). */
  weights: number[] | null;
}

interface SourceAnalysis {
  usages: FontUsage[];
  unresolved: string[];
}

const WEIGHT_KEYWORDS: Record<string, number> = { normal: 400, bold: 700 };

function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** Valores possíveis de uma expressão de fontFamily/fontWeight; null se não der para saber. */
function possibleValues(expression: ts.Expression, kind: 'family' | 'weight'): string[] | null {
  const node = unwrap(expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) {
    return [node.text];
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = possibleValues(node.whenTrue, kind);
    const whenFalse = possibleValues(node.whenFalse, kind);
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null;
  }
  if (ts.isPropertyAccessExpression(node)) {
    const owner = node.expression.getText();
    const key = node.name.text;
    const table: Readonly<Record<string, string>> = kind === 'family' ? tokenFonts : tokenFontWeights;
    const ownerName = kind === 'family' ? 'fonts' : 'fontWeights';
    if ((owner === ownerName || owner.endsWith(`.${ownerName}`)) && key in table) {
      return [table[key]];
    }
  }
  return null;
}

function toWeight(value: string): number {
  return WEIGHT_KEYWORDS[value] ?? Number(value);
}

function analyzeSource(fileName: string, text: string): SourceAnalysis {
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const usages: FontUsage[] = [];
  const unresolved: string[] = [];
  const where = (node: ts.Node) => `${fileName}:${sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;

  const record = (
    owner: ts.Node,
    family: { node: ts.Node; expression: ts.Expression | undefined } | undefined,
    weight: { node: ts.Node; expression: ts.Expression | undefined } | undefined
  ) => {
    if (!family && !weight) return;
    let families: string[] | null = null;
    let weights: number[] | null = null;
    if (family) {
      families = family.expression ? possibleValues(family.expression, 'family') : null;
      if (!families) {
        unresolved.push(`${where(family.node)} fontFamily: ${family.node.getText()}`);
        return;
      }
    }
    if (weight) {
      const values = weight.expression ? possibleValues(weight.expression, 'weight') : null;
      weights = values ? values.map(toWeight) : null;
      if (!weights || weights.some((value) => !Number.isInteger(value))) {
        unresolved.push(`${where(weight.node)} fontWeight: ${weight.node.getText()}`);
        return;
      }
    }
    usages.push({ location: where(weight?.node ?? family?.node ?? owner), families, weights });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const find = (name: string) => {
        const property = node.properties.find((item) => item.name !== undefined && ts.isIdentifier(item.name) && item.name.text === name);
        if (!property) return undefined;
        // Atalho ({ fontFamily }) ou método: não dá para saber o valor → vira "não resolvido".
        return { node: property, expression: ts.isPropertyAssignment(property) ? property.initializer : undefined };
      };
      record(node, find('fontFamily'), find('fontWeight'));
    }
    if (ts.isJsxAttributes(node)) {
      const find = (name: string) => {
        const attribute = node.properties.find(
          (item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === name
        );
        if (!attribute) return undefined;
        const initializer = attribute.initializer;
        const expression =
          initializer && ts.isStringLiteral(initializer)
            ? initializer
            : initializer && ts.isJsxExpression(initializer)
              ? initializer.expression
              : undefined;
        return { node: attribute, expression };
      };
      record(node, find('fontFamily'), find('fontWeight'));
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { usages, unresolved };
}

function listSourceFiles(): string[] {
  const files: string[] = [path.join(MOBILE_ROOT, 'App.tsx')];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && entry.name !== 'testUtils') walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name)) {
        files.push(full);
      }
    }
  };
  walk(path.join(MOBILE_ROOT, 'src'));
  return files;
}

// ─── Regras ──────────────────────────────────────────────────────────────────

const faces = listFontFaces();
const familyNames = FONT_FAMILIES.map((definition) => definition.family);
const weightsOf = (family: string) => faces.filter((face) => face.family === family).map((face) => face.weight);

function checkUsage(usage: FontUsage): string[] {
  if (usage.families === null) return []; // sem família: listado à parte, não é par família+peso
  const problems: string[] = [];
  for (const family of usage.families) {
    const keyFace = faces.find((face) => face.key === family);
    if (keyFace) {
      // Nome de chave: um arquivo só, registrado pelo useFonts. Peso diferente seria sintetizado.
      for (const weight of usage.weights ?? []) {
        if (weight !== keyFace.weight) problems.push(`${usage.location}: ${family} com fontWeight ${weight}`);
      }
      continue;
    }
    if (!familyNames.includes(family)) {
      problems.push(`${usage.location}: família "${family}" fora da lista e sem nome de chave no useFonts`);
      continue;
    }
    for (const weight of usage.weights ?? [400]) {
      const hasFile = weightsOf(family).includes(weight);
      const accepted = WEIGHT_FALLBACKS.some((item) => item.family === family && item.requested === weight);
      if (!hasFile && !accepted) problems.push(`${usage.location}: ${family} ${weight} sem arquivo`);
    }
  }
  return problems;
}

/** Peso que o iOS (RCTFont: menor distância) escolhe; null se houver empate. */
function nearestUniqueWeight(available: number[], requested: number): number | null {
  const distances = available.map((weight) => Math.abs(weight - requested));
  const best = Math.min(...distances);
  const winners = available.filter((_, index) => distances[index] === best);
  return winners.length === 1 ? winners[0] : null;
}

/** Android (Minikin): negrito falso quando o pedido é ≥ 600 e o arquivo está 200+ abaixo. */
const androidFakeBold = (requested: number, actual: number) => requested >= 600 && requested - actual >= 200;

const pluginPropsOf = (config: ExpoConfig): ExpoFontPluginProps => {
  const entry = config.plugins?.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-font');
  if (!Array.isArray(entry)) throw new Error('plugin expo-font ausente no app.config.ts');
  return entry[1] as ExpoFontPluginProps;
};

function loadAppConfig(): ExpoConfig {
  const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE_ROOT, 'app.json'), 'utf8')) as { expo: ExpoConfig };
  return appConfig({ config: appJson.expo } as ConfigContext);
}

// ─── Testes ──────────────────────────────────────────────────────────────────

describe('CP-R0 — lista de fontes', () => {
  it('as famílias da lista são exatamente as dos tokens', () => {
    expect([...familyNames].sort()).toEqual(Object.values(tokenFonts).sort());
  });

  it('cada arquivo existe e é da família e do peso declarados (nome interno do .ttf)', () => {
    for (const face of faces) {
      const file = path.join(packageDir(face.package), face.file);
      expect({ face: face.key, exists: fs.existsSync(file) }).toEqual({ face: face.key, exists: true });
      const info = readTtfInfo(file);
      expect({ face: face.key, family: info.family, weight: info.weightClass }).toEqual({
        face: face.key,
        family: face.family,
        weight: face.weight,
      });
    }
  });

  it('sem chave nem peso repetidos', () => {
    const keys = faces.map((face) => face.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const family of familyNames) {
      const weights = weightsOf(family);
      expect(new Set(weights).size).toBe(weights.length);
    }
  });

  it('cada peso aceito sem arquivo cai num peso único e real, igual no iOS e no Android', () => {
    expect(WEIGHT_FALLBACKS).toEqual([{ family: 'DM Sans', requested: 300, resolvesTo: 400 }]);
    for (const fallback of WEIGHT_FALLBACKS) {
      const available = weightsOf(fallback.family);
      expect(available).not.toContain(fallback.requested);
      expect(available).toContain(fallback.resolvesTo);
      expect(nearestUniqueWeight(available, fallback.requested)).toBe(fallback.resolvesTo);
      expect(androidFakeBold(fallback.requested, fallback.resolvesTo)).toBe(false);
    }
  });

  it('os comentários de pesos dos tokens batem com a lista', () => {
    // O exports do shared não expõe o package.json: sobe do módulo principal até achá-lo.
    let sharedDir = path.dirname(require.resolve('@blendi/shared'));
    while (!fs.existsSync(path.join(sharedDir, 'package.json'))) sharedDir = path.dirname(sharedDir);
    const tokensSource = fs.readFileSync(path.join(sharedDir, 'src/tokens.ts'), 'utf8');
    for (const [tokenKey, family] of Object.entries(tokenFonts)) {
      const line = tokensSource.split('\n').find((item) => new RegExp(`^\\s*${tokenKey}: '${family}',`).test(item));
      expect(line).toBeDefined();
      const comment = (line as string).split('// Pesos:')[1] ?? '';
      const [withFile = '', rest = ''] = comment.split(';');
      const declared = [...withFile.matchAll(/(\d{3}) \(/g)].map((match) => Number(match[1]));
      expect({ family, declared }).toEqual({ family, declared: weightsOf(family) });
      const fallbacks = [...rest.matchAll(/(\d{3}) pedido → (\d{3})/g)].map((match) => ({
        family,
        requested: Number(match[1]),
        resolvesTo: Number(match[2]),
      }));
      expect(fallbacks).toEqual(WEIGHT_FALLBACKS.filter((item) => item.family === family));
    }
  });
});

describe('CP-R0 — plugin do expo-font e useFonts leem a mesma lista', () => {
  const config = loadAppConfig();
  const props = pluginPropsOf(config);

  it('os plugins do app.json continuam, na mesma ordem, e o expo-font entra uma vez', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(MOBILE_ROOT, 'app.json'), 'utf8')) as { expo: ExpoConfig };
    const names = (config.plugins ?? []).map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
    const staticNames = (appJson.expo.plugins ?? []).map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
    expect(names).toEqual([...staticNames, 'expo-font']);
    expect(staticNames).not.toContain('expo-font');
  });

  it('Android: uma família por nome, só com os pesos que têm arquivo, estilo normal', () => {
    const declared = props.android.fonts.map((family) => ({
      family: family.fontFamily,
      faces: family.fontDefinitions.map((item) => ({ weight: item.weight, file: path.basename(item.path), style: item.style })),
    }));
    expect(declared).toEqual(
      FONT_FAMILIES.map((definition) => ({
        family: definition.family,
        faces: definition.faces.map((face) => ({ weight: face.weight, file: `${face.key}.ttf`, style: 'normal' })),
      }))
    );
    for (const family of props.android.fonts) {
      for (const item of family.fontDefinitions) {
        expect(readTtfInfo(item.path)).toEqual({ family: family.fontFamily, weightClass: item.weight });
      }
    }
  });

  it('iOS: os mesmos arquivos, sem repetição, todos no disco', () => {
    expect(props.ios.fonts.map((file) => path.basename(file))).toEqual(faces.map((face) => face.file));
    expect(new Set(props.ios.fonts).size).toBe(props.ios.fonts.length);
    for (const file of props.ios.fonts) expect(fs.existsSync(file)).toBe(true);
  });

  it('o plugin usa exatamente o que buildExpoFontPluginProps gera da lista', () => {
    expect(props).toEqual(buildExpoFontPluginProps(packageDir));
  });

  it('useFonts: as chaves são as da lista e cada uma é exportada pelo pacote', () => {
    expect(Object.keys(fontAssetMap)).toEqual(faces.map((face) => face.key));
    expect(Object.keys(FONT_PACKAGE_EXPORTS).sort()).toEqual([...new Set(faces.map((face) => face.package))].sort());
    for (const face of faces) {
      expect(fontAssetMap[face.key]).toBe(FONT_PACKAGE_EXPORTS[face.package][face.key]);
    }
  });

  it('useFonts falha alto se a lista pedir uma chave que o pacote não exporta', () => {
    const withoutRegular = { ...FONT_PACKAGE_EXPORTS, '@expo-google-fonts/syne': {} };
    expect(() => buildFontAssetMap(withoutRegular)).toThrow('Fonte Syne_400Regular não exportada por @expo-google-fonts/syne.');
  });

  it('App.tsx passa ao useFonts o mapa da lista, e só ele', () => {
    const appSource = fs.readFileSync(path.join(MOBILE_ROOT, 'App.tsx'), 'utf8');
    const sourceFile = ts.createSourceFile('App.tsx', appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const calls: string[] = [];
    let importedFrom: string | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'useFonts') {
        calls.push(node.arguments.map((argument) => argument.getText()).join(', '));
      }
      if (ts.isImportDeclaration(node) && node.importClause?.getText().includes('fontAssetMap')) {
        importedFrom = (node.moduleSpecifier as ts.StringLiteral).text;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    expect(calls).toEqual(['fontAssetMap']);
    expect(importedFrom).toBe('./src/config/fontAssets');
    expect(appSource).not.toMatch(/@expo-google-fonts\//);
  });
});

describe('CP-R0 — estilos do código só pedem família + peso com arquivo', () => {
  const analyses = listSourceFiles().map((file) =>
    analyzeSource(path.relative(MOBILE_ROOT, file), fs.readFileSync(file, 'utf8'))
  );
  const usages = analyses.flatMap((analysis) => analysis.usages);

  it('a leitura achou os estilos (o guarda não está lendo vazio)', () => {
    const withFamily = usages.filter((usage) => usage.families !== null);
    expect(withFamily.length).toBeGreaterThan(500);
    for (const family of familyNames) {
      expect(withFamily.some((usage) => usage.families?.includes(family))).toBe(true);
    }
  });

  it('todo fontFamily/fontWeight tem valor conhecido (token, texto ou condicional deles)', () => {
    expect(analyses.flatMap((analysis) => analysis.unresolved)).toEqual([]);
  });

  it('nenhum par família + peso sem arquivo, e nomes de chave só com o peso do próprio arquivo', () => {
    expect(usages.flatMap(checkUsage)).toEqual([]);
  });

  // CP-R3 (decisão 7): os 5 usos de nome de chave foram para fonts.* +
  // fontWeights.*. O guarda aceita a chave com o próprio peso (o useFonts
  // continua como reserva), mas o código do app não usa mais nenhuma.
  it('CP-R3: nenhum estilo do app usa nome de chave do useFonts', () => {
    const keyNames = new Set(Object.keys(fontAssetMap));
    const withKey = usages
      .filter((usage) => usage.families?.some((family) => keyNames.has(family)))
      .map((usage) => `${usage.location} → ${usage.families?.join(' | ') ?? ''}`);
    expect(withKey).toEqual([]);
  });

  describe('o próprio guarda pega os casos que deve pegar', () => {
    const problemsOf = (code: string) => {
      const analysis = analyzeSource('exemplo.tsx', code);
      return [...analysis.unresolved, ...analysis.usages.flatMap(checkUsage)];
    };

    it.each([
      ['DM Sans 600', '{ fontFamily: fonts.body, fontWeight: fontWeights.semibold }'],
      ['DM Mono 700', '{ fontFamily: fonts.mono, fontWeight: fontWeights.bold }'],
      ['Syne 300', '{ fontFamily: fonts.display, fontWeight: fontWeights.light }'],
      ['peso literal', "{ fontFamily: fonts.mono, fontWeight: '800' }"],
      ['palavra bold', "{ fontFamily: 'DM Mono', fontWeight: 'bold' }"],
      ['condicional', '{ fontFamily: fonts.body, fontWeight: on ? fontWeights.bold : fontWeights.semibold }'],
      ['família fora da lista', "{ fontFamily: 'Inter' }"],
      ['chave fora do useFonts', "{ fontFamily: 'DMSans_300Light' }"],
      ['chave com outro peso', "{ fontFamily: 'DMSans_400Regular', fontWeight: fontWeights.bold }"],
      ['valor desconhecido', '{ fontFamily: fonts.body, fontWeight: someWeight }'],
      ['atalho', '{ fontFamily, fontWeight: fontWeights.bold }'],
      ['atributo JSX', '<SvgText fontFamily={fonts.mono} fontWeight="700" />'],
    ])('%s', (_label, code) => {
      expect(problemsOf(`const s = ${code};`)).toHaveLength(1);
    });

    it.each([
      ['DM Sans 300 aceito (→ 400)', '{ fontFamily: fonts.body, fontWeight: fontWeights.light }'],
      ['DM Mono 300', '{ fontFamily: fonts.mono, fontWeight: fontWeights.light }'],
      ['sem peso (400)', '{ fontFamily: fonts.display }'],
      ['Syne 800', '{ fontFamily: fonts.display, fontWeight: fontWeights.extrabold }'],
      ['chave sem peso', "{ fontFamily: 'DMSans_500Medium' }"],
      ['chave com o próprio peso', "{ fontFamily: 'DMSans_500Medium', fontWeight: '500' }"],
      ['peso sem família', '{ fontWeight: fontWeights.bold }'],
      ['atributo JSX válido', '<SvgText fontFamily={fonts.mono} fontWeight="500" />'],
    ])('%s passa', (_label, code) => {
      expect(problemsOf(`const s = ${code};`)).toEqual([]);
    });
  });
});
