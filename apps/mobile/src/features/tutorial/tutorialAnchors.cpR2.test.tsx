// CP-R2 — O redesign da rodada 2 é só visual: o tutorial continua apontando
// para os mesmos elementos no Perfil, no Pulse AI, no Blend e na Prévia da
// dieta. Este teste falha se alguma âncora do roteiro sumir:
//   1. cada âncora fica no arquivo do mapa (o Perfil foi dividido em seções:
//      as âncoras do MeScreen de antes moraram para features/me/sections);
//   2. toda etapa do roteiro dessas telas aponta para uma âncora do mapa;
//   3. o seletor do Pulse AI (segmentado do kit com ownSlot) monta de verdade
//      a âncora da aba Pantry — a âncora é o próprio slot do segmento.
// Os ids são lidos pela árvore do TypeScript (testUtils/tutorialAnchorIds.ts):
// a ordem das props não importa.
import { join } from 'path';
import { tutorialAnchorIdsInFile, tutorialAnchorIdsInSource } from '../../testUtils/tutorialAnchorIds';
import { render } from '@testing-library/react-native';

import { TUTORIAL_CONTENT, parseTutorialContent } from '@blendi/shared';

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { darkColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => darkColors };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const mockRegistered: string[] = [];
jest.mock('./tutorialRegistry', () => ({
  registerTutorialAnchor: (id: string) => {
    mockRegistered.push(id);
    return () => undefined;
  },
  notifyTutorialAnchorLayout: () => undefined,
}));

import { PulseAITabBar } from '../../components/pulseAi/PulseAITabBar';

const SRC = join(__dirname, '..', '..');

/** Arquivo (a partir de src/) → âncoras que ele marca depois do CP-R2. */
const REDESIGNED_ANCHORS: Record<string, readonly string[]> = {
  // Perfil: antes todas no MeScreen.tsx; agora nas seções.
  'features/me/sections/ProfileHeroSection.tsx': ['me.level'],
  'features/me/sections/ProgressSections.tsx': ['me.weeklyReport', 'me.badges'],
  'features/me/sections/SettingsSections.tsx': [
    'me.nutritionGoals',
    'me.allergies',
    'me.modelGoal',
    'me.preferences',
    'me.replay',
    'me.plan',
  ],
  // "me.plan" também no card de upgrade (só no grátis; a linha do plano só no Pro).
  'features/me/sections/PlanSections.tsx': ['me.plan'],
  'screens/PulseAIScreen.tsx': ['pulseAi.input', 'pulseAi.howToUse', 'pulseAi.usage', 'pulseAi.history', 'pulseAi.favorites'],
  'components/pulseAi/PulseAITabBar.tsx': ['pulseAi.pantryTab'],
  'screens/BlendScreen.tsx': ['blend.modeToggle', 'blend.timer', 'blend.controls'],
  'features/diet/screens/DietMealPreviewScreen.tsx': [
    'dietPreview.banner',
    'dietPreview.nameTime',
    'dietPreview.dayTypes',
    'dietPreview.options',
    'dietPreview.total',
  ],
  'features/diet/components/DietItemsEditor.tsx': ['dietPreview.mode', 'dietPreview.foods'],
};

/** Telas do roteiro cujo desenho mudou nesta rodada. */
const REDESIGNED_SCREENS = new Set(['Me', 'PulseAIChat', 'Blend', 'DietMealPreview']);

// CP-R2 (ajustes): pela árvore do TypeScript, sem depender da ordem das props.
const anchorsIn = (file: string) => tutorialAnchorIdsInFile(SRC, file);

describe('CP-R2 — âncoras do tutorial nas telas redesenhadas', () => {
  it.each(Object.entries(REDESIGNED_ANCHORS))('%s marca as âncoras esperadas', (file, expected) => {
    const found = anchorsIn(file);
    expect(expected.filter(id => !found.has(id))).toEqual([]);
  });

  it('o MeScreen não marca mais âncoras próprias (todas foram para as seções)', () => {
    expect([...anchorsIn('screens/MeScreen.tsx')]).toEqual([]);
  });

  it('toda etapa do roteiro dessas telas aponta para uma âncora que continua marcada', () => {
    const content = parseTutorialContent(TUTORIAL_CONTENT);
    if (!content) throw new Error('roteiro inválido');
    const pinned = new Set(Object.values(REDESIGNED_ANCHORS).flat());
    const missing = content.steps
      .filter(step => REDESIGNED_SCREENS.has(step.screen) && step.anchor && !pinned.has(step.anchor))
      .map(step => `${step.id} → ${step.anchor}`);
    expect(missing).toEqual([]);
  });

  it.each([
    ['chat', null],
    ['pantry', 2],
  ] as const)('o seletor do Pulse AI (aba %s) monta a âncora da aba Pantry', (activeTab, scans) => {
    mockRegistered.length = 0;
    render(<PulseAITabBar activeTab={activeTab} onSelect={() => undefined} pantryScansRemaining={scans} />);
    expect(mockRegistered).toEqual(['pulseAi.pantryTab']);
  });
});

describe('CP-R2 (ajustes) — leitura das âncoras pela árvore do TypeScript', () => {
  it('acha o id em qualquer posição, em várias linhas e nas formas literais', () => {
    const source = [
      'const a = <TutorialAnchor id="um"><View /></TutorialAnchor>;',
      'const b = (',
      '  <TutorialAnchor',
      '    testID="x"',
      '    style={s.a}',
      '    id="dois"',
      '  >',
      '    <View />',
      '  </TutorialAnchor>',
      ');',
      "const c = <TutorialAnchor style={s.b} id={'tres'} />;",
      'const d = <TutorialAnchor id={`quatro`} />;',
      '// <TutorialAnchor id="comentario">',
    ].join('\n');
    expect(tutorialAnchorIdsInSource('amostra.tsx', source)).toEqual(['um', 'dois', 'tres', 'quatro']);
  });

  it('id que não dá para ler pelo código falha com o arquivo e a linha', () => {
    expect(() => tutorialAnchorIdsInSource('x.tsx', 'const a = <TutorialAnchor id={qual} />;')).toThrow('x.tsx:1');
    expect(() => tutorialAnchorIdsInSource('y.tsx', 'const a = (\n<TutorialAnchor testID="t" />);')).toThrow('sem id em y.tsx:2');
  });
});
