// CP-R9 — Fechamento: âncoras do tutorial no app INTEIRO, lidas pela árvore do
// TypeScript (testUtils/tutorialAnchorIds.ts). Falha se:
//   1. alguma âncora do roteiro deixar de ser marcada em algum arquivo;
//   2. algum arquivo marcar uma âncora que nenhuma etapa usa (sobra de uma
//      tela trocada, ou id escrito errado);
//   3. a mesma âncora for marcada em dois arquivos (o tour mediria o errado),
//      fora as que aparecem uma OU outra (EXCLUSIVE_ANCHORS);
//   4. os arquivos que o R9 redesenhou perderem ou trocarem uma âncora (a
//      limpeza não leva âncora junto; das telas mexidas, só ListsIndex marca).
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

import { TUTORIAL_CONTENT, parseTutorialContent } from '@blendi/shared';

import { tutorialAnchorIdsInFile } from '../../testUtils/tutorialAnchorIds';

const SRC = join(__dirname, '..', '..');

/** Âncoras dos arquivos que o R9 mexeu, iguais às de antes do R9. */
const ROUND_9_ANCHORS: Record<string, string[]> = {
  'features/diet/components/ListsIndex.tsx': ['diet.listsEntries'],
  'screens/ShoppingListsScreen.tsx': [],
  'screens/ShoppingListDetailScreen.tsx': [],
  'components/shoppingList/AddToListSheet.tsx': [],
  'components/shoppingList/ImportFromFavoritesSheet.tsx': [],
  'components/home/DailyRecipeDetailSheet.tsx': [],
  'components/queue/PendingQueueNotice.tsx': [],
  'features/tutorial/TutorialOverlay.tsx': [],
  'screens/DiaryScreen.tsx': [],
  'navigation/PulseAINavigator.tsx': [],
  'screens/WeeklyReportScreen.tsx': [],
};

/**
 * Âncoras marcadas em dois lugares que nunca aparecem juntos na tela:
 * me.plan é o card de upgrade (grátis) ou a linha do plano (Pro), escolhidos
 * por isPro no MeScreen.
 */
const EXCLUSIVE_ANCHORS: Record<string, string[]> = {
  'me.plan': ['features/me/sections/PlanSections.tsx', 'features/me/sections/SettingsSections.tsx'],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__mocks__' ? [] : sourceFiles(full);
    return name.endsWith('.tsx') && !name.includes('.test.') ? [relative(SRC, full)] : [];
  });
}

function scriptAnchors(): Set<string> {
  const content = parseTutorialContent(TUTORIAL_CONTENT);
  if (!content) throw new Error('roteiro inválido');
  return new Set(content.steps.flatMap(step => (step.anchor ? [step.anchor] : [])));
}

function markedAnchors(): Map<string, string[]> {
  const marked = new Map<string, string[]>();
  for (const file of sourceFiles(SRC)) {
    for (const id of tutorialAnchorIdsInFile(SRC, file)) marked.set(id, [...(marked.get(id) ?? []), file]);
  }
  return marked;
}

describe('CP-R9 — âncoras do tutorial no app inteiro', () => {
  const anchors = scriptAnchors();
  const marked = markedAnchors();

  it('a leitura achou âncoras (o teste não passa vazio)', () => {
    expect(anchors.size).toBeGreaterThan(0);
    expect(marked.size).toBeGreaterThan(0);
  });

  it('toda âncora do roteiro está marcada em algum arquivo', () => {
    expect([...anchors].filter(id => !marked.has(id))).toEqual([]);
  });

  it('nenhum arquivo marca âncora que o roteiro não usa', () => {
    const orphan = [...marked].filter(([id]) => !anchors.has(id)).map(([id, files]) => `${id} → ${files.join(', ')}`);
    expect(orphan).toEqual([]);
  });

  it('cada âncora é marcada num arquivo só (fora as que aparecem uma ou outra)', () => {
    const twice = [...marked]
      .filter(([id, files]) => files.length > 1 && JSON.stringify(files) !== JSON.stringify(EXCLUSIVE_ANCHORS[id]))
      .map(([id, files]) => `${id} → ${files.join(', ')}`);
    expect(twice).toEqual([]);
    for (const [id, files] of Object.entries(EXCLUSIVE_ANCHORS)) expect(marked.get(id)).toEqual(files);
  });

  it.each(Object.entries(ROUND_9_ANCHORS))('%s mantém as âncoras de antes do R9', (file, expected) => {
    expect([...tutorialAnchorIdsInFile(SRC, file)]).toEqual(expected);
  });
});
