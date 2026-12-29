// CP-L1 — Água da Home: verde ao bater a meta, cor normal abaixo dela; o
// leitor de tela diz "meta atingida".
// CP-R1 — no hero redesenhado a água virou texto com a gota (sem barra): a
// cor verde/normal passou da barra para a gota (heroGoalReached/heroWater).
import { act, render, screen } from '@testing-library/react-native';
import { InteractionManager } from 'react-native';

import { lightColors } from '@blendi/shared';

// CP-R1 (ajuste 3): o ⓘ do hero abre uma folha que pede SafeAreaProvider; aqui o alvo é o anel.
jest.mock('./homeDayInfo', () => ({ HomeDayInfoButton: () => null }));
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors: palette } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => palette };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${String(options.current)}/${String(options.target)}` : key),
    locale: 'en',
  }),
}));
jest.mock('../../hooks/useUnits', () => ({
  useUnits: () => ({ displayHydration: (ml: number) => `${ml} ml` }),
}));
jest.mock('../ui/GoalRing', () => ({ GoalRing: () => null }));
// A fonte de ícones carrega assíncrona no jest: um ícone simples com a cor recebida.
jest.mock('../surface/icons', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { View } = require('react-native');
  return {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- hoisting do jest
    AppIcon: ({ testID, color }: { testID?: string; color: string }) => <View testID={testID} color={color} />,
  };
});
jest.mock('../ui/StaleDataIndicator', () => ({ StaleDataIndicator: () => null }));

import { GoalRingsSection } from './GoalRingsSection';

function renderBar(current: number, target: number) {
  return render(
    <GoalRingsSection
      totals={{ calories: 0, protein: 0, carbs: 0, fat: 0 }}
      targets={{ calories: 2000, protein: 100, carbs: 100, fat: 60 }}
      hydrationCurrent={current}
      hydrationTarget={target}
      dataUpdatedAt={0}
    />
  );
}

function dropColor(): unknown {
  act(() => {
    jest.runAllTimers();
  });
  return (screen.getByTestId('home-hydration-icon').props as { color?: unknown }).color;
}

describe('CP-L1 — barra de água da Home', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((task) => {
      if (typeof task === 'function') task();
      return { then: () => undefined, done: () => undefined, cancel: () => undefined } as never;
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('meta batida: verde do Track e rótulo "meta atingida"', () => {
    renderBar(2500, 2500);
    expect(screen.getByTestId('home-hydration-bar').props.accessibilityLabel).toBe('home.hydrationBarGoalReached:2500 ml/2500 ml');
    expect(dropColor()).toBe(lightColors.surface.heroGoalReached);
  });

  it('acima da meta também fica verde', () => {
    renderBar(3000, 2500);
    expect(dropColor()).toBe(lightColors.surface.heroGoalReached);
  });

  it('abaixo da meta: cor de hoje e rótulo normal', () => {
    renderBar(1000, 2500);
    expect(screen.getByTestId('home-hydration-bar').props.accessibilityLabel).toBe('home.hydrationBar:1000 ml/2500 ml');
    expect(dropColor()).toBe(lightColors.surface.heroWater);
  });

  it('meta zero não conta como batida', () => {
    renderBar(0, 0);
    expect(screen.getByTestId('home-hydration-bar').props.accessibilityLabel).toBe('home.hydrationBar:0 ml/0 ml');
  });
});
