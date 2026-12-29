// CP-R1 (decisão 6) — Guarda do redesign (rodadas 1 a 3). Nada escrito à mão
// nas telas redesenhadas. Dois níveis, como a guarda do bloco 4
// (progress/progress.guard.test.ts):
// • KIT (arquivos novos): nenhum número além de 0, 1 e 2 e nenhuma cor;
// • TELAS (arquivos redesenhados): nenhuma medida de layout nem cor.
// Nos dois: nenhum texto visível fora do i18n, nenhum ícone fora do mapa
// (components/surface/icons.tsx), nenhum fontFamily com nome de chave
// ('Syne_800ExtraBold') e nenhum fontWeight sem fontFamily no mesmo estilo.
//
// LISTA ÚNICA: as rodadas 2 e 3 só ACRESCENTAM arquivos aqui.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = join(__dirname, '..', '..', '..', '..');
const MOBILE = 'apps/mobile/src';

/** Pastas do kit (todo .ts/.tsx dentro, menos testes). */
export const REDESIGN_KIT_DIRS = [`${MOBILE}/components/surface`];

/** Arquivos novos fora das pastas do kit (mesma regra do kit). */
export const REDESIGN_KIT_FILES: string[] = [];

/** Telas e componentes redesenhados, por rodada. */
export const REDESIGN_SCREEN_FILES: string[] = [
  // ── Rodada 1 · Fase 1 (Home) ──
  `${MOBILE}/screens/HomeScreen.tsx`,
  `${MOBILE}/components/home/HomeGreetingHeader.tsx`,
  `${MOBILE}/components/home/QuickActionTrigger.tsx`,
  `${MOBILE}/components/home/GoalRingsSection.tsx`,
  `${MOBILE}/components/home/StreakBadge.tsx`,
  `${MOBILE}/components/home/QuickProtocolCards.tsx`,
  `${MOBILE}/components/home/DailyRecipeCard.tsx`,
  `${MOBILE}/components/home/PantryFridgeCard.tsx`,
  `${MOBILE}/components/missions/MissionCard.tsx`,
  `${MOBILE}/features/diet/today/TodayCard.tsx`,
  `${MOBILE}/navigation/AppNavigator.tsx`,
  // ── Rodada 1 · Fase 2 (Diário e "+") ──
  `${MOBILE}/features/register/RegisterMenu.tsx`,
  `${MOBILE}/features/register/RegisterSheet.tsx`,
  `${MOBILE}/features/register/useRegisterFormStyles.ts`,
  `${MOBILE}/screens/DiaryScreen.tsx`,
  `${MOBILE}/components/diary/DiarySegmentedControl.tsx`,
  `${MOBILE}/components/diary/DiaryDateNavigator.tsx`,
  `${MOBILE}/components/diary/DiarySummaryCard.tsx`,
  `${MOBILE}/components/diary/SameAsYesterdayCard.tsx`,
  `${MOBILE}/components/diary/DiaryMealsSection.tsx`,
  `${MOBILE}/components/diary/DiaryWaterEntries.tsx`,
  `${MOBILE}/components/diary/SwipeToDeleteRow.tsx`,
  `${MOBILE}/components/diary/DiaryDayView.tsx`,
  `${MOBILE}/components/diary/DiaryEditSheet.tsx`,
  `${MOBILE}/components/track/HydrationSection.tsx`,
  `${MOBILE}/components/track/MyStackSection.tsx`,
  `${MOBILE}/components/track/SupplementCheckItem.tsx`,
  // ── Rodada 1 · Fase 3 (Minha dieta, Editor, Metas) ──
  `${MOBILE}/features/diet/screens/DietPlanScreen.tsx`,
  `${MOBILE}/features/diet/screens/DietMealEditorScreen.tsx`,
  `${MOBILE}/features/diet/components/DietScreenHeader.tsx`,
  `${MOBILE}/features/diet/components/useDietFormStyles.ts`,
  `${MOBILE}/features/diet/components/NutrientTotalsRow.tsx`,
  `${MOBILE}/features/diet/components/DietItemsEditor.tsx`,
  `${MOBILE}/screens/NutritionGoalsScreen.tsx`,
  `${MOBILE}/features/targets/components/TargetModeSelector.tsx`,
  `${MOBILE}/features/targets/components/DietTargetsPanel.tsx`,
  `${MOBILE}/features/targets/components/ManualTargetsPanel.tsx`,
  `${MOBILE}/features/targets/components/TargetWarningBox.tsx`,
  `${MOBILE}/features/targets/components/TargetNoticeBanner.tsx`,
  // ── Rodada 1 · ajustes (componentes compartilhados que passaram a usar o kit) ──
  `${MOBILE}/components/ui/InfoButton.tsx`,
  `${MOBILE}/components/home/homeDayInfo.tsx`,
];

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

const KIT_DIR = `${MOBILE}/components/surface`;
/** import/export ... from '…' e require('…') (só caminhos relativos importam aqui). */
const IMPORT_FROM = /(?:from\s+|require\()\s*['"](\.{1,2}\/[^'"]+)['"]/g;

/** Todo .ts/.tsx do app, menos testes e utilitários de teste. */
function appSourceFiles(dir = MOBILE): string[] {
  return readdirSync(join(ROOT, dir)).flatMap(name => {
    const path = `${dir}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) return name === 'testUtils' || name === '__mocks__' ? [] : appSourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** O arquivo importa algo de components/surface (pelo índice ou por um arquivo do kit)? */
function importsKit(path: string, source: string): boolean {
  return [...withoutComments(source).matchAll(IMPORT_FROM)].some(match => {
    const target = relative(KIT_DIR, normalize(join(dirname(path), match[1] as string)));
    return target === '' || (!target.startsWith('..') && !target.startsWith('/'));
  });
}
const allFiles = () => [...kitFiles(), ...REDESIGN_SCREEN_FILES];

describe('CP-R1 — guarda do redesign', () => {
  it('a lista aponta para arquivos que existem, sem repetição', () => {
    const files = allFiles();
    for (const path of files) assert.ok(existsSync(join(ROOT, path)), path);
    assert.equal(new Set(files).size, files.length);
    assert.ok(kitFiles().length > REDESIGN_KIT_FILES.length);
  });

  // CP-R1 (ajuste 7) — Quem usa o kit é tela redesenhada: entra na lista e
  // passa por todas as regras. Arquivo novo que importa o kit sem estar aqui
  // falha (a lista não fica para trás).
  it('todo arquivo que importa components/surface está na lista (ou no kit)', () => {
    const listed = new Set(allFiles());
    const missing = appSourceFiles().filter(path => !listed.has(path) && importsKit(path, read(path)));
    assert.deepEqual(missing, []);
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
    assert.equal(importsKit(`${MOBILE}/screens/X.tsx`, "import { SurfaceCard } from '../components/surface';"), true);
    assert.equal(importsKit(`${MOBILE}/components/home/X.tsx`, "import { AppIcon } from '../surface/icons';"), true);
    assert.equal(importsKit(`${MOBILE}/components/home/X.tsx`, "import { Foo } from '../surfaceOld/x';"), false);
    assert.equal(importsKit(`${MOBILE}/screens/X.tsx`, "// import { SurfaceCard } from '../components/surface';"), false);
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
    const found = REDESIGN_SCREEN_FILES.flatMap(path =>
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
