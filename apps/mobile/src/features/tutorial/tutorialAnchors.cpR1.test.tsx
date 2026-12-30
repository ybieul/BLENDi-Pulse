// CP-R1 — O redesign é só visual: o tutorial continua apontando para os
// mesmos elementos. Este teste falha se alguma âncora do roteiro sumir das
// telas redesenhadas (Home, barra de abas, Diário, Minha dieta e Editor):
//   1. cada âncora fica no arquivo onde estava antes da rodada (mapa fixo);
//   2. toda etapa do roteiro dessas telas aponta para uma âncora do mapa;
//   3. o controle segmentado do kit (renderSlot) monta de verdade as três
//      âncoras do Diário — é o caso em que a âncora sai do arquivo da tela.
import { join } from 'path';
import { tutorialAnchorIdsInFile } from '../../testUtils/tutorialAnchorIds';
import { render } from '@testing-library/react-native';

import { TUTORIAL_CONTENT, parseTutorialContent } from '@blendi/shared';

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }),
}));

const mockRegistered: string[] = [];
jest.mock('./tutorialRegistry', () => ({
  registerTutorialAnchor: (id: string) => {
    mockRegistered.push(id);
    return () => undefined;
  },
  notifyTutorialAnchorLayout: () => undefined,
}));

import { DiarySegmentedControl } from '../../components/diary/DiarySegmentedControl';

const SRC = join(__dirname, '..', '..');

/** Arquivo (a partir de src/) → âncoras que ele marca. Igual ao de antes do CP-R1. */
const REDESIGNED_ANCHORS: Record<string, readonly string[]> = {
  'screens/HomeScreen.tsx': [
    'home.header',
    'home.goals',
    'diet.todayCard',
    'home.streak',
    'home.missions',
    'home.protocols',
    'home.dailyRecipes',
    'home.pantryCard',
  ],
  'components/home/QuickActionTrigger.tsx': ['home.logWater', 'home.quickBlend'],
  'navigation/AppNavigator.tsx': ['register.button'],
  'components/diary/DiarySegmentedControl.tsx': ['diary.segments', 'track.history', 'track.shoppingLists'],
  'components/diary/DiaryMealsSection.tsx': ['diary.mealAdd', 'diary.planned'],
  'components/diary/DiaryDayView.tsx': ['track.hydration', 'track.stack'],
  'features/diet/screens/DietPlanScreen.tsx': ['diet.planEmpty', 'diet.planOverview', 'diet.planTotals'],
  'features/diet/components/DietItemsEditor.tsx': ['dietPreview.mode', 'dietPreview.foods'],
};

/** Telas do roteiro cujo desenho mudou nesta rodada. */
const REDESIGNED_SCREENS = new Set(['Home', 'TrackMain', 'DietPlan']);

// CP-R2 (ajustes): pela árvore do TypeScript, sem depender da ordem das props.
const anchorsIn = (file: string) => tutorialAnchorIdsInFile(SRC, file);

describe('CP-R1 — âncoras do tutorial nas telas redesenhadas', () => {
  it.each(Object.entries(REDESIGNED_ANCHORS))('%s continua marcando as mesmas âncoras', (file, expected) => {
    const found = anchorsIn(file);
    expect(expected.filter(id => !found.has(id))).toEqual([]);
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

  it('o segmentado do kit monta as âncoras do Diário (Dia | Progresso | Listas)', () => {
    mockRegistered.length = 0;
    render(<DiarySegmentedControl value="day" onChange={() => undefined} />);
    expect([...mockRegistered].sort()).toEqual(['diary.segments', 'track.history', 'track.shoppingLists']);
  });
});
