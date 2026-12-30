// CP-R1 (decisão 6) — Guarda do redesign. Nada escrito à mão nas telas.
// Dois níveis, como a guarda do bloco 4 (progress/progress.guard.test.ts):
// • KIT (components/surface): nenhum número além de 0, 1 e 2 e nenhuma cor;
// • TELAS (o resto do app): nenhuma medida de layout nem cor.
// Nos dois: nenhum texto visível fora do i18n, nenhum ícone fora do mapa
// (components/surface/icons.tsx), nenhum fontFamily com nome de chave
// ('Syne_800ExtraBold'), nenhum fontWeight sem fontFamily no mesmo estilo e
// nenhum botão só com ícone sem accessibilityLabel.
//
// CP-R9 (decisão 4) — a guarda vale por PASTA para o app inteiro: todo
// .ts/.tsx de apps/mobile/src, menos components/shareCards (bloco 8, com a
// ShareFormatSheet), testes, testUtils e __mocks__, mais o apps/mobile/App.tsx. O bloco 4 também passa
// por aqui (e continua com a guarda própria). As rodadas 1 a 3 mantinham uma
// lista de arquivos; ela virou REDESIGN_EXCEPTIONS (vazia: nenhum arquivo do
// app precisou de exceção no fechamento). Pasta nova no topo de
// apps/mobile/src falha até entrar em COVERED_DIRS (ou, justificada, em
// EXCLUDED_DIRS).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import * as ts from 'typescript';

const ROOT = join(__dirname, '..', '..', '..', '..');
const MOBILE = 'apps/mobile/src';

/** Pastas do kit (todo .ts/.tsx dentro, menos testes). */
export const REDESIGN_KIT_DIRS = [`${MOBILE}/components/surface`];

/** Arquivos novos fora das pastas do kit (mesma regra do kit). */
export const REDESIGN_KIT_FILES: string[] = [];

/** CP-R9 (ajustes) — Entrada do app, fora de src/ (o lint do mobile também a inclui). */
export const APP_ENTRY = 'apps/mobile/App.tsx';

/** CP-R9 — Pastas do topo de apps/mobile/src cobertas pela guarda (tudo dentro). */
export const COVERED_DIRS = [
  'assets',
  'components',
  'config',
  'features',
  'hooks',
  'locales',
  'navigation',
  'screens',
  'services',
  'store',
  'theme',
  'utils',
] as const;

/**
 * CP-R9 — Fora da guarda, com o motivo:
 * • components/shareCards: cards de compartilhar e ShareFormatSheet, visual
 *   fixo escuro com a Aurora (decisão 8, bloco 8 cuida deles);
 * • testUtils: utilitários de teste.
 */
export const EXCLUDED_DIRS = [`${MOBILE}/components/shareCards`, `${MOBILE}/testUtils`] as const;

/**
 * CP-R9 — Arquivo do app que não consegue seguir as regras de tela, com o
 * motivo ao lado. Vazio no fechamento do redesign: antes de pôr um arquivo
 * aqui, prefira token, i18n ou o mapa de ícones.
 */
export const REDESIGN_EXCEPTIONS: Record<string, string> = {};

/** O mapa de ícones é o único lugar que importa a biblioteca de ícones. */
const ICON_MAP = `${MOBILE}/components/surface/icons.tsx`;

/** Tira comentários e textos (datas, chaves e testIDs têm dígitos legítimos). */
function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/'[^'\n]*'/g, "''");
}

/** Só tira comentários (para olhar textos e nomes). */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;
const LOOSE_NUMBER = /(?<![\w.$[\]])(\d+(?:\.\d+)?)(?![\w.])/g;
const LAYOUT_NUMBER =
  /\b(?:width|height|min(?:Width|Height)|max(?:Width|Height)|fontSize|lineHeight|letterSpacing|border(?:Radius|Width|TopWidth|BottomWidth)|padding\w*|margin\w*|gap|rowGap|columnGap|top|left|right|bottom|opacity|size|hitSlop|duration|delay|elevation|shadowRadius|shadowOpacity|strokeWidth)(?::\s*|=\{)-?(?:[1-9]|0\.)/;
/** Texto visível escrito no JSX: `>Olá</` ou prop de texto com letras. */
const JSX_TEXT = />([^<>{}\n=;()]*[A-Za-zÀ-ÿ][^<>{}\n=;()]*)<\//;
const TEXT_PROP =
  /\b(?:title|label|subtitle|detail|description|placeholder|accessibilityLabel|accessibilityHint|overline|caption)=["'][^"']*[A-Za-zÀ-ÿ]/;
const ICON_LIBRARY = /from ['"]@expo\/vector-icons['"]/;
const FONT_KEY_NAME = /['"](?:Syne|DMSans|DMMono)_\d{3}\w+['"]/;

function looseNumbers(code: string): string[] {
  return [...code.matchAll(LOOSE_NUMBER)].map(match => match[1] as string).filter(value => !['0', '1', '2'].includes(value));
}

/** Objetos de estilo (um nível) com fontWeight e sem fontFamily. */
function weightWithoutFamily(code: string): string[] {
  return [...code.matchAll(/\{[^{}]*\}/g)]
    .map(match => match[0])
    .filter(block => /\bfontWeight\s*:/.test(block) && !/\bfontFamily\s*:/.test(block))
    .map(block => block.replace(/\s+/g, ' ').trim());
}

function kitFiles(): string[] {
  const inDirs = REDESIGN_KIT_DIRS.flatMap(dir =>
    readdirSync(join(ROOT, dir))
      .filter(name => /\.tsx?$/.test(name) && !name.includes('.test.'))
      .map(name => `${dir}/${name}`)
  );
  return [...inDirs, ...REDESIGN_KIT_FILES];
}

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** Todo .ts/.tsx do app, menos testes, utilitários de teste e mocks. */
function appSourceFiles(dir = MOBILE): string[] {
  return readdirSync(join(ROOT, dir)).flatMap(name => {
    const path = `${dir}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) return name === 'testUtils' || name === '__mocks__' ? [] : appSourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const isExcluded = (path: string) => EXCLUDED_DIRS.some(dir => path.startsWith(`${dir}/`));
/** Telas: todo arquivo coberto fora do kit e das exceções. */
const screenFiles = () => {
  const kit = new Set(kitFiles());
  const files = appSourceFiles().filter(path => !isExcluded(path) && !kit.has(path) && !(path in REDESIGN_EXCEPTIONS));
  return [...files, APP_ENTRY];
};
const allFiles = () => [...kitFiles(), ...screenFiles()];

// ── CP-R2 (ajustes) — botão só com ícone precisa de rótulo ──────────────────
// Pela árvore do TypeScript (não por texto): um Pressable/Touchable* cujo
// conteúdo é só um AppIcon — direto, dentro de um único invólucro (View,
// Animated.View…) ou num condicional em que os dois lados são AppIcon — tem de
// trazer accessibilityLabel não vazio. Espalhar props ({...rest}) não conta
// como rótulo: o leitor de tela precisa dele escrito no botão.
const TOUCHABLE = /^(?:Pressable|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback)$/;
const ICON_TAG = 'AppIcon';

type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement;

function tagOf(node: JsxNode): string {
  const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
  return tag.getText();
}

function meaningfulChildren(node: ts.JsxElement): ts.JsxChild[] {
  return node.children.filter(child => {
    if (ts.isJsxText(child)) return child.getText().trim() !== '';
    if (ts.isJsxExpression(child)) return child.expression !== undefined;
    return true;
  });
}

function isOnlyIcon(node: ts.Node): boolean {
  if (ts.isParenthesizedExpression(node)) return isOnlyIcon(node.expression);
  if (ts.isJsxExpression(node)) return node.expression !== undefined && isOnlyIcon(node.expression);
  if (ts.isConditionalExpression(node)) return isOnlyIcon(node.whenTrue) && isOnlyIcon(node.whenFalse);
  if (ts.isJsxSelfClosingElement(node)) return tagOf(node) === ICON_TAG;
  if (ts.isJsxElement(node)) {
    if (tagOf(node) === ICON_TAG) return true;
    const children = meaningfulChildren(node);
    return children.length === 1 && isOnlyIcon(children[0] as ts.Node);
  }
  return false;
}

function hasLabel(node: JsxNode): boolean {
  const attributes = (ts.isJsxElement(node) ? node.openingElement : node).attributes.properties;
  return attributes.some(attribute => {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== 'accessibilityLabel') return false;
    const value = attribute.initializer;
    if (value === undefined) return false;
    if (ts.isStringLiteral(value)) return value.text.trim() !== '';
    return ts.isJsxExpression(value) && value.expression !== undefined;
  });
}

/** Botões só com ícone e sem rótulo, como `arquivo:linha <Tag>`. */
function iconOnlyWithoutLabel(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) && TOUCHABLE.test(tagOf(node))) {
      const children = meaningfulChildren(node);
      if (children.length === 1 && isOnlyIcon(children[0] as ts.Node) && !hasLabel(node)) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${path}:${line + 1} <${tagOf(node)}>`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}


describe('CP-R1 — guarda do redesign', () => {
  it('a cobertura pega o app inteiro (e as exceções existem)', () => {
    const files = allFiles();
    assert.equal(new Set(files).size, files.length);
    assert.ok(kitFiles().length > REDESIGN_KIT_FILES.length);
    for (const path of Object.keys(REDESIGN_EXCEPTIONS)) assert.ok(existsSync(join(ROOT, path)), path);
    for (const dir of EXCLUDED_DIRS) assert.ok(existsSync(join(ROOT, dir)), dir);
    // Telas do redesign de todas as rodadas estão cobertas (amostra).
    for (const path of [
      `${MOBILE}/screens/HomeScreen.tsx`,
      `${MOBILE}/screens/ShoppingListDetailScreen.tsx`,
      `${MOBILE}/features/tutorial/TutorialOverlay.tsx`,
      `${MOBILE}/screens/WeeklyReportScreen.tsx`,
      `${MOBILE}/navigation/RootNavigator.tsx`,
      APP_ENTRY,
    ]) {
      assert.ok(files.includes(path), path);
    }
    assert.ok(!files.some(path => path.startsWith(`${MOBILE}/components/shareCards/`)));
  });

  // CP-R9 — Pasta nova no topo (ou arquivo solto em apps/mobile/src) falha:
  // entra em COVERED_DIRS ou, justificada, em EXCLUDED_DIRS.
  it('nenhum .ts/.tsx fora das pastas cobertas', () => {
    const covered = COVERED_DIRS.map(dir => `${MOBILE}/${dir}/`);
    const outside = appSourceFiles().filter(path => !isExcluded(path) && !covered.some(dir => path.startsWith(dir)));
    assert.deepEqual(outside, []);
    const topDirs = readdirSync(join(ROOT, MOBILE)).filter(name => statSync(join(ROOT, MOBILE, name)).isDirectory());
    const unknown = topDirs.filter(
      name => !(COVERED_DIRS as readonly string[]).includes(name) && !EXCLUDED_DIRS.some(dir => dir === `${MOBILE}/${name}`),
    );
    assert.deepEqual(unknown, []);
  });

  // CP-R9 (decisão 7) — As telas de teste dos navegadores só existem nos
  // arquivos de teste: nenhuma entra no app.
  it('telas de teste dos navegadores só em arquivos de teste', () => {
    const names = /\b(?:ChatTestScreen|HomeTestScreen|FavoritesTestScreen|PantryTestScreen|PulseAIStackTest|PulseAITabsTest)\b/;
    const found = appSourceFiles().filter(path => names.test(read(path)));
    assert.deepEqual(found, []);
  });

  it('a guarda pega o que deve pegar', () => {
    assert.deepEqual(looseNumbers(codeOf('const a = 7; const b = x * 0.9; const c = 1;')), ['7', '0.9']);
    assert.deepEqual(looseNumbers(codeOf("const d = 'T12:00'; // 30 dias")), []);
    assert.match(codeOf('fill="#ff00aa"'), COLOR);
    assert.match('minHeight: 44,', LAYOUT_NUMBER);
    assert.match('size={18}', LAYOUT_NUMBER);
    assert.match('paddingHorizontal: 24,', LAYOUT_NUMBER);
    assert.doesNotMatch('flex: 1,', LAYOUT_NUMBER);
    assert.match('<Text style={s.t}>Salvar refeição</Text>', JSX_TEXT);
    assert.doesNotMatch('<Text style={s.t}>{t(\'diet.save\')}</Text>', JSX_TEXT);
    assert.match('accessibilityLabel="Fechar"', TEXT_PROP);
    assert.doesNotMatch('accessibilityLabel={t(\'common.close\')}', TEXT_PROP);
    assert.match("import { Ionicons } from '@expo/vector-icons';", ICON_LIBRARY);
    assert.match("fontFamily: 'Syne_800ExtraBold'", FONT_KEY_NAME);
    assert.deepEqual(weightWithoutFamily('const s = { a: { fontWeight: fontWeights.bold }, b: { fontFamily: fonts.body, fontWeight: x } };'), [
      '{ fontWeight: fontWeights.bold }',
    ]);
  });

  it('kit: nenhum número solto nem cor', () => {
    const found = kitFiles().flatMap(path => {
      const source = read(path);
      const numbers = looseNumbers(codeOf(source)).map(value => `${path}: ${value}`);
      return COLOR.test(withoutComments(source)) ? [...numbers, `${path}: cor`] : numbers;
    });
    assert.deepEqual(found, []);
  });

  it('telas: nenhuma medida de layout nem cor', () => {
    const found = screenFiles().flatMap(path =>
      codeOf(read(path))
        .split('\n')
        .filter(line => LAYOUT_NUMBER.test(line) || COLOR.test(line))
        .map(line => `${path}: ${line.trim()}`)
    );
    assert.deepEqual(found, []);
  });

  it('nenhum texto visível fora do i18n', () => {
    const found = allFiles().flatMap(path =>
      withoutComments(read(path))
        .split('\n')
        .filter(line => JSX_TEXT.test(line) || TEXT_PROP.test(line))
        .map(line => `${path}: ${line.trim()}`)
    );
    assert.deepEqual(found, []);
  });

  it('ícone só pelo mapa único (components/surface/icons.tsx)', () => {
    assert.match(read(ICON_MAP), ICON_LIBRARY);
    const found = allFiles().filter(path => path !== ICON_MAP && ICON_LIBRARY.test(read(path)));
    assert.deepEqual(found, []);
  });

  it('fonte pelos tokens: sem nome de chave e sem peso sem família', () => {
    const found = allFiles().flatMap(path => {
      const code = withoutComments(read(path));
      const keyNames = FONT_KEY_NAME.test(code) ? [`${path}: nome de chave`] : [];
      return [...keyNames, ...weightWithoutFamily(code).map(block => `${path}: ${block}`)];
    });
    assert.deepEqual(found, []);
  });
});

describe('CP-R2 — guarda do redesign: acessibilidade', () => {
  it('a regra pega botão só com ícone sem rótulo (e só ele)', () => {
    const sample = [
      '<Pressable onPress={a}><AppIcon name="close" /></Pressable>',
      '<TouchableOpacity onPress={a}>\n  <View style={s.c}>\n    <AppIcon name="close" />\n  </View>\n</TouchableOpacity>',
      '<Pressable onPress={a}>{on ? <AppIcon name="heart" /> : <AppIcon name="heartOutline" />}</Pressable>',
      '<Pressable onPress={a} accessibilityLabel="">< AppIcon name="close" /></Pressable>',
      '<Pressable onPress={a} {...rest}><AppIcon name="close" /></Pressable>',
      '<Pressable onPress={a} accessibilityLabel={t(\'common.close\')}><AppIcon name="close" /></Pressable>',
      '<Pressable onPress={a}><AppIcon name="close" /><Text>{t(\'x\')}</Text></Pressable>',
      '<Pressable onPress={a}><Text>{t(\'x\')}</Text></Pressable>',
    ].map(code => `const x = (${code});`);
    const flagged = sample.map((code, index) => iconOnlyWithoutLabel(`amostra${index}.tsx`, code).length);
    assert.deepEqual(flagged, [1, 1, 1, 1, 1, 0, 0, 0]);
  });

  it('nos arquivos listados, Pressable/Touchable só com AppIcon tem accessibilityLabel', () => {
    const found = allFiles().flatMap(path => iconOnlyWithoutLabel(path, read(path)));
    assert.deepEqual(found, []);
  });
});

// ── CP-R9 — peças antigas apagadas não voltam ────────────────────────────────
// O R3 deixou o AuthInput e o AuthButton vivos só em listas de compras, folhas
// e no ErrorBoundary (pendência do R9). O R9 trocou todos pelo kit (TextField,
// PrimaryButton) e apagou os arquivos, junto com o StatCard (sem uso) e a
// moldura HowToUseSheetFrame (a folha da receita do dia foi para o SheetFrame).
// A regra de "só onde já estavam" virou esta: o arquivo não existe e ninguém
// importa o nome.
const REMOVED_COMPONENTS: Record<string, string> = {
  AuthInput: `${MOBILE}/components/ui/AuthInput.tsx`,
  AuthButton: `${MOBILE}/components/ui/AuthButton.tsx`,
  StatCard: `${MOBILE}/components/history/StatCard.tsx`,
  HowToUseSheetFrame: `${MOBILE}/components/ui/HowToUseSheetFrame.tsx`,
};
const IMPORT_NAMES = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"][^'"]+['"]|import\s+(\w+)\s+from\s*['"][^'"]+['"]/g;

/** Nomes que o arquivo importa (com alias, só o nome original). */
function importedNames(source: string): string[] {
  return [...withoutComments(source).matchAll(IMPORT_NAMES)].flatMap(match =>
    match[2]
      ? [match[2]]
      : (match[1] as string).split(',').map(part => part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]?.trim() ?? ''),
  );
}

describe('CP-R9 — peças antigas apagadas não voltam', () => {
  it('a leitura pega o nome com alias e ignora comentário', () => {
    const sample = "// import { AuthInput } from './AuthInput';\nimport { AuthButton as B, type X } from '../ui';\nimport StatCard from './StatCard';";
    assert.deepEqual(importedNames(sample), ['AuthButton', 'X', 'StatCard']);
  });

  it('os arquivos não existem', () => {
    const back = Object.values(REMOVED_COMPONENTS).filter(path => existsSync(join(ROOT, path)));
    assert.deepEqual(back, []);
  });

  it('nenhum arquivo do app importa um desses nomes', () => {
    const found = appSourceFiles().flatMap(path =>
      importedNames(read(path))
        .filter(name => name in REMOVED_COMPONENTS)
        .map(name => `${path} → ${name}`),
    );
    assert.deepEqual(found, []);
  });
});
