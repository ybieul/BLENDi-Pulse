// CP-N3.5 (Tarefas 2 e 5) — página Tutoriais gerada do roteiro, resumo por
// tema, e o que o tour faz com a pilha do Diário (prévia nunca fica).
import { fireEvent, render } from '@testing-library/react-native';
import { TUTORIAL_CONTENT, TUTORIAL_TOPICS, parseTutorialContent, type TutorialTopic } from '@blendi/shared';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));
const mockReplay = jest.fn();
const mockStartTopic = jest.fn();
let mockTopics: Array<{ topic: TutorialTopic; steps: number }> = [];
jest.mock('./tutorialContext', () => ({
  useTutorial: () => ({ replay: mockReplay, startTopic: mockStartTopic, topics: mockTopics, fullTourSteps: 30, isRunning: false }),
}));

import { isKnownTutorialAnchor } from './tutorialAnchors';
import { buildTutorialMarkerValues } from './tutorialMarkers';
import { isTutorialScreenFocused } from './tutorialEnvironment';
import { planTutorial, summarizeTutorialTopics, topicTutorialSteps } from './tutorialPlanner';
import { TUTORIAL_PREVIEW_ROUTE, isTutorialScreen, tutorialStackRoutesToKeep } from './tutorialScreens';
import { TUTORIAL_TOPIC_TEXT_KEYS, TutorialsScreen } from './TutorialsScreen';

const content = parseTutorialContent(TUTORIAL_CONTENT);
function plan(isPro: boolean, hasDiet: boolean) {
  if (!content) throw new Error('roteiro inválido');
  return planTutorial(content, { isPro, blendiOwnership: 'blendi', hasDiet }, 'pt-BR', {
    isScreenSupported: isTutorialScreen,
    isAnchorSupported: isKnownTutorialAnchor,
  }, buildTutorialMarkerValues('250 ml'));
}

const goBack = jest.fn();
function renderPage() {
  const navigation = { goBack, canGoBack: () => true } as unknown as Parameters<typeof TutorialsScreen>[0]['navigation'];
  const route = { key: 'tutorials', name: 'Tutorials' } as Parameters<typeof TutorialsScreen>[0]['route'];
  return render(<TutorialsScreen navigation={navigation} route={route} />);
}

beforeEach(() => {
  mockReplay.mockClear();
  mockStartTopic.mockClear();
  goBack.mockClear();
});

describe('CP-N3.5 — resumo por tema (roteiro real)', () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])('Pro=%s, dieta=%s: todo tema do roteiro aparece, na ordem, com a contagem certa', (isPro, hasDiet) => {
    const p = plan(isPro, hasDiet);
    const summary = summarizeTutorialTopics(p);
    expect(summary.map(item => item.topic)).toEqual(TUTORIAL_TOPICS.filter(topic => topicTutorialSteps(p, topic).length > 0));
    for (const item of summary) expect(item.steps).toBe(topicTutorialSteps(p, item.topic).length);
    // Abertura e fechamento do tour completo não entram em tema.
    expect(summary.flatMap(item => topicTutorialSteps(p, item.topic)).some(step => step.fullTourOnly)).toBe(false);
  });

  it('com e sem dieta o tema dieta muda de etapa (vazio × minha dieta)', () => {
    const ids = (hasDiet: boolean) => topicTutorialSteps(plan(false, hasDiet), 'diet').map(step => step.id);
    expect(ids(false)).toContain('diet.empty');
    expect(ids(false)).not.toContain('diet.plan');
    expect(ids(true)).toContain('diet.plan');
    expect(ids(true)).not.toContain('diet.empty');
  });

  it('tema sem etapa que se aplica some da lista', () => {
    const p = plan(false, false);
    const withoutBlend = { ...p, steps: p.steps.filter(step => step.topic !== 'blend') };
    expect(summarizeTutorialTopics(withoutBlend).map(item => item.topic)).not.toContain('blend');
    expect(summarizeTutorialTopics(null)).toEqual([]);
  });
});

describe('CP-N3.5 — página Tutoriais', () => {
  it('lista "Tutorial completo" e um item por tema do roteiro, com a contagem', () => {
    mockTopics = [
      { topic: 'diary', steps: 4 },
      { topic: 'diet', steps: 9 },
    ];
    const view = renderPage();
    expect(view.getByTestId('tutorials-row-full')).toBeTruthy();
    expect(view.getByTestId('tutorials-row-full-count').props.children).toBe('tutorials.stepsCount:{"count":30}');
    expect(view.getByTestId('tutorials-row-diet-count').props.children).toBe('tutorials.stepsCount:{"count":9}');
    expect(view.queryByTestId('tutorials-row-blend')).toBeNull();
    expect(view.getByText(TUTORIAL_TOPIC_TEXT_KEYS.diary.title)).toBeTruthy();
  });

  it('tocar num tema fecha a página e roda só aquele tema', () => {
    mockTopics = [{ topic: 'diet', steps: 9 }];
    const view = renderPage();
    fireEvent.press(view.getByTestId('tutorials-row-diet'));
    expect(goBack).toHaveBeenCalled();
    expect(mockStartTopic).toHaveBeenCalledWith('diet');
    expect(mockReplay).not.toHaveBeenCalled();
  });

  it('"Tutorial completo" fecha a página e recomeça o tour', () => {
    mockTopics = [{ topic: 'diet', steps: 9 }];
    const view = renderPage();
    fireEvent.press(view.getByTestId('tutorials-row-full'));
    expect(mockReplay).toHaveBeenCalled();
  });

  it('leitor de tela: cada item é um botão com título, descrição e etapas', () => {
    mockTopics = [{ topic: 'diet', steps: 9 }];
    const view = renderPage();
    const row = view.getByTestId('tutorials-row-diet');
    expect(row.props.accessibilityRole).toBe('button');
    expect(String(row.props.accessibilityLabel)).toContain('tutorials.rowA11y');
  });

  it('roteiro ainda não carregado: mostra o aviso e nenhum item', () => {
    mockTopics = [];
    const view = renderPage();
    expect(view.getByTestId('tutorials-empty')).toBeTruthy();
    expect(view.queryByTestId('tutorials-row-full')).toBeNull();
  });

  it('todo tema tem título e descrição no i18n', () => {
    for (const topic of TUTORIAL_TOPICS) expect(TUTORIAL_TOPIC_TEXT_KEYS[topic]).toBeTruthy();
  });
});

describe('CP-N3.5 — pilha do Diário depois do tour', () => {
  const r = (name: string) => ({ name, key: name });

  it('a prévia nunca fica; com a pilha na raiz no começo, volta para a raiz', () => {
    const routes = [r('TrackMain'), r('DietPlan'), r(TUTORIAL_PREVIEW_ROUTE)];
    expect(tutorialStackRoutesToKeep(routes, { trackAtRoot: true }).map(x => x.name)).toEqual(['TrackMain']);
  });

  it('o que a pessoa já tinha aberto fica (só a prévia sai)', () => {
    const routes = [r('TrackMain'), r('ShoppingLists'), r('DietPlan'), r(TUTORIAL_PREVIEW_ROUTE)];
    expect(tutorialStackRoutesToKeep(routes, { trackAtRoot: false }).map(x => x.name)).toEqual(['TrackMain', 'ShoppingLists', 'DietPlan']);
  });

  it('âncora de tela da pilha do Diário só vale com a rota certa em foco', () => {
    expect(isTutorialScreenFocused('TrackMain', 'TrackMain')).toBe(true);
    expect(isTutorialScreenFocused('TrackMain', 'DietPlan')).toBe(false);
    expect(isTutorialScreenFocused('DietMealPreview', TUTORIAL_PREVIEW_ROUTE)).toBe(true);
    expect(isTutorialScreenFocused('DietMealPreview', 'DietPlan')).toBe(false);
    // Telas de aba (sem rota fixa) seguem como antes.
    expect(isTutorialScreenFocused('Home', undefined)).toBe(true);
  });
});
