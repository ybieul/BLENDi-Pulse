// CP-N3.5 — A página Tutoriais com o TutorialProvider DE VERDADE (sem simular
// o contexto). O teste da página simulava o useTutorial, e por isso não pegou
// a página montada fora do Provider ("Carregando" para sempre no aparelho).
import { act, fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'en',
  }),
}));
jest.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: 'user-tutorials-page', isPro: false, blendiOwnership: 'blendi' } }),
}));
jest.mock('../../config/api', () => ({ api: {} }));
jest.mock('../../store/theme.store', () => ({
  useThemeStore: (selector: (state: unknown) => unknown) => selector({ mode: 'light' }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../components/ui/AuroraBackground', () => ({ AuroraBackground: () => null }));

import { TutorialProvider } from './TutorialProvider';
import { TutorialsScreen } from './TutorialsScreen';
import { createTutorialStorage } from './tutorialStorage';
import {
  createFakeEnvironment,
  createFakeServer,
  createFakeTelemetry,
  createMemoryAppStorage,
  testSupport,
} from './testUtils/tutorialTestKit';

const useNoDiet = () => false;

function renderPage(active = true) {
  const env = createFakeEnvironment();
  const goBack = jest.fn();
  const navigation = { goBack, canGoBack: () => true } as unknown as Parameters<typeof TutorialsScreen>[0]['navigation'];
  const route = { key: 'tutorials', name: 'Tutorials' } as Parameters<typeof TutorialsScreen>[0]['route'];
  render(
    <TutorialProvider
      active={active}
      environment={env}
      remote={createFakeServer()}
      storage={createTutorialStorage(createMemoryAppStorage())}
      telemetry={createFakeTelemetry()}
      autoStartDelayMs={60_000}
      getCurrentRouteName={() => env.currentScreen}
      support={testSupport}
      useHasDiet={useNoDiet}
    >
      <TutorialsScreen navigation={navigation} route={route} />
    </TutorialProvider>,
  );
  return { env, goBack };
}

describe('CP-N3.5 — página Tutoriais dentro do Provider real', () => {
  it('sai do "Carregando" e lista o tour completo e os temas do roteiro', async () => {
    renderPage();
    expect(await screen.findByTestId('tutorials-row-full')).toBeTruthy();
    expect(screen.queryByTestId('tutorials-empty')).toBeNull();
    // Roteiro de teste, sem Pro: home (homeA, missing), blend (1), profile (me).
    expect(screen.getByTestId('tutorials-row-blend-count').props.children).toBe('tutorials.stepsCount:{"count":1}');
    expect(screen.getByTestId('tutorials-row-profile')).toBeTruthy();
  });

  it('tocar num tema fecha a página e o tema roda de verdade', async () => {
    const { goBack } = renderPage();
    fireEvent.press(await screen.findByTestId('tutorials-row-blend'));
    expect(goBack).toHaveBeenCalled();
    expect(await screen.findByText('Blend Title')).toBeTruthy();
  });

  it('Provider desligado (fora do ramo do app): sem motor, a página fica no aviso', async () => {
    renderPage(false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByTestId('tutorials-empty')).toBeTruthy();
  });
});
